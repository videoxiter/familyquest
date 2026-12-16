import {commonGuests} from '../lib/homeClock'
import {useHouseClock} from './HouseClock'
import { usePetCircle,type Circle } from './usePetCircle'
import { bond,nature,feelings,rank,type Game } from '../lib/petFeelings'
import { lazy,Suspense,useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { type Kind, type PalState, pals } from '../components/Animal'
import { Button, Spinner } from '../components/ui'
import { outfit, worn, useWardrobe, type Look } from '../lib/wardrobe'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { names,type Photo,type Point } from './Cabin'
import type { mountRoom } from './roomScene'

const BigHome=lazy(()=>import('./BigHome').then(m=>({default:m.BigHome})))
const empty:Record<string,number>={}
type Guest={kind:Kind;look:Look;token:string;name:string}
type Room=Circle&{mine:string;visible:boolean;revision:number;guests:Guest[];toys:number[][]|null;cards:number[];birthday:boolean}
export type RoomState=Pick<Room,'guests'|'toys'|'birthday'|'cards'>&{house:Photo;zone:string}
type Edit={selected:number;move:(id:number,at:Point)=>void}
type Props=Edit&{big:boolean;expand:(b:boolean)=>void;me:Profile;house:Photo;pal?:PalState;stroke:()=>void;reaction:unknown;close:()=>void}

function View({snapshot,stroke,reaction,selected,move,id,circle}:Edit&{snapshot:string;id:string;circle:Circle;stroke:()=>void;reaction:unknown}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const scene=useRef<ReturnType<typeof mountRoom>|null>(null)
  const drag=useRef<{start:number;y:number;actor:number;prev:number;moved:boolean}|null>(null)
  const [failed,fail]=useState(false)
  const [ready,setReady]=useState(false)
  const [message,tell]=useState('')
  const [frozen,freeze]=useState(false)
  const [reduced,reduce]=useState(false)
  useEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    const sync=()=>reduce(media.matches||document.documentElement.dataset.motion==='off')
    const watch=new MutationObserver(sync)
    watch.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']})
    media.addEventListener('change',sync);sync()
    return ()=>{watch.disconnect();media.removeEventListener('change',sync)}
  },[])
  const state:RoomState=JSON.parse(snapshot)
  const [carrying,carry]=useState(false)
  const [pair,choose]=useState(0)
  const pets=[{token:'fox',name:'Искра',kind:'fox' as const},...state.guests]
  const {signals,capture,moods,error,photo,scores}=usePetCircle(state,id,circle)
  const pairs=pets.flatMap((p,i)=>pets.slice(i+1).map((q,j)=>({
    a:i,b:i+1+j,title:p.name+' + '+q.name,score:scores[bond(p.token,q.token)]??0
  })))
  const current=pairs[pair]
  const enabled=ready&&!frozen&&!selected&&!reduced
  const play=(g:Game)=>{watch();scene.current?.game(g,current?.a,current?.b)}
  const lastWin=useRef('')
  useEffect(()=>{scene.current?.hold(!!selected||frozen)},[ready,selected,frozen])
  useEffect(()=>{
    if(!enabled||!circle.win||circle.win===lastWin.current)return
    lastWin.current=circle.win
    try{
      if(localStorage.getItem('fq-victory:'+id)===circle.win)return
      localStorage.setItem('fq-victory:'+id,circle.win)
    }catch{ /* На время просмотра достаточно lastWin. */ }
    scene.current?.game('cheer')
  },[enabled,circle.win,id])
  useEffect(()=>{
    let cancelled=false
    const el=canvas.current!
    const onLost=()=>fail(true)
    el.addEventListener('webglcontextlost',onLost)
    import('./roomScene').then(({mountRoom})=>{
      if(cancelled)return
      scene.current=mountRoom(el,JSON.parse(snapshot),tell,signals,capture)
      setReady(true)
    }).catch(()=>{if(!cancelled)fail(true)})
    return ()=>{
      cancelled=true
      el.removeEventListener('webglcontextlost',onLost)
      scene.current?.dispose();scene.current=null
    }
  },[snapshot])
  useEffect(()=>{if(ready&&reaction)scene.current?.stroke(0)},[ready,reaction])
  function watch(){
    const el=canvas.current
    if(el && el.getBoundingClientRect().top<65)el.scrollIntoView({block:'center',behavior:'instant'})
  }
  function pet(index:number){
    if(index<0)return
    if(index===0)stroke()
    scene.current?.stroke(index)
    tell((index===0?'Искра':pals[state.guests[index-1].kind][0])+' радуется поглаживанию ♥')
  }
  function coords(e:React.PointerEvent<HTMLCanvasElement>):[number,number]{
    const b=e.currentTarget.getBoundingClientRect()
    return [(e.clientX-b.left)*2/b.width-1,1-(e.clientY-b.top)*2/b.height]
  }
  if(failed)return <p role="alert">3D не загрузилось. Вернись в обычный домик.</p>
  return <div className="space-y-2">
    {!ready&&<Spinner/>}
    <canvas ref={canvas} className="block aspect-[5/4] w-full cursor-grab rounded-2xl sm:aspect-[3/2]" style={{touchAction:carrying&&enabled?'none':'pan-y pinch-zoom'}}
      role="img" aria-label="Гостиная с Искрой и камином"
      onPointerDown={e=>{
        if(!e.isPrimary)return
        e.currentTarget.setPointerCapture(e.pointerId)
        const actor=carrying&&enabled?scene.current?.grab(...coords(e))??-1:-1
        drag.current={start:e.clientX,y:e.clientY,actor,prev:e.clientX,moved:false}
      }}
      onPointerMove={e=>{
        const d=drag.current
        if(!d||!e.isPrimary)return
        if(Math.hypot(e.clientX-d.start,e.clientY-d.y)>4)d.moved=true
        if(d.moved&&d.actor>=0)scene.current?.carry(d.actor,...coords(e))
        else if(d.moved)scene.current?.move((d.prev-e.clientX)*2/e.currentTarget.clientWidth)
        d.prev=e.clientX
      }}
      onLostPointerCapture={e=>{
        if(drag.current?.moved&&drag.current.actor>=0)scene.current?.carry(drag.current.actor,...coords(e),true)
        drag.current=null
      }}
      onPointerUp={e=>{
        if(!e.isPrimary)return
        if(drag.current?.moved&&drag.current.actor>=0)scene.current?.carry(drag.current.actor,...coords(e),true)
        if(drag.current&&!drag.current.moved){
          const b=e.currentTarget.getBoundingClientRect()
          const x=(e.clientX-b.left)*2/b.width-1,y=1-(e.clientY-b.top)*2/b.height
          if(selected){
            const pt=scene.current?.place(selected,x,y)
            if(pt)move(selected,pt)
            else tell('Нажми ближе к центру комнаты.')
          }else pet(scene.current?.pick(x,y)??-1)
        }
        drag.current=null
      }}/>
    <div className="flex flex-wrap justify-center gap-1">
      {enabled&&<Button variant={carrying?'primary':'soft'} aria-pressed={carrying} onClick={()=>carry(!carrying)}>{carrying?'Завершить перенос':'Перенести зверька'}</Button>}
      <Button variant="ghost" aria-label="Повернуть комнату влево" onClick={()=>scene.current?.move(-.2)}>↶</Button>
      <Button variant="ghost" aria-label="Отдалить" onClick={()=>scene.current?.move(0,-.2)}>−</Button>
      <Button variant="soft" onClick={()=>scene.current?.reset()}>Дом</Button>
      <Button variant="ghost" aria-label="Приблизить" onClick={()=>scene.current?.move(0,.2)}>+</Button>
      <Button variant="ghost" aria-label="Повернуть комнату вправо" onClick={()=>scene.current?.move(.2)}>↷</Button>
    </div>
    {selected?<p role="status" className="text-amber-100">{names[selected-1]} · Нажми на {[4,5,8].includes(selected)?'стену':'пол'}, чтобы переставить для всей семьи.</p>:
      <p className="text-sm text-mist-300">{carrying&&enabled?'Потяни зверька на свободное место, в кресло или на подушку.':'Проведи вбок для поворота. Коснись зверька или нажми на его название.'}</p>}
    <div className="flex flex-wrap gap-1">
      <Button variant="soft" onClick={()=>pet(0)}>Искра</Button>
      {state.guests.map((g,i)=><Button key={i} variant="soft" onClick={()=>pet(i+1)}>{pals[g.kind][0]} · {i+1}</Button>)}
      <Button disabled={!ready} onClick={()=>scene.current?.save()}>Скачать PNG</Button>
    </div>
    {!selected&&!reduced&&<div className="space-y-2 rounded-xl bg-teal-950/60 p-3">
      <div className="flex flex-wrap gap-2">
        <Button disabled={!ready||frozen} onClick={()=>{watch();scene.current?.play()}}>Играть в мяч</Button>
        {state.guests.length>0&&<Button disabled={!ready||frozen} variant="soft" onClick={()=>{watch();scene.current?.meet()}}>Дай лапу</Button>}
        <Button variant="soft" onClick={()=>freeze(!frozen)}>{frozen?'Продолжить прогулку':'Пауза для фото'}</Button>
      </div>
      <p className="text-sm text-amber-100">{frozen?'Питомцы позируют для снимка.':message||(state.house.phase==='night'?'Питомцы спят. Начни игру, чтобы разбудить их.':'Питомцы сами выбирают занятия.')}</p>
      <div className="grid gap-2 sm:grid-cols-2">{pets.map((p,i)=>
        <div key={i} className="rounded-xl border-l-4 bg-slate-950/40 px-3 py-2 text-sm" style={{borderColor:nature[p.kind][4]}}>
          <strong className="break-words text-amber-100">{p.name}</strong> · {nature[p.kind][0]}
          <div>{feelings[moods[i]]}</div>
        </div>)}</div>
      {current&&<div className="space-y-2 rounded-xl bg-slate-950/30 p-3">
        <label className="block font-semibold">Дружба питомцев
          <select className="mt-1 block min-h-11 w-full rounded-lg bg-slate-900 px-2 text-sm" value={pair} onChange={e=>choose(Number(e.target.value))}>
            {pairs.map((p,i)=><option key={i} value={i}>{p.title} · {p.score}/6</option>)}
          </select>
        </label>
        <p className="text-sm text-rose-200">{'♥'.repeat(current.score)}{'♡'.repeat(6-current.score)} · {rank(current.score)}</p>
        <div className="flex flex-wrap gap-2">
          {([['hug','Обняться',0],['race','Догонялки',0],['hide','Прятки',0],['dance','Танец',3],['jump','Двойной прыжок',6]] as const).map(([g,title,n])=>
            <Button key={g} variant="soft" disabled={!enabled||current.score<n} onClick={()=>play(g)}>{title}{current.score<n?' · '+n+' ♥':''}</Button>)}
        </div>
        <p className="text-xs">Играйте вместе. Пара получает до одного сердца за 5 секунд. Пропуски не отнимают сердца.</p>
      </div>}
      <Button variant="soft" disabled={!enabled} onClick={()=>play('sleep')}>Пора спать</Button>
      {error&&<p role="alert">{error}</p>}
      <Link to="/album" className="block py-2 text-sm text-accent">{photo||'Моменты из гостиной'} →</Link>
      <details>
        <summary className="cursor-pointer py-3 text-accent">Позвать к предмету</summary>
        <div className="flex flex-wrap gap-2">
          {[0,...Object.keys(state.house.items).map(Number)].map(id=>
            <Button key={id} disabled={!ready||frozen} variant="ghost" onClick={()=>{watch();scene.current?.visit(id)}}>{names[id-1]??'Камин'}</Button>)}
        </div>
      </details>
    </div>}
    {(selected||reduced)&&<p role="status" className="text-sm text-amber-100">{selected?message:'Анимации отключены. Питомцы останутся на месте.'}</p>}
  </div>
}

export function LivingRoom({big,expand,selected,move,me,house,pal,stroke,reaction,close}:Props){
  const client=useQueryClient()
  const key=['living-room',me.id]
  const room=useQuery({queryKey:key,queryFn:()=>rpc<Room>('living_room'),refetchInterval:15000})
  const closet=useWardrobe(me.id)
  const [page,show]=useState(0)
  const data=room.data
  const toggle=useMutation({
    mutationFn:()=>rpc<Room>('living_room',{p_visible:!data?.visible,p_revision:data?.revision}),
    onSuccess:async next=>{
      await client.cancelQueries({queryKey:key})
      client.setQueryData(key,next)
    },
    onError:()=>void room.refetch()
  })
  const mine:Guest[]=pal&&pal.species!=='none'?[{kind:pal.species,name:pal.names?.[pal.species]||pals[pal.species][1],token:data?.mine?.endsWith(':'+pal.species)?data.mine:'',look:outfit(pal.done,worn(closet.data,pal.species))}]:[]
  const guests=room.isError?[]:data?.guests??[]
  const {shared,panel,waiting}=useHouseClock(me.id,big,me.family.timezone||'Europe/Moscow')
  const company=commonGuests(guests,mine,!!data?.visible&&!room.isError)
  const size=3-mine.length
  const current=page*size<guests.length?page:0
  const snapshot=JSON.stringify({house:{date:house.date,phase:house.phase,items:house.items,fed:house.fed},
    zone:me.family.timezone||'Europe/Moscow',guests:shared?company.map((g,i)=>({...g,name:pals[g.kind][1]+' · '+(i+1)})):[...mine,...guests.slice(current*size,(current+1)*size).map((g,i)=>({...g,name:pals[g.kind][1]+' · '+(current*size+i+1)}))],
    cards:data?.cards??[],toys:data?.toys??null,birthday:data?.birthday??false})
  return <div className="living-room space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold text-amber-100">{big?'Большой семейный дом':'Семейная гостиная'}</h2>
      {!selected&&<Button variant="soft" onClick={()=>expand(!big)}>{big?'Гостиная в 3D':'Большой семейный дом'}</Button>}
      <Button variant="soft" onClick={close}>В обычный домик</Button>
    </div>
    {big&&panel}
    {room.isLoading||waiting?<Spinner/>:big?<Suspense fallback={<Spinner/>}><BigHome key={shared?'shared':'local'} shared={shared} bonds={data?.bonds??empty} snapshot={snapshot} id={me.id} enter={()=>expand(false)}/></Suspense>:<View id={me.id} circle={{win:data?.win??null,bonds:data?.bonds??empty}} selected={selected} move={move} key={snapshot} snapshot={snapshot} stroke={stroke} reaction={reaction}/>}
    {room.isError && <Button onClick={()=>void room.refetch()}>Обновить гостей</Button>}
    {!shared&&guests.length>size && <Button variant="soft" onClick={()=>show((current+1)%Math.ceil(guests.length/size))}>Другие гости · {current+1} / {Math.ceil(guests.length/size)}</Button>}
    <div className="space-y-2 text-sm">
      {data?.toys && <Link className="inline-flex min-h-11 items-center text-accent" to="/winter">На ёлке украшений · {data.toys.length} →</Link>}
      {!!data?.cards?.length && <Link className="ml-2 inline-flex min-h-11 items-center text-accent" to="/album">Открытки на камине · {data.cards.slice(0,3).join(', ')} →</Link>}
      {data?.birthday && <p>Сегодня в семье день рождения! В гостиной праздничный торт.</p>}
      <p>{shared?'В общем доме рядом с Искрой до трёх питомцев с разрешённым показом. Для скрытого спутника выбери «Личная игра».':'Свой спутник виден тебе всегда, если выбран.'} Семья увидит вид, наряд и дружбу с другими видимыми питомцами. Личное имя видно только тебе. Разрешение действует и после смены спутника. Изменения появятся при обновлении комнаты.</p>
      {data && <Button variant="soft" disabled={toggle.isPending||room.isError} onClick={()=>toggle.mutate()}>
        {data.visible?'Скрыть спутника от семьи':'Показывать моего спутника семье'}</Button>}
      {toggle.isError && <p role="alert">Не удалось изменить видимость. Проверь текущее состояние и повтори.</p>}
      <p>Автоснимки остаются в альбоме профиля на этом устройстве, даже если гость скроется. PNG сохраняется на устройство. «Сделать снимок» ниже добавляет обычный вид домика в летопись.</p>
    </div>
  </div>
}
