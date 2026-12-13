import { useState } from 'react'
import { useRewards, useToday } from '../lib/queries'
import { orderByDuration } from '../lib/taskDuration'
import { fitTasks, traits } from '../lib/friendship'
import { Button, Card, Spinner } from './ui'
import { Pattern } from './Friendship'
import type { Kind } from './Animal'

function Day({quick}:{quick:boolean}){
  const [minutes,choose]=useState(15)
  const today=useToday()
  if(!today.data)return today.isError?<Button onClick={()=>void today.refetch()}>Загрузить дела</Button>:<Spinner/>
  const tasks=today.data.filter(t=>t.mine && (t.status==='pending'||t.status==='rejected'))
  const plan=fitTasks(orderByDuration(tasks,'shortest'),minutes)
  const total=tasks.reduce((n,t)=>n+(t.duration_minutes??0),0)
  const unknown=tasks.filter(t=>!t.duration_minutes).length
  if(!quick)return <div className="space-y-2">
    <p>Личных дел на сегодня · {tasks.length}. По оценкам — {total} мин.</p>
    <p>Срок прошёл · {tasks.filter(t=>t.overdue).length} · Исправить · {tasks.filter(t=>t.status==='rejected').length}</p>
    {!!unknown && <p>Без оценки времени · {unknown}. В сумму минут они не входят.</p>}
  </div>
  return <div className="space-y-3">
    <p>Сколько времени есть? Соберу короткие дела на сегодня.</p>
    <div className="flex flex-wrap gap-2">{[10,15,30].map(m=>
      <Button key={m} aria-pressed={minutes===m} variant={minutes===m?'primary':'soft'} onClick={()=>choose(m)}>{m} мин</Button>)}</div>
    <div aria-live="polite">{plan.length?plan.map(t=><p key={t.id}>{t.title} · {t.duration_minutes} мин</p>):'На это время подходящих дел нет.'}</div>
    {!!unknown && <p>Без оценки времени пропущено · {unknown}</p>}
  </div>
}

function Budget({coins}:{coins:number}){
  const {data,isError,refetch}=useRewards()
  const [amount,edit]=useState('5')
  if(!data)return isError?<Button onClick={()=>void refetch()}>Загрузить призы</Button>:<Spinner/>
  const prizes=data.rewards.filter(r=>!r.period_type && r.stock!==0 && r.price_coins>coins)
  if(!prizes.length)return <p>Среди доступных обычных призов нет тех, на которые ещё нужно копить.</p>
  return <div className="space-y-2">
    <label className="block">Сколько монет планируешь откладывать в неделю?
      <input className="mt-2 w-full rounded-xl bg-ink-950 p-3" inputMode="numeric" maxLength={5} value={amount} onChange={e=>edit(e.target.value.replace(/\D/g,''))}/>
    </label>
    {Number(amount)>0?prizes.map(r=><p key={r.id}>{r.title} · недель до цели — {Math.ceil((r.price_coins-coins)/Number(amount))}</p>):<p>Введи число больше нуля.</p>}
    <p className="text-sm text-mist-300">Это прогноз. Монеты останутся на счету.</p>
  </div>
}

const ideas=['Оглянись и найди три предмета любимого цвета.','Прислушайся. Какой самый тихий звук ты слышишь?','Посмотри в окно. Что изменилось с утра?','Вспомни, что сегодня заставило тебя улыбнуться.']
function Quiet(){
  const [i,next]=useState(0)
  return <div className="space-y-3"><p role="status">{ideas[i]}</p>
    <Button variant="soft" onClick={()=>next((i+1)%ideas.length)}>Другая идея</Button></div>
}

export function ExtraPower({kind,coins}:{kind:Kind;coins:number}){
  return <Card className="space-y-3">
    <p className="text-sm text-teal-200">Вторая способность · уровень 10</p>
    <h2 className="text-xl font-bold text-amber-100">{traits[kind][3]}</h2>
    {kind==='cat'?<Quiet/>:kind==='squirrel'?<Budget coins={coins}/>:kind==='penguin'?<Pattern/>:<Day quick={kind==='rabbit'}/>}
  </Card>
}
