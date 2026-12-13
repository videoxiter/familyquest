import { Bond, Play } from '../components/Friendship'
import { ExtraPower } from '../components/ExtraPower'
import { traits } from '../lib/friendship'
import { Model, Fitting } from '../components/Fitting'
import { outfit, useWardrobe, worn } from '../lib/wardrobe'
import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useOutletContext } from 'react-router-dom'
import { Animal, pals, palKey, usePal, type Kind, type PalState } from '../components/Animal'
import { Button, Card, Spinner } from '../components/ui'
import { useRewards, useToday } from '../lib/queries'
import { rpc } from '../lib/api'
import { orderByDuration } from '../lib/taskDuration'
import type { Profile } from '../lib/types'

function Plan({fast}:{fast:boolean}){
  const today=useToday()
  if(!today.data)return today.isError?<Button onClick={()=>void today.refetch()}>Загрузить дела</Button>:<Spinner/>
  const tasks=today.data.filter(t=>t.mine && (t.status==='pending'||t.status==='rejected'))
  const list=fast?orderByDuration(tasks,'shortest').slice(0,1):tasks.sort((a,b)=>
    Number(b.status==='rejected')-Number(a.status==='rejected')||Number(b.overdue)-Number(a.overdue)||
    (a.due_at??a.due_date??'9999').localeCompare(b.due_at??b.due_date??'9999')).slice(0,3)
  return <div className="space-y-2">
    {list.length===0 && <p>На сегодня свободно. Загляни в общую очередь!</p>}
    {list.map((task,i)=><p key={task.id} className="rounded-xl bg-white/5 p-3">{i+1}. {task.title}
      {task.duration_minutes?' · '+task.duration_minutes+' мин':fast?' · время не указано':''}
      {task.status==='rejected'?' · исправить':task.overdue?' · срок прошёл':''}</p>)}
    <Link className="inline-flex min-h-11 items-center text-accent" to="/today">К делам →</Link>
  </div>
}
function Savings({coins}:{coins:number}){
  const prizes=useRewards()
  if(!prizes.data)return prizes.isError?<Button onClick={()=>void prizes.refetch()}>Загрузить призы</Button>:<Spinner/>
  const rewards=prizes.data.rewards.filter(r=>!r.period_type && r.stock!==0).sort((a,b)=>a.price_coins-b.price_coins)
  return <div className="space-y-2">
    <p>У тебя монет · {coins}</p>
    {!rewards.length && <p>Обычных призов пока нет.</p>}
    {rewards.map(r=><p key={r.id}>{r.title} · {coins>=r.price_coins?'Уже хватает!':'Осталось монет — '+(r.price_coins-coins)}</p>)}
    <Link className="inline-flex min-h-11 items-center text-accent" to="/rewards">К призам →</Link>
  </div>
}
function Pause(){
  const [end,start]=useState(0)
  const [now,tick]=useState(Date.now)
  const left=Math.max(0,Math.ceil((end-now)/1000))
  const active=left>0
  useEffect(()=>{
    if(!active)return
    const t=setInterval(()=>tick(Date.now()),250)
    return ()=>clearInterval(t)
  },[active])
  return <div className="space-y-4">
    {active?<div className="py-4 text-center"><div role="timer" className="pal-breathe mx-auto grid size-16 place-items-center rounded-full bg-teal-700 text-xl">{left}</div>
      <p className="mt-6">Отдохни от экрана. Послушай звуки вокруг.</p></div>:end>0 && <p role="status">Минутка прошла. Продолжим?</p>}
    <Button onClick={()=>{const time=Date.now();tick(time);start(active?0:time+60000)}}>{active?'Закончить паузу':'Начать минутку'}</Button>
  </div>
}
function Power({kind,coins}:{kind:Kind;coins:number}){
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold text-amber-100">{pals[kind][2]}</h2>
    <p>{pals[kind][3]}</p>
    {kind==='cat'?<Pause/>:kind==='squirrel'?<Savings coins={coins}/>:kind==='penguin'?
      <Link to="/den" className="inline-flex min-h-11 items-center text-accent">Домик Искры → «Найди пары»</Link>:<Plan fast={kind==='rabbit'}/>}
  </Card>
}

function Choose({data,me}:{data:PalState;me:Profile}){
  const client=useQueryClient()
  const [kind,pick]=useState<Kind>(data.species==='none'?'rabbit':data.species)
  const closet=useWardrobe(me.id)
  const [fitting,open]=useState(false)
  const look=outfit(data.done,worn(closet.data,kind))
  const [names,rename]=useState(data.names)
  const change=useMutation({
    mutationFn:(species:Kind|'none')=>rpc<PalState>('my_familiar',{p_species:species,p_name:names[kind]?.trim()??'',p_revision:data.revision}),
    onSuccess:async state=>{
      await client.cancelQueries({queryKey:palKey(me.id)})
      client.setQueryData(palKey(me.id),state)
    },
    onError:()=>void client.invalidateQueries({queryKey:palKey(me.id)})
  })
  const chosen=kind===data.species
  const unchanged=chosen && (names[kind]??'').trim()===(data.names[kind]??'')
  return <div className="grid items-start gap-4 md:grid-cols-2">
    <div className="space-y-3">
      <div className="pal-stage space-y-3" data-legend={look.sky==='aurora'}>
        <Button variant="soft" aria-expanded={fitting} onClick={()=>open(!fitting)}>{fitting?'Закрыть гардероб':'Гардероб'}</Button>
        {fitting && closet.data?<Fitting key={kind} kind={kind} done={data.done} id={me.id} data={closet.data}/>:<>
          <Model kind={kind} done={data.done} look={look}/>
          {fitting && (closet.isLoading?<Spinner/>:<Button onClick={()=>void closet.refetch()}>Загрузить гардероб ещё раз</Button>)}
        </>}
        <h2 className="break-words text-xl font-bold">{names[kind]?.trim()||pals[kind][1]} · {pals[kind][0]}</h2>
        {data.done>=5 && <p className="text-teal-100">«{traits[kind][0]}»</p>}
        <p>{pals[kind][3]}</p>
        <Button className="md:hidden" variant="ghost" onClick={()=>document.querySelector<HTMLButtonElement>('.pal-choice[aria-pressed=true]')?.focus()}>К списку зверьков ↓</Button>
        <p className="text-sm text-amber-100">{data.done>=10?'Вторая способность':'С уровня 10'} · {traits[kind][3]}</p>
        <input aria-label="Имя зверька" maxLength={20} className="w-full rounded-xl bg-ink-950 p-3" placeholder={'Имя по умолчанию — '+pals[kind][1]}
          value={names[kind]??''} onChange={e=>rename({...names,[kind]:e.target.value})}/>
        <Button className="w-full" variant={unchanged?'soft':'primary'} disabled={change.isPending||unchanged} onClick={()=>change.mutate(kind)}>
          {chosen?unchanged?'Мой спутник ✓':'Сохранить имя':'Выбрать спутника'}</Button>
        {change.isError && <p role="alert">Выбор не сохранён. Проверь связь и повтори.</p>}
      </div>
      <Bond done={data.done}/>
      {chosen && <Power kind={kind} coins={me.coins}/>}
      {chosen && data.done>=10 && <ExtraPower kind={kind} coins={me.coins}/>}
      {chosen && data.done>=15 && <Play key={kind} kind={kind} done={data.done}/>}
    </div>
    <div className="space-y-3">
      <div className="grid gap-2">{(Object.keys(pals) as Kind[]).map(k=><button key={k} className="pal-choice" aria-pressed={kind===k}
        disabled={change.isPending} onClick={()=>{
          pick(k)
          document.querySelector('.pal-stage')?.scrollIntoView({block:'center'})
        }}>
        <Animal kind={k} done={data.done} look={worn(closet.data,k)}/>
        <span><strong>{pals[k][0]} {k===data.species?'✓':''}</strong><br/>{pals[k][2]}</span>
      </button>)}</div>
      <Card className="space-y-2">
        <p>Смена зверька сохраняет имена и прогресс. Для способностей и игр нажми «Выбрать спутника».</p>
        {data.species!=='none' && <Button variant="ghost" disabled={change.isPending} onClick={()=>change.mutate('none')}>Гулять без спутника</Button>}
      </Card>
    </div>
  </div>
}

export default function Pals(){
  const me=useOutletContext<Profile>()
  const query=usePal(me.id)
  return <section className="space-y-4">
    <Link className="inline-flex min-h-11 items-center text-accent" to="/today">← Сегодня</Link>
    <h1 className="text-2xl font-bold">Мой зверёк</h1>
    <p>Выбери личного помощника. Искра остаётся в семейном домике.</p>
    {query.data?<Choose key={me.id+'-'+query.data.revision} data={query.data} me={me}/>:query.isError?
      <Button onClick={()=>void query.refetch()}>Загрузить ещё раз</Button>:<Spinner/>}
  </section>
}
