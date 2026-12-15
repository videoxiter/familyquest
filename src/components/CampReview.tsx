import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { prettyError, rpc } from '../lib/api'
import { playFeedback, playSound } from '../lib/audio'
import { plural } from '../lib/format'
import { useAction } from '../lib/queries'
import type { Profile, TaskImage } from '../lib/types'
import { TaskArtFor } from './TaskArtwork'
import { TaskReturnActions } from './TaskReturnActions'
import { Button, Card } from './ui'

type ReviewPerson = { member_id: string; name: string; role: 'assignee' | 'helper'; coins: number }
type ReviewItem = {
  id: string; title: string; description: string | null; task_image: TaskImage | null
  submitted_at: string | null; people: ReviewPerson[]
}

export function CampReview({ profile, details }: { profile: Profile; details?:(id:string)=>ReactNode }) {
  const queue = useQuery({
    queryKey: ['camp-review', profile.id],
    queryFn: () => rpc<ReviewItem[]>('camp_review_queue'),
    refetchInterval: 30_000,
  })
  const review = useAction(({ item, reason }: { item: ReviewItem; reason: string | null }) =>
    rpc<{ status: string; people?: ReviewPerson[] }>('camp_review_assignment', {
      p_id: item.id, p_submitted: item.submitted_at, p_people: item.people, p_reason: reason,
    }),
  )
  const [selected,choose]=useState<ReviewItem[]>([])
  const [preview,show]=useState(false)
  const batch=useAction((list:ReviewItem[])=>rpc('hub_approve',{p_items:list.map(({id,submitted_at,people})=>({id,submitted_at,people}))}))
  const [expanded, setExpanded] = useState(false)
  const [returning, setReturning] = useState<{ id: string; reason: string } | null>(null)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const items = queue.data ?? []

  async function decide(item: ReviewItem, reason: string | null) {
    setNotice(null)
    try {
      const result = await review.mutateAsync({ item, reason })
      if (result.status === 'approved') {
        void playFeedback('approve', 'task_approved', profile.login)
        const awards = result.people?.map(person => `${person.name}: +${person.coins} 🪙`).join(' · ')
        setNotice({ text: `«${item.title}» одобрено${awards ? ` · ${awards}` : ''}`, error: false })
      } else {
        void playSound('save')
        setNotice({ text: `«${item.title}» возвращено на доработку`, error: false })
      }
      choose([]);show(false)
      setReturning(null)
    } catch (error) {
      setNotice({ text: prettyError(error), error: true })
      void queue.refetch()
    }
  }

  return (
    <Card className="camp-panel space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">На проверку Папе</h2>
        {items.length > 0 && <span className="rounded-full bg-amber-200/10 px-2.5 py-0.5 text-sm font-medium text-amber-200">{items.length}</span>}
      </div>
      {queue.isLoading && <p className="text-sm text-mist-300">Загружаем дела…</p>}
      {queue.isError && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить очередь. <button className="min-h-11 underline" onClick={() => void queue.refetch()}>Повторить</button></p>}
      {queue.isSuccess && items.length === 0 && <p className="text-sm text-mist-300">Все дела проверены.</p>}
      {notice && <p role={notice.error ? 'alert' : 'status'} className="animate-pop break-words text-sm text-amber-200">{notice.text}</p>}
      {selected.length>0&&<div className="space-y-2">
        {preview&&selected.map(x=><p key={x.id}>{x.title} · {x.people.map(person=>person.name+' +'+person.coins).join(', ')}</p>)}
        {preview&&<p>Если сумма изменится из-за лимита наград, группа останется без изменений. Проверь дела по одному.</p>}
        <Button disabled={review.isPending||batch.isPending} onClick={()=>{
          if(!preview){show(true);return}
          batch.mutate(selected,{onSuccess:()=>{setNotice({text:'Одобрено дел · '+selected.length,error:false});choose([]);show(false)},
            onError:e=>{setNotice({text:prettyError(e),error:true});choose([]);show(false);void queue.refetch()}})
        }}>{preview?'Подтвердить группу':'Проверить выбранные'} · {selected.length}</Button>
        <Button variant="ghost" disabled={batch.isPending} onClick={()=>{choose([]);show(false)}}>Снять выбор</Button>
      </div>}
      {items.slice(0, expanded ? items.length : 1).map(item => (
        <article className="space-y-3 rounded-xl border border-white/10 bg-ink-950/40 p-3" key={item.id}>
          {items.length>1&&<label className="block py-2"><input type="checkbox" disabled={batch.isPending||preview||selected.length>=30&&!selected.some(x=>x.id===item.id)} checked={selected.some(x=>x.id===item.id)} onChange={e=>choose(e.target.checked?[...selected,item]:selected.filter(x=>x.id!==item.id))}/> В группу</label>}
          <div className="flex items-start gap-3">
            <TaskArtFor task={item} />
            <div className="min-w-0">
              <h3 className="break-words font-medium">{item.title}</h3>
              {item.submitted_at && <p className="mt-1 text-xs text-mist-300">
                Отправлено {new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: profile.family.timezone }).format(new Date(item.submitted_at))}
              </p>}
              {item.description && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-mist-300">{item.description}</p>}
            </div>
          </div>
          <ul aria-label="Участники и награды" className="space-y-1 text-sm">
            {item.people.map(person => <li key={person.member_id} className="flex flex-wrap justify-between gap-x-2">
              <span className="break-words">{person.name} <span className="text-xs text-mist-300">· {person.role === 'helper' ? 'помощник' : 'исполнитель'}</span></span>
              <span className="font-medium tabular-nums text-amber-200">{person.coins} {plural(person.coins, 'монета', 'монеты', 'монет')}</span>
            </li>)}
          </ul>
          {details?.(item.id)}
          {returning?.id === item.id ? (
            <form className="space-y-2" onSubmit={event => {
              event.preventDefault()
              if (returning.reason.trim()) void decide(item, returning.reason.trim())
            }}>
              <label className="block text-sm" htmlFor={`review-reason-${item.id}`}>Что нужно поправить?</label>
              <textarea id={`review-reason-${item.id}`} autoFocus required maxLength={500}
                className="w-full rounded-xl border border-white/20 bg-white/5 px-3 py-2"
                value={returning.reason} onChange={event => setReturning({ id: item.id, reason: event.target.value })} />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={review.isPending || !returning.reason.trim()}>Вернуть на доработку</Button>
                <Button type="button" variant="ghost" disabled={review.isPending||batch.isPending} onClick={() => setReturning(null)}>Закрыть</Button>
              </div>
            </form>
          ) : <div className="flex flex-wrap gap-2">
            <Button disabled={review.isPending||batch.isPending} onClick={() => void decide(item, null)}>Одобрить</Button>
            <Button variant="ghost" disabled={review.isPending||batch.isPending} onClick={() => setReturning({ id: item.id, reason: '' })}>Вернуть</Button>
          </div>}
          <TaskReturnActions task={{ ...item, status: 'submitted' }} profile={profile}
            onReturned={text => setNotice({ text, error: false })} />
        </article>
      ))}
      {items.length > 1 && <Button variant="ghost" onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Свернуть список' : `Показать все дела · ${items.length}`}
      </Button>}
    </Card>
  )
}
