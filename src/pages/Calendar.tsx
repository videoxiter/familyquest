import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../lib/api'
import { dayLabel, timeOf } from '../lib/format'
import type { Profile } from '../lib/types'
import { PersonalTaskForm } from '../components/PersonalTaskForm'
import { usePlannedTasks, useToday, useTogetherTasks } from '../lib/queries'
import { TaskRouting } from '../components/TaskRouting'
import { Button, Card } from '../components/ui'

type Entry = {
  id: string; day: string; due_at: string | null; duration_minutes: number | null
  title: string; assignee_id: string | null; team: boolean; participants: string[] | null; status: string
}
type Week = { members: { id: string; name: string; color: string }[]; tasks: Entry[] }
const labels: Record<string, string> = {
  submitted: 'На проверке', rejected: 'Исправить', approved: 'Готово',
  missed: 'Срок истёк', pending: 'В плане', planned: 'По расписанию',
}
function move(day: string, count: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

function belongs(entry: Entry, id: string) {
  return entry.team ? entry.participants?.includes(id) : entry.assignee_id === id
}

export default function Calendar() {
  const me = useOutletContext<Profile>()
  const [adding, setAdding] = useState(false)
  const [day, select] = useState(me.today)
  const [member, filter] = useState('')
  const start = move(day, -((new Date(day).getUTCDay() + 6) % 7))
  const days = Array.from({ length: 7 }, (_, index) => move(start, index))
  const week = useQuery({
    queryKey: ['family-week', me.id, start],
    queryFn: () => rpc<Week>('family_week', { p_start: start }),
    refetchInterval: 30000,
  })
  const today = useToday()
  const planned = usePlannedTasks()
  const teams = useTogetherTasks()
  const editable = new Set([...(today.data ?? []), ...(planned.data ?? []), ...(teams.data ?? [])]
    .filter(task => task.can_edit).map(task => task.id))
  const members = week.data?.members ?? []
  const tasks = week.data?.tasks ?? []
  const visible = tasks.filter(task => !member || belongs(task, member))
  const list = visible.filter(task => task.day === day)
  const pending = tasks.filter(task => task.day === day && ['pending', 'planned', 'rejected'].includes(task.status))
  const open = pending.filter(task => !member || belongs(task, member))
  return <section className="week-view space-y-4">
    <Link className="inline-flex min-h-11 items-center text-accent" to="/today">← Сегодня</Link>
    <h1 className="text-2xl font-bold">Календарь семьи</h1>
    <div className="flex items-center justify-between gap-1">
      <Button variant="ghost" aria-label="Предыдущая неделя" onClick={() => select(move(day,-7))}>‹</Button>
      <button className="min-h-11" aria-label="Вернуться к текущей неделе" onClick={() => select(me.today)}>{dayLabel(start)} — {dayLabel(days[6])} · {day.slice(0,4)}</button>
      <Button variant="ghost" aria-label="Следующая неделя" onClick={() => select(move(day,7))}>›</Button>
    </div>
    {adding && <PersonalTaskForm initialDay={day} profile={me} onClose={() => setAdding(false)}
      onSaved={date => { select(date); setAdding(false) }} />}
    {!adding && day >= me.today && <Button onClick={() => setAdding(true)}>+ Дело на {dayLabel(day)}</Button>}
    <div className="week-days">
      {days.map((date,index) => <button key={date} aria-pressed={date === day} onClick={() => select(date)}>
        <span>{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'][index]}</span>
        <strong>{Number(date.slice(8))}</strong>
        <span>{week.data ? visible.filter(task => task.day === date).length : '…'}</span>
      </button>)}
    </div>
    <div className="camp-owners">
      <button aria-pressed={!member} onClick={() => filter('')}>Все</button>
      {members.map(person => {
        const work = pending.filter(task => belongs(task, person.id))
        return <button key={person.id} aria-pressed={member === person.id} onClick={() => filter(member === person.id ? '' : person.id)}>
          <span className="camp-owner-dot" style={{ backgroundColor: person.color }} />
          {person.name} · {work.reduce((sum,t) => sum + (t.duration_minutes ?? 0),0)} мин
        </button>
      })}
    </div>
    <h2 className="font-semibold">{dayLabel(day)} · На проверке {list.filter(t => t.status === 'submitted').length}</h2>
    <p className="text-xs text-mist-300">Под числом — количество дел. Время указано для оставшихся дел с известной длительностью. По расписанию показаны будущие повторы.</p>
    {open.some(t => !t.duration_minutes) && <p className="text-sm text-amber-200">Есть дела без указанного времени.</p>}
    {week.isLoading && <p>Загружаем неделю…</p>}
    {week.isError && <Button onClick={() => void week.refetch()}>Ошибка загрузки · Повторить</Button>}
    {week.isSuccess && !list.length && <p>На этот день дел нет.</p>}
    {list.map(task => {
      const people = members.filter(person => belongs(task,person.id))
      return <Card key={task.day + task.id} className="space-y-1">
        <p className="break-words font-medium">{task.title}</p>
        <p className="text-sm text-mist-300">{[timeOf(task.due_at,me.family.timezone), task.duration_minutes && task.duration_minutes + ' мин',labels[task.status]].filter(Boolean).join(' · ')}</p>
        <div className="flex flex-wrap gap-2 text-sm">{task.team ? 'Вместе' : !people.length && 'Общая очередь'}
          {people.map(person => <span className="inline-flex items-center gap-1" key={person.id}><span className="camp-owner-dot" style={{backgroundColor:person.color}} />{person.name}</span>)}
        </div>
        {task.status === 'pending' && <TaskRouting profile={me} task={{ ...task, can_edit: editable.has(task.id) }} together={Boolean(task.team)} />}
      </Card>
    })}
  </section>
}
