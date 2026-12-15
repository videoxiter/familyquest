import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Task, Profile } from '../lib/types'
import { timeOf } from '../lib/format'
import { rpc, prettyError } from '../lib/api'
import { useAction } from '../lib/queries'

function minute(s: string) {
  const [h, m] = s.split(':')
  return +h * 60 + Number(m)
}
function clock(n: number) {
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}
export function DayGuide({
  me,
  tasks,
  events,
  cap,
}: {
  me: Profile
  tasks: Task[]
  events: { details: { value?: string; extra?: string } }[]
  cap?: number
}) {
  const key = 'life:time:' + me.id
  const [period, change] = useState(() => {
    try {
      return localStorage.getItem(key)?.split(',') || ['08:00', '21:00']
    } catch {
      return ['08:00', '21:00']
    }
  })
  const zone = me.family.timezone
  const fmt = new Intl.DateTimeFormat('ru', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: zone,
  })
  const now = minute(fmt.format(Date.now()))
  let cursor = Math.max(now, minute(period[0])),
    budget = cap ?? 1440
  const blocks = events
    .map((x) => [minute(x.details.value || '00:00'), minute(x.details.extra || '00:00')])
    .sort((a, b) => a[0] - b[0])
  const schedule = tasks.map((t) => {
    const n = t.duration_minutes || 15
    let start = cursor
    for (const [a, b] of blocks) if (start < b && start + n > a) start = b
    const fits = start + n <= minute(period[1]) && n <= budget
    if (fits) {
      cursor = start + n
      budget -= n
    }
    const late = t.due_at && !t.keep_all_day && (t.overdue || start + n > minute(timeOf(t.due_at, zone)))
    return { t, start, end: start + n, fits, late }
  })
  return (
    <section className="hpanel space-y-3">
      <h2>План до вечера</h2>
      <p>
        Свободное время с учётом событий и твоего ориентира. Без оценки закладываем 15 минут. Расписание заданий
        останется прежним.
      </p>
      <div className="hrow">
        {period.map((value, i) => (
          <label key={i}>
            {i ? 'До' : 'С'}{' '}
            <input
              className="hc"
              type="time"
              value={value}
              onChange={(e) => {
                if (!e.target.value) return
                const p = [...period]
                p[i] = e.target.value
                change(p)
                try {
                  localStorage.setItem(key, p.join(','))
                } catch {
                  /* Доступно до перезагрузки */
                }
              }}
            />
          </label>
        ))}
      </div>
      {schedule.map(({ t, start, end, fits, late }) => (
        <Link className="block border-t border-white/10 py-2" key={t.id} to={'/today?view=tasks&item=' + t.id}>
          <b>
            {fits ? clock(start) + '–' + clock(end) : 'Нужно перенести'} · {t.title}
          </b>
          {late && <small>Проверь срок · можно попросить подмену</small>}
        </Link>
      ))}
      {!tasks.length && <p>Свободное время для себя и семьи.</p>}
      <div className="hrow">
        <Link className="hc" to="/life?tab=event">
          Добавить занятость
        </Link>
        <Link className="hc" to="/life?tab=offer">
          Попросить подмену
        </Link>
      </div>
    </section>
  )
}

export function QuickReminder({ task, zone }: { task: Task; zone: string }) {
  const action = useAction((n: number) => {
    const d = new Date(Date.now() + n * 60000)
    const pieces = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d)
    const get = (k: string) => pieces.find((x) => x.type === k)?.value
    return rpc('add_personal_reminder', {
      p_title: task.title,
      p_date: [get('year'), get('month'), get('day')].join('-'),
      p_time: get('hour') + ':' + get('minute'),
    })
  })
  return (
    <details>
      <summary>Напомнить через…</summary>
      <div className="hrow">
        {[10, 30, 60].map((n) => (
          <button key={n} className="hc" disabled={action.isPending} onClick={() => action.mutate(n)}>
            {n} мин
          </button>
        ))}
      </div>
      {action.isSuccess && <p role="status">Личное напоминание добавлено</p>}
      {action.isError && <p role="alert">{prettyError(action.error)}</p>}
    </details>
  )
}
