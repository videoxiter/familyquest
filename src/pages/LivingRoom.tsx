import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { type Kind, type PalState, pals } from '../components/Animal'
import { Button, Spinner } from '../components/ui'
import { outfit, worn, useWardrobe, type Look } from '../lib/wardrobe'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { names,type Photo,type Point } from './Cabin'
import type { mountRoom } from './roomScene'

type Guest={kind:Kind;look:Look}
type Room={visible:boolean;revision:number;guests:Guest[];toys:number[][]|null;cards:number[];birthday:boolean}
export type RoomState=Pick<Room,'guests'|'toys'|'birthday'|'cards'>&{house:Photo;zone:string}
type Edit={selected:number;move:(id:number,at:Point)=>void}
type Props=Edit&{me:Profile;house:Photo;pal?:PalState;stroke:()=>void;reaction:unknown;close:()=>void}

function View({snapshot,stroke,reaction,selected,move}:Edit&{snapshot:string;stroke:()=>void;reaction:unknown}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const scene=useRef<ReturnType<typeof mountRoom>|null>(null)
  const drag=useRef<{start:number;prev:number;moved:boolean}|null>(null)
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
  useEffect(()=>{scene.current?.hold(!!selected||frozen)},[ready,selected,frozen])
  const state:RoomState=JSON.parse(snapshot)
  useEffect(()=>{
    let cancelled=false
    const el=canvas.current!
    const onLost=()=>fail(true)
    el.addEventListener('webglcontextlost',onLost)
    import('./roomScene').then(({mountRoom})=>{
      if(cancelled)return
      scene.current=mountRoom(el,JSON.parse(snapshot),tell)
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
    if(el && el.getBoundingClientRect().top<65)el.scrollIntoView({block:'center'})
  }
  function pet(index:number){
    if(index<0)return
    if(index===0)stroke()
    scene.current?.stroke(index)
    tell((index===0?'Искра':pals[state.guests[index-1].kind][0])+' радуется поглаживанию ♥')
  }
  if(failed)return <p role="alert">3D не загрузилось. Вернись в обычный домик.</p>
  return <div className="space-y-2">
    {!ready&&<Spinner/>}
    <canvas ref={canvas} className="block aspect-[5/4] w-full cursor-grab rounded-2xl sm:aspect-[3/2]" style={{touchAction:'pan-y pinch-zoom'}}
      role="img" aria-label="Гостиная с Искрой и камином"
      onPointerDown={e=>{
        if(!e.isPrimary)return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current={start:e.clientX,prev:e.clientX,moved:false}
      }}
      onPointerMove={e=>{
        const d=drag.current
        if(!d||!e.isPrimary)return
        if(Math.abs(e.clientX-d.start)>4)d.moved=true
        if(d.moved)scene.current?.move((d.prev-e.clientX)*2/e.currentTarget.clientWidth)
        d.prev=e.clientX
      }}
      onLostPointerCapture={()=>{drag.current=null}}
      onPointerUp={e=>{
        if(!e.isPrimary)return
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
      <Button variant="ghost" aria-label="Повернуть комнату влево" onClick={()=>scene.current?.move(-.2)}>↶</Button>
      <Button variant="ghost" aria-label="Отдалить" onClick={()=>scene.current?.move(0,-.2)}>−</Button>
      <Button variant="soft" onClick={()=>scene.current?.reset()}>Дом</Button>
      <Button variant="ghost" aria-label="Приблизить" onClick={()=>scene.current?.move(0,.2)}>+</Button>
      <Button variant="ghost" aria-label="Повернуть комнату вправо" onClick={()=>scene.current?.move(.2)}>↷</Button>
    </div>
    {selected?<p role="status" className="text-amber-100">{names[selected-1]} · Нажми на {[4,5,8].includes(selected)?'стену':'пол'}, чтобы переставить для всей семьи.</p>:
      <p className="text-sm text-mist-300">Проведи вбок для поворота. Коснись зверька или нажми на его название.</p>}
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

export function LivingRoom({selected,move,me,house,pal,stroke,reaction,close}:Props){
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
  const mine:Guest[]=pal&&pal.species!=='none'?[{kind:pal.species,look:outfit(pal.done,worn(closet.data,pal.species))}]:[]
  const guests=room.isError?[]:data?.guests??[]
  const size=3-mine.length
  const current=page*size<guests.length?page:0
  const snapshot=JSON.stringify({house:{date:house.date,phase:house.phase,items:house.items,fed:house.fed},
    zone:me.family.timezone||'Europe/Moscow',guests:[...mine,...guests.slice(current*size,(current+1)*size)],
    cards:data?.cards??[],toys:data?.toys??null,birthday:data?.birthday??false})
  return <div className="living-room space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl font-bold text-amber-100">Семейная гостиная</h2>
      <Button variant="soft" onClick={close}>В обычный домик</Button>
    </div>
    {room.isLoading?<Spinner/>:<View selected={selected} move={move} key={snapshot} snapshot={snapshot} stroke={stroke} reaction={reaction}/>}
    {room.isError && <Button onClick={()=>void room.refetch()}>Обновить гостей</Button>}
    {guests.length>size && <Button variant="soft" onClick={()=>show((current+1)%Math.ceil(guests.length/size))}>Другие гости · {current+1} / {Math.ceil(guests.length/size)}</Button>}
    <div className="space-y-2 text-sm">
      {data?.toys && <Link className="inline-flex min-h-11 items-center text-accent" to="/winter">На ёлке украшений · {data.toys.length} →</Link>}
      {!!data?.cards?.length && <Link className="ml-2 inline-flex min-h-11 items-center text-accent" to="/album">Открытки на камине · {data.cards.slice(0,3).join(', ')} →</Link>}
      {data?.birthday && <p>Сегодня в семье день рождения! В гостиной праздничный торт.</p>}
      <p>Свой спутник виден тебе всегда, если выбран. Семья увидит только вид активного зверька и надетые вещи. Разрешение действует и после смены спутника. Изменения появятся при обновлении комнаты.</p>
      {data && <Button variant="soft" disabled={toggle.isPending||room.isError} onClick={()=>toggle.mutate()}>
        {data.visible?'Скрыть спутника от семьи':'Показывать моего спутника семье'}</Button>}
      {toggle.isError && <p role="alert">Не удалось изменить видимость. Проверь текущее состояние и повтори.</p>}
      <p>PNG сохраняется на устройство. «Сделать снимок» ниже добавляет обычный вид домика в летопись.</p>
    </div>
  </div>
}
