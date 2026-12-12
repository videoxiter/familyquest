import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import type { Profile } from '../lib/types'
import { Button, Card, ProgressBar, Spinner } from '../components/ui'
import './pulse.css'

const badges = {
  bee: ['🐝','Пчёлка недели','Одобренные дела в три разных дня'],
  helper: ['🤝','Надёжный помощник','Получить награду за помощь в деле'],
  heart: ['♥','Доброе сердце','Отправить благодарность в ленте'],
  growth: ['🌱','Шаг вперёд','Превзойти прошлую неделю по числу дел, если на ней было хотя бы одно дело'],
  team: ['✨','Душа команды','Закончить свою часть одобренного общего дела'],
  study: ['📚','Знаток','Получить награду за оценку. Видно только тебе'],
  clock: ['⏱','Точно в срок','Три одобренных дела со сроком, завершённые вовремя'],
}
type Badge = keyof typeof badges
type Day = { day:string; done:number; coins:number }
type PulseData = {
  weeks: { start:string; members:{name:string; mine:boolean; badges:Badge[]}[] }[]
  daily: Day[]
  categories: { category:string; span:number; tasks:number; minutes:number; unknown:number }[]
}
const date = (day:string) => day.slice(5).split('-').reverse().join('.')

function Medals({ weeks }: Pick<PulseData,'weeks'>) {
  const [offset,setOffset] = useState(0)
  const week = weeks[offset]
  return <Card className="space-y-3">
    <h2 className="text-xl font-bold">Медали семьи</h2>
    <div className="flex items-center justify-between gap-1">
      <Button variant="soft" aria-label="На неделю раньше" disabled={offset===weeks.length-1} onClick={()=>setOffset(offset+1)}>‹</Button>
      <button className="min-h-11 text-sm" onClick={()=>setOffset(0)}>{offset===0?'Эта неделя':'Неделя'} с {date(week.start)}</button>
      <Button variant="soft" aria-label="На неделю позже" disabled={!offset} onClick={()=>setOffset(offset-1)}>›</Button>
    </div>
    {week.members.map((person,i)=><section key={week.start+i}>
      <h3 className="mb-2 break-words font-medium">{person.name}{person.mine?' · ты':''}</h3>
      <div className="flex flex-wrap gap-2">
        {person.badges.map(code=><span className="medal" key={code}><b aria-hidden="true">{badges[code][0]}</b>{badges[code][1]}</span>)}
        {!person.badges.length && <span className="text-sm text-mist-300">Пока без медалей</span>}
      </div>
    </section>)}
    <details className="text-sm">
      <summary className="cursor-pointer py-3 text-accent">Как получить медали</summary>
      {Object.values(badges).map(([icon,name,rule])=><p key={name} className="mb-2">{icon} <strong>{name}</strong> · {rule}</p>)}
      <p>Медали пересчитываются по событиям недели. Монеты и опыт за них не начисляются.</p>
    </details>
  </Card>
}

function Activity({daily,categories}: Pick<PulseData,'daily'|'categories'>) {
  const [span,setSpan] = useState(7)
  const [metric,setMetric] = useState<'done'|'coins'>('done')
  const [selected,select] = useState('')
  const days = daily.slice(0,span).reverse()
  const current = days.find(d=>d.day===selected) ?? days[span-1]
  const sum = (list: Day[]) => list.reduce((n,d)=>n+d[metric],0)
  const best = Math.max(...days.map(d=>d[metric]))
  const items = categories.filter(c=>c.span===span)
  return <Card className="space-y-3 border-teal-300/20 bg-gradient-to-br from-teal-900/50 to-slate-950">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">Моя активность</h2>
      <div className="flex gap-1">
        {[7,30].map(n=><Button className="px-2 text-sm" key={n} aria-pressed={span===n} variant={span===n?'primary':'soft'}
          onClick={()=>{setSpan(n); select('')}}>{n} дней</Button>)}
      </div>
    </div>
    <div className="flex gap-2">
      {(['done','coins'] as const).map(key=><button key={key} aria-pressed={metric===key} className="min-h-11 border-b-2 border-transparent px-2 aria-pressed:border-teal-300 aria-pressed:text-teal-200" onClick={()=>setMetric(key)}>
        {key==='done'?'Дела':'Монеты'}
      </button>)}
    </div>
    <div className="flex items-center gap-3">
      <strong className="text-4xl text-teal-200">{sum(days)}</strong>
      <p className="text-sm text-mist-300">{date(days[0].day)} — {date(days[span-1].day)}<br/>Предыдущие {span} дней · {sum(daily.slice(span,span*2))}</p>
    </div>
    <div className="pulse-days" data-span={span}>
      {days.map(d=><button key={d.day} aria-pressed={d.day===current.day}
        aria-label={date(d.day)+' · дел '+d.done+', монет '+d.coins} onClick={()=>select(d.day)}>
        <i style={{height: (best?d[metric]/best*100:0)+'%'}}/>
        <span>{d.day.slice(-2)}</span>
      </button>)}
    </div>
    <p role="status" className="text-sm">{date(current.day)} · Дел {current.done} · Монет {current.coins}</p>
    {best>0 && <p className="text-sm text-amber-200">Лучший день периода · {date(days.find(d=>d[metric]===best)!.day)} · {best}</p>}
    <p className="text-xs text-mist-300">Дела по дате одобрения. Монеты за задания до расходов и возвратов. Нажми на день для подробностей.</p>
    <details>
      <summary className="cursor-pointer py-2 text-sm text-accent">Плановое время по категориям</summary>
      {!items.length && <p>Пока нет одобренных дел.</p>}
      {items.map(item=><div key={item.category} className="my-3 space-y-1 break-words text-sm">
        <p>{item.category} · дел {item.tasks} · {item.unknown && !item.minutes ? 'время не указано' : item.minutes+' мин'+(item.unknown?' · без оценки '+item.unknown:'')}</p>
        <ProgressBar value={item.minutes} max={items[0].minutes}/>
      </div>)}
      <p className="text-xs text-mist-300">Учитываем длительность из карточек выполненных дел. Фактическое время может отличаться.</p>
    </details>
  </Card>
}

export default function Pulse() {
  const me = useOutletContext<Profile>()
  const query = useQuery({queryKey:['pulse',me.id],queryFn:()=>rpc<PulseData>('family_pulse'),refetchInterval:60000})
  const data = query.data
  return <section className="space-y-4">
    <Link to="/board" className="inline-flex min-h-11 items-center text-accent">← Семья</Link>
    <h1 className="text-2xl font-bold">Активность и медали</h1>
    {query.isError && <Button onClick={()=>void query.refetch()}>Повторить загрузку</Button>}
    {query.isLoading && <Spinner/>}
    {data && <div className="grid items-start gap-4 md:grid-cols-2">
      <Activity daily={data.daily} categories={data.categories}/>
      <Medals weeks={data.weeks}/>
    </div>}
    <Link to="/calendar" className="inline-flex min-h-11 items-center text-accent">Нагрузка в календаре →</Link>
  </section>
}
