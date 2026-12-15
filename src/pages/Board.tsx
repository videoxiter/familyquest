import { usePreferences } from '../lib/preferences'
import { ProductPhoto, usePhotos } from '../components/ProductPhoto'
import { useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { prettyError, rpc } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Profile } from '../lib/types'
import { Button, Card } from '../components/ui'

const tabs = { shopping: 'Покупки', note: 'Заметки', poll: 'Голосования' }
type Kind = keyof typeof tabs
type Item = {
  id: string; kind: Kind; title: string; author: string; done: boolean; editable: boolean
  pinned: boolean; expires_at: string | null; expired: boolean; mine: number | null
  options: { label: string; votes: number }[]
}
const field = 'block w-full rounded-xl border border-white/20 bg-ink-950 p-3'
const prompts = { shopping: 'Что купить и сколько', note: 'Сообщение для семьи', poll: 'Вопрос для голосования' }

function BoardForm({ kind }: { kind: Kind }) {
  const [title, setTitle] = useState('')
  const [answers, setAnswers] = useState('')
  const [hours, setHours] = useState(kind === 'poll' ? '24' : '')
  const request = useRef({ key: '', id: '' })
  const add = useAction((params: Record<string, unknown>) => rpc<null>('add_board_item', params))
  const options = answers.split('\n').map(line => line.trim()).filter(Boolean)
  const invalid = kind === 'poll' && (options.length < 2 || options.length > 6 ||
    options.some(option => option.length > 80) || new Set(options.map(option => option.toLowerCase())).size !== options.length)
  return <Card>
    <form onSubmit={event => {
      event.preventDefault()
      if (add.isPending || !title.trim() || invalid) return
      const input = { p_kind: kind, p_title: title.trim(), p_options: options, p_hours: hours ? Number(hours) : null }
      const key = JSON.stringify(input)
      if (request.current.key !== key) request.current = { key, id: crypto.randomUUID() }
      add.mutate({ ...input, p_id: request.current.id }, { onSuccess: () => {
        request.current.key = ''
        setTitle('')
        setAnswers('')
      } })
    }}>
      <fieldset disabled={add.isPending} className="min-w-0 space-y-3">
        <label className="block text-sm">{prompts[kind]}
          <textarea className={field} rows={kind === 'shopping' ? 1 : 2} required maxLength={300} value={title}
            placeholder={kind === 'shopping' ? 'Например, молоко 2 л' : undefined} onChange={event => setTitle(event.target.value)} />
        </label>
        {kind === 'poll' && <label className="block text-sm">Ответы с новой строки · 2–6 разных вариантов до 80 символов
          <textarea rows={3} className={field} value={answers} onChange={event => setAnswers(event.target.value)} />
        </label>}
        {kind !== 'shopping' && <label className="block text-sm">Срок действия
          <select className={field} value={hours} onChange={event => setHours(event.target.value)}>
            <option value="">Без ограничения</option><option value="1">Час</option><option value="24">Сутки</option>
            <option value="72">Три дня</option><option value="168">Неделя</option>
          </select>
        </label>}
        <Button className="w-full" disabled={invalid || !title.trim()}>{add.isPending ? 'Сохраняю…' : kind === 'poll' ? 'Начать голосование' : 'Добавить'}</Button>
        {add.isError && <p role="alert">{prettyError(add.error)}</p>}
      </fieldset>
    </form>
  </Card>
}

export default function Board() {
  const me = useOutletContext<Profile>()
  const mail = usePreferences(me.id).data?.mail
  const [kind, select] = useState<Kind>('shopping')
  const photos = usePhotos(me.id, true, kind === 'shopping')
  const board = useQuery({ queryKey: ['family-board', me.family.id], queryFn: () => rpc<Item[]>('family_board'), refetchInterval: 10000 })
  const change = useAction(({ id, action, choice }: { id: string; action: string; choice?: number }) =>
    rpc<null>('change_board_item', { p_id: id, p_action: action, p_choice: choice ?? null }))
  const items = board.data?.filter(item => item.kind === kind) ?? []
  return <div className="space-y-4">
    <h1 className="text-2xl font-bold">Семья</h1>
    <nav className="family-links">
      <Link to="/mail">Почта{mail?' · '+mail:''}</Link>
      <Link to="/pulse">Активность и медали</Link>
      <Link to="/goals">Копилка и итоги</Link>
      <Link to="/calendar">Календарь</Link><Link to="/family">Сравнение</Link><Link to="/feed">Лента</Link>
      <Link to="/reminders">Напоминания</Link>
      {me.role === 'admin' && <Link to="/admin">Управление</Link>}
    </nav>
    <div className="camp-time" role="group" aria-label="Семейная доска">
      {(Object.keys(tabs) as Kind[]).map(tab => <button key={tab} aria-pressed={kind === tab} onClick={() => select(tab)}>{tabs[tab]}</button>)}
    </div>
    {(Object.keys(tabs) as Kind[]).map(tab => <div hidden={tab !== kind} key={tab}><BoardForm kind={tab} /></div>)}
    {board.isLoading && <p>Загружаем записи…</p>}
    {board.isError && <Button onClick={() => void board.refetch()}>Ошибка загрузки · Повторить</Button>}
    {change.isError && <p role="alert">{prettyError(change.error)}</p>}
    {board.isSuccess && !items.length && <p role="status">Здесь появятся общие записи семьи.</p>}
    {items.map(item => {
      function act(action: string, choice?: number) {
        if (action === 'archive' && !window.confirm('Убрать запись с доски всей семьи?')) return
        if (action === 'close' && !window.confirm('Завершить голосование для всей семьи?')) return
        change.mutate({ id: item.id, action, choice })
      }
      return <Card key={item.id}>
        <fieldset className="min-w-0 space-y-2" disabled={change.isPending}>
          <label className="flex items-center gap-3">
            {kind === 'shopping' && <input className="size-6 shrink-0" type="checkbox" checked={item.done} onChange={() => act(item.done ? 'restore' : 'buy')} />}
            <span className={'min-w-0 whitespace-pre-wrap break-words font-medium ' + (item.done ? 'line-through opacity-60' : '')}>{item.pinned && '📌 '}{item.title}</span>
          </label>
          {kind === 'shopping' && <ProductPhoto board editable={item.editable} item={item.id} title={item.title} version={photos.data?.[item.id]} />}
          <p className="text-xs text-mist-300">{item.author}
            {item.expired ? ' · Голосование завершено' : item.expires_at && ' · до ' + new Date(item.expires_at).toLocaleString('ru-RU',{timeZone:me.family.timezone,dateStyle:'short',timeStyle:'short'})}</p>
          {item.options.map((option,index) => <Button className="w-full break-all" key={index} variant={item.mine === index + 1 ? 'primary' : 'soft'}
            aria-pressed={item.mine === index + 1} disabled={item.expired} onClick={() => act('vote',index+1)}>
            {item.mine === index+1 && '✓ '}{option.label} · {option.votes}
          </Button>)}
          {item.editable && <div className="flex flex-wrap gap-3 text-sm text-accent">
            {kind === 'note' && <button className="min-h-11" onClick={() => act(item.pinned ? 'unpin' : 'pin')}>{item.pinned ? 'Открепить' : 'Закрепить'}</button>}
            {kind === 'poll' && !item.expired && <button className="min-h-11" onClick={() => act('close')}>Завершить</button>}
            <button className="min-h-11" onClick={() => act('archive')}>Убрать с доски</button>
          </div>}
        </fieldset>
      </Card>
    })}
  </div>
}
