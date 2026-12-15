import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Card, Empty } from '../components/ui'
import { rpc, prettyError } from '../lib/api'
import { pushConfigured } from '../lib/push'

type Reminder = { id: string; title: string; due_at: string; done_at: string | null }
type ReminderList = { timezone: string; push_ready: boolean; items: Reminder[] }

export default function Reminders() {
  const client = useQueryClient()
  const list = useQuery({ queryKey: ['reminders'], queryFn: () => rpc<ReminderList>('my_reminders') })
  const draft=useLocation().state?.reminder
  const [title, setTitle] = useState<string>(draft?.title??'')
  const [date, setDate] = useState<string>(draft?.day??'')
  const [time, setTime] = useState('')
  const mutation = useMutation({
    mutationFn: (action: { id: string; remove: boolean } | null) => action
      ? rpc('update_personal_reminder', { p_id: action.id, p_remove: action.remove })
      : rpc('add_personal_reminder', { p_title: title, p_date: date, p_time: time }),
    onSuccess: (_result, action) => {
      if (!action) { setTitle(''); setDate(''); setTime('') }
      return client.invalidateQueries({ queryKey: ['reminders'] })
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    mutation.mutate(null)
  }

  const zone = list.data?.timezone
  const format = (due: string) => new Date(due).toLocaleString('ru-RU', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: zone,
  })

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Напоминания</h1>
      <p className="text-sm text-mist-300">Видны только тебе. За них монеты и опыт не начисляются.</p>
      <Link to="/push-help" className="inline-block text-sm font-semibold text-accent underline">Как включить уведомления</Link>
      {list.data && (!list.data.push_ready || !pushConfigured) && <p className="text-sm text-amber-200">Уведомления на устройстве пока недоступны. Напоминания остаются в этом списке.</p>}
      <Card>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm">Что напомнить
            <input className="mt-1 block w-full rounded-lg border border-white/15 bg-black/25 p-2" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="min-w-0 text-sm">Дата
              <input type="date" className="mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-black/25 p-2" value={date} onChange={(e) => setDate(e.target.value)} required />
            </label>
            <label className="min-w-0 text-sm">Время
              <input type="time" className="mt-1 block w-full min-w-0 rounded-lg border border-white/15 bg-black/25 p-2" value={time} onChange={(e) => setTime(e.target.value)} required />
            </label>
          </div>
          {zone && <p className="text-xs text-mist-400">Часовой пояс семьи · {zone}</p>}
          <Button disabled={!list.data || mutation.isPending || !title.trim()}>Добавить напоминание</Button>
        </form>
      </Card>
      {(mutation.error || list.error) && <p role="alert" className="text-sm text-amber-200">{prettyError(mutation.error || list.error)}</p>}
      {list.isLoading && <p role="status">Загрузка…</p>}
      {list.data?.items.length === 0 && <Empty>Здесь появятся твои напоминания.</Empty>}
      {list.data?.items.map((item) => (
        <Card key={item.id} className="space-y-2">
          <p className="break-words font-semibold">{item.title}</p>
          <p className="text-xs text-mist-300">{format(item.due_at)}{item.done_at ? ' · Выполнено' : Date.parse(item.due_at) < Date.now() ? ' · Время наступило' : ''}</p>
          <div className="flex flex-wrap gap-2">
            {!item.done_at && <Button variant="ghost" disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, remove: false })}>Готово</Button>}
            <Button aria-label={'Удалить напоминание «' + item.title + '»'} variant="ghost" disabled={mutation.isPending} onClick={() => mutation.mutate({ id: item.id, remove: true })}>Удалить</Button>
          </div>
        </Card>
      ))}
    </div>
  )
}
