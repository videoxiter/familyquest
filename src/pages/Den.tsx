import { LivingRoom } from './LivingRoom'
import { PetView } from '../components/PetView'
import { useEffect, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { Button, Card, Spinner } from '../components/ui'
import { Cabin, Furniture, Snack, names, periods, spots, type Photo, type Point } from './Cabin'
import { usePal } from '../components/Animal'
import { Games } from './DenGames'
import './den.css'

type House=Photo & {revision:number;food:number;goals:number[];taken:boolean;photos:Photo[]}
type Action={p_action:'move';p_item:number;p_x:number;p_y:number}
  |{p_action:'store';p_item:number}|{p_action:'photo'}
  |{p_action:'feed';p_fed:number;p_treat:string}
const treats=[
  ['apple','Яблоко','Хрустит так громко, что воробьи проснулись!'],
  ['berry','Черника','У меня теперь фиолетовый нос!'],
  ['bun','Булочка','М-м-м, пахнет корицей. Спасибо!'],
]
const greetings={
  morning:'Доброе утро! Слышишь, как поют птицы за окном?',
  day:'Интересно, что мы сегодня сделаем вместе?',
  evening:'Я зажёг огоньки. Расскажешь, как прошёл день?',
  night:'Тс-с… Искра спит у камина. Можно тихонько погладить его.',
}
const moods=['Мур-р! Почеши ещё за ушком!','А давай соберём корзинку?','Тебе тоже нравится сидеть у огня?']
const key=(id:string)=>['fox-house',id]

function History({house,id}:{house:House;id:string}) {
  const [before,paginate]=useState<string[]>([])
  const last=before.at(-1)
  const older=useQuery({queryKey:[...key(id),last],enabled:!!last,
    queryFn:()=>rpc<House>('fox_house',{p_before:last})})
  const photos=last ? older.data?.photos??[] : house.photos
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Семейная летопись</h2>
    <p className="text-sm text-mist-300">Один общий снимок в день. В нём останутся интерьер, время суток, наряд и достижения Искры.</p>
    {last && older.isLoading && <Spinner/>}
    {last && older.isError && <Button onClick={()=>void older.refetch()}>Загрузить ещё раз</Button>}
    {!photos.length && (!last || older.isSuccess) && <p>{last?'Это начало летописи.':'Сделай первый снимок под картинкой домика.'}</p>}
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{photos.map(photo=>
      <article key={photo.date} className="overflow-hidden rounded-2xl bg-ink-950">
        <Cabin photo={photo}/>
        <div className="space-y-1 p-3">
          <h3 className="font-semibold text-amber-100">{photo.date.split('-').reverse().join('.')} · {periods[photo.phase]}</h3>
          <p className="text-sm">Съедено · {photo.fed} · Мебель · {house.goals.filter(n=>n<=photo.fed).length} из {names.length}</p>
          <p className="text-sm text-mist-300">Последняя награда · {names[house.goals.filter(n=>n<=photo.fed).length-1]}</p>
        </div>
      </article>)}</div>
    {last && <Button variant="ghost" onClick={()=>paginate(before.slice(0,-1))}>Новее</Button>}
    {photos.length===6 && <Button variant="soft" onClick={()=>paginate([...before,photos[5].date])}>Раньше</Button>}
  </Card>
}

export default function Den(){
  const me=useOutletContext<Profile>()
  const {id}=me
  const [params]=useSearchParams()
  const [room,open]=useState(params.get('view')==='house')
  const [big,expand]=useState(params.get('view')==='house')
  const client=useQueryClient()
  const queryKey=key(id)
  const state=useQuery({queryKey,queryFn:()=>rpc<House>('fox_house'),refetchInterval:15000})
  const pal=usePal(id)
  const house=state.data
  const [selected,select]=useState(0)
  const [pets,pet]=useState(0)
  const [reaction,react]=useState<{icon:string;text:string}|null>(null)
  useEffect(()=>{
    if(!reaction)return
    const t=setTimeout(()=>react(null),6000)
    return ()=>clearTimeout(t)
  },[reaction])
  const action=useMutation({
    mutationFn:(args:Action)=>rpc<House>('fox_house',{...args,p_revision:house?.revision}),
    onMutate:()=>client.cancelQueries({queryKey,exact:true}),
    onSuccess:async (data,args)=>{
      await client.cancelQueries({queryKey,exact:true})
      client.setQueryData(queryKey,data)
      if(args.p_action==='feed'){
        const treat=treats.find(t=>t[0]===args.p_treat)!
        react({icon:treat[0],text:treat[2]})
        void client.invalidateQueries({queryKey:['camp-companion']})
      }
    },
    onError:()=>void state.refetch()
  })
  if(!house)return state.isError?<Button onClick={()=>void state.refetch()}>Загрузить домик ещё раз</Button>:<Spinner/>
  const stroke=()=>{
    react({icon:'♥',text:moods[pets%moods.length]})
    pet(pets+1)
  }
  const busy=action.isPending
  const chosen=house.items[selected]
  const move=(item:number,[x,y]:Point)=>{
    if(!busy)action.mutate({p_action:'move',p_item:item,p_x:x,p_y:y})
  }
  const last=action.isSuccess && action.variables.p_action
  const earned=house.fed+house.food
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Link to="/today" className="inline-flex min-h-11 items-center text-accent">← Сегодня</Link>
      <Link to="/expedition" className="inline-flex min-h-11 items-center text-accent">В лагерь →</Link>
    </div>
    {!selected && !room && <div className="flex flex-wrap gap-2">
      <Button onClick={()=>{expand(true);open(true)}}>Большой семейный дом</Button>
      <Button variant="soft" onClick={()=>{expand(false);open(true)}}>Гостиная в 3D</Button>
    </div>}
    {room && <Card><LivingRoom big={big} expand={expand} selected={selected} move={move} me={me} house={house} pal={pal.data} reaction={reaction} stroke={stroke} close={()=>open(false)}/></Card>}
    <div className="grid items-start gap-4 md:grid-cols-2">
      <div className="overflow-hidden rounded-3xl border border-white/10 bg-ink-900">
        {room?null:selected ? <Cabin photo={house} edit={{selected,busy,select,move}} play={stroke}/> :
          <PetView kind="fox" level={house.fed} festive={house.date.slice(5,7)==='12'} night={house.phase==='night'} reaction={reaction} onPet={stroke}>
            <Cabin photo={house} reaction={reaction?.icon} play={stroke}/>
          </PetView>}
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-xl font-bold text-amber-100">Домик Искры</h1>
            <span className="text-sm text-mist-300">{periods[house.phase]}</span>
          </div>
          <p role="status">{selected?'Выбрано — '+names[selected-1]+(room?'. Выбери место в гостиной.':'. Нажми на место в комнате или перетащи предмет.'):reaction?.text??greetings[house.phase]}</p>
          {selected ? <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={()=>select(0)}>Готово</Button>
            <Button variant="soft" disabled={busy} onClick={()=>move(selected,spots[selected-1])}>{chosen?'На исходное место':'Поставить'}</Button>
            {chosen && <Button variant="ghost" disabled={busy} onClick={()=>action.mutate({p_action:'store',p_item:selected})}>Убрать</Button>}
          </div>:<div className="flex flex-wrap gap-2">
            <Button variant="soft" disabled={busy || house.taken} onClick={()=>action.mutate({p_action:'photo'})}>{house.taken?'Снимок дня сохранён ✓':'Сделать снимок'}</Button>
            <Button variant="ghost" onClick={()=>{expand(false);select(1);if(room)document.querySelector('.living-room canvas')?.scrollIntoView({block:'center'})}}>Расставить мебель</Button>
          </div>}
          {action.isError && <p role="alert">Изменения не сохранены. Проверь связь и состояние домика, затем повтори.</p>}
          {state.isError && <p role="alert">Не удалось обновить домик. Данные могут устареть.</p>}
          <p role="status" className="text-sm text-amber-100">{busy?'Сохраняем…':last==='move'||last==='store'?'Расстановка сохранена для всей семьи.':last==='photo'?'Снимок добавлен в летопись.':''}</p>
        </div>
      </div>
      <div className="space-y-4">
        <Card className="space-y-3">
          <h2 className="font-bold">Угощения · {house.food} в запасе</h2>
          <p className="text-sm text-mist-300">Одно одобренное дело даёт семье одно угощение. Выбери вкус, чтобы покормить Искру.</p>
          <div className="grid grid-cols-3 gap-2">{treats.map(([code,title])=>
            <button key={code} className="den-treat" disabled={!house.food||busy} onClick={()=>{
              select(0)
              action.mutate({p_action:'feed',p_fed:house.fed,p_treat:code})
            }}><Snack flavor={code}/>{title}</button>)}</div>
          <p className="text-sm text-mist-300">Съедено за всё время · {house.fed}. Нажми на Искру, чтобы погладить.</p>
        </Card>
        <Card className="space-y-3">
          <h2 className="font-bold">Мебель и украшения · {house.goals.filter(n=>n<=house.fed).length} из {names.length}</h2>
          <p className="text-sm text-mist-300">Нажми на предмет, чтобы выбрать место. Под закрытыми предметами указано, сколько угощений нужно съесть.</p>
          <div className="grid grid-cols-4 gap-1">{names.map((name,i)=>{
            const goal=house.goals[i]
            return <button key={name} disabled={busy||house.fed<goal} aria-pressed={selected===i+1}
              className="den-item" onClick={()=>{
                select(i+1)
                requestAnimationFrame(()=>document.querySelector(room?'.living-room canvas':'.cabin')?.scrollIntoView({block:'center'}))
              }}>
              <Furniture item={i+1}/>{name}
              <small>{goal>house.fed?'🔒 '+goal:house.items[i+1]?'В доме':'В запасе'}</small>
            </button>
          })}</div>
        </Card>
      </div>
    </div>
    <Games earned={earned} memory={pal.data?.species==='penguin'}/>
    <History house={house} id={id}/>
  </section>
}
