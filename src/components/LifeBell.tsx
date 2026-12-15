import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { rpc, prettyError } from '../lib/api'
import { useAction } from '../lib/queries'
import { FamilyPushSettings } from './FamilyPushSettings'

type Notices = {
  events: { id: number; title: string; body: string; url: string; stamp: string }[]
  seen: number
  devices: number
  own: boolean
  start: string | null
  end: string | null
}
function useNotices(id: string) {
  return useQuery({
    queryKey: ['life-inbox', id],
    queryFn: () => rpc<Notices>('life_notifications'),
    refetchInterval: 30000,
    retry: 1,
    staleTime: 10000,
  })
}
export function LifeBell({ id }: { id: string }) {
  const { data } = useNotices(id)
  const n = data?.events.filter((x) => x.id > data.seen).length || 0
  return (
    <Link to="/life?tab=inbox" className="top-icon relative" aria-label={'Уведомления · ' + n}>
      🔔
      {n > 0 && (
        <b className="absolute -top-1 right-0 rounded-full bg-amber-200 px-1 text-[11px] text-slate-950">{n}</b>
      )}
    </Link>
  )
}
export function Inbox({ id, zone }: { id: string; zone: string }) {
  const { data, isError } = useNotices(id)
  const brief = useQuery({
    queryKey: ['brief', id],
    queryFn: () => rpc<{ am?: string; pm?: string }>('life_brief'),
  })
  const plan = useAction((args: Record<string, unknown>) => rpc('life_brief', args))
  const change = useAction((args: Record<string, unknown>) => rpc('life_notifications', args))
  const [saved, setSaved] = useState(false)
  if (!data) return <p>{isError ? 'Не удалось получить события' : 'Получаем события…'}</p>
  return (
    <>
      <div className="hrow">
        <Link className="hc" to="/reminders">
          Личные напоминания
        </Link>
        <Link className="hc" to="/settings">
          Подключить пуши
        </Link>
        <button
          className="hc"
          disabled={change.isPending || !data.events.length}
          onClick={() => change.mutate({ p_seen: data.events[0].id })}
        >
          Прочитано
        </button>
      </div>
      <details className="hpanel" open={!data.devices}>
        <summary>Уведомления семьи · подписок {data.devices}</summary>
        <p>
          Разрешение этого браузера ·{' '}
          {typeof Notification === 'undefined'
            ? 'не поддерживается'
            : Notification.permission === 'granted'
              ? 'есть'
              : Notification.permission === 'denied'
                ? 'заблокировано'
                : 'нужно разрешить'}
        </p>
        <FamilyPushSettings memberId={id} />
        <form
          className="space-y-3 mt-4"
          onChange={() => setSaved(false)}
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            if (!!f.get('start') !== !!f.get('end')) {
              alert('Для тихих часов нужны оба времени')
              return
            }
            change.mutate(
              { p_options: { own: f.has('own'), start: f.get('start') || null, end: f.get('end') || null } },
              { onSuccess: () => setSaved(true) },
            )
          }}
        >
          <label>
            <input type="checkbox" name="own" defaultChecked={data.own} /> Также получать свои действия с заданиями
            и призами
          </label>
          <p>
            Тихие часы для отдельных событий по времени семьи. Укажи оба времени или оставь оба пустыми.
            Напоминания, сводка и новости идут отдельно.
          </p>
          <div className="hrow">
            <label>
              С <input className="hc" type="time" name="start" defaultValue={data.start?.slice(0, 5)} />
            </label>
            <label>
              До <input className="hc" type="time" name="end" defaultValue={data.end?.slice(0, 5)} />
            </label>
            <button className="hc prime" disabled={change.isPending}>
              Сохранить
            </button>
            {saved && 'Сохранено'}
          </div>
        </form>
        {brief.data && (
          <form
            className="space-y-2 mt-4"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              plan.mutate({ p_save: true, p_am: f.get('am') || null, p_pm: f.get('pm') || null })
            }}
          >
            <h3>Личные обзоры · {zone}</h3>
            <p>
              Оставь время пустым, чтобы отключить обзор. В тихие часы и в режиме сводки отдельный обзор
              пропускается.
            </p>
            <div className="hrow">
              <label>
                План <input className="hc" type="time" name="am" defaultValue={brief.data.am?.slice(0, 5)} />
              </label>
              <label>
                Итоги <input className="hc" type="time" name="pm" defaultValue={brief.data.pm?.slice(0, 5)} />
              </label>
              <button className="hc" disabled={plan.isPending}>
                Сохранить обзоры
              </button>
            </div>
            {plan.isSuccess && <p>Расписание сохранено</p>}
            {plan.isError && <p role="alert">{prettyError(plan.error)}</p>}
          </form>
        )}
      </details>
      {change.isError && <p role="alert">{prettyError(change.error)}</p>}
      <small>Последние 100 доступных событий за 30 дней. Лента работает и без пушей.</small>
      {!data.events.length && <p>Здесь появятся новые события семьи.</p>}
      {data.events.map((x) => (
        <Link className="hpanel block" key={x.id} to={x.url.startsWith('./#/') ? x.url.slice(3) : '/today'}>
          <small>
            {new Date(x.stamp).toLocaleString('ru', { timeZone: zone })} · {x.title}
          </small>
          <strong>
            {x.id > data.seen ? '● ' : ''}
            {x.body}
          </strong>
        </Link>
      ))}
    </>
  )
}
