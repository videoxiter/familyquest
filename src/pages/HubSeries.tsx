import { useState } from 'react'
import { useAction, useTaskAssignees } from '../lib/queries'
import { prettyError, rpc } from '../lib/api'
import { CATEGORIES } from '../lib/categories'
import type { Profile } from '../lib/types'

export type Series = {
  id: string
  title: string
  category: string
  time: string | null
  duration: number
  approval: string
  owner: string | null
  locked: boolean
  days: number[] | null
  repeat: string
  cycle: Rule | null
}
type Rule = {
  title: string
  category: string
  start: string
  time: string | null
  approval: string
  duration: number
  interval: number
  mode: string
  days: number[]
  people: string[]
  order: string
  away: string
  until: string | null
}
const names = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
const modes: Record<string, string> = {
  interval: 'Каждые N дней',
  week: 'По дням недели',
  month: 'Ежемесячно',
  year: 'Ежегодно',
  after: 'После выполнения',
}
export function describe(s: Series) {
  const c = s.cycle
  if (c?.mode === 'after') return 'Через ' + c.interval + ' дн. после выполнения'
  if (c?.mode === 'interval') return c.interval === 1 ? 'Ежедневно' : 'Каждые ' + c.interval + ' дн.'
  if (c?.mode === 'week' || (!c && s.repeat === 'weekly'))
    return (
      (c?.interval === 2 ? 'Раз в две недели · ' : '') +
      (s.days ?? [1, 2, 3, 4, 5, 6, 7]).map((i) => names[i - 1]).join(' ')
    )
  return c ? modes[c.mode] : s.repeat === 'daily' ? 'Ежедневно' : 'Каждый месяц'
}
export function HubSeries({ me, series, close }: { me: Profile; series?: Series; close: () => void }) {
  const members = useTaskAssignees(true)
  const [r, set] = useState<Rule>(() => ({
    ...{
      title: series?.title ?? '',
      category: series?.category ?? 'дом',
      time: series?.time ?? null,
      approval: series?.approval ?? 'review',
      duration: series?.duration ?? 15,
      interval: 1,
      mode: series?.repeat === 'monthly' ? 'month' : series?.repeat === 'weekly' ? 'week' : 'interval',
      days: series?.days ?? [1, 2, 3, 4, 5],
      people: series?.owner ? [series.owner] : [],
      order: 'turn',
      away: '',
      until: null,
    },
    ...series?.cycle,
    start: series?.cycle && series.cycle.start > me.today ? series.cycle.start : me.today,
  }))
  const change = (x: Partial<Rule>) => set({ ...r, ...x })
  const action = useAction((rule: Rule | null) => rpc('hub_series', { p_id: series?.id ?? null, p_rule: rule }))
  function save(rule: Rule | null) {
    action.mutate(rule, { onSuccess: close })
  }
  return (
    <form
      className="hpanel space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        save(r)
      }}
    >
      <h2>{series ? 'Изменить серию' : 'Новая серия'}</h2>
      <p>
        Уже созданные дела останутся как есть. Изменения действуют с выбранной даты. Если в месяце нет такого
        числа, повтор пропускается.
      </p>
      <input
        className="hc w-full"
        aria-label="Название серии"
        required
        maxLength={100}
        placeholder="Название серии"
        value={r.title}
        onChange={(e) => change({ title: e.target.value })}
      />
      <div className="hrow">
        <label>
          Категория{' '}
          <select className="hc" value={r.category} onChange={(e) => change({ category: e.target.value })}>
            {[...new Set([...CATEGORIES, r.category])].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label>
          Первый день{' '}
          <input
            className="hc"
            required
            type="date"
            min={me.today}
            value={r.start}
            onChange={(e) => change({ start: e.target.value })}
          />
        </label>
        <label>
          Время{' '}
          <input
            type="time"
            className="hc"
            value={r.time?.slice(0, 5) ?? ''}
            onChange={(e) => change({ time: e.target.value || null })}
          />
        </label>
        <label>
          Минут{' '}
          <input
            type="number"
            className="hc w-24"
            min={1}
            max={480}
            required
            value={r.duration || ''}
            onChange={(e) => change({ duration: +e.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={r.approval === 'review'}
            onChange={(e) => change({ approval: e.target.checked ? 'review' : 'auto' })}
          />{' '}
          С проверкой
        </label>
      </div>
      <div className="hrow">
        {['Каждый день', 'Будни', 'Выходные', 'Раз в две недели'].map((x, i) => (
          <button
            type="button"
            className="hc"
            key={x}
            onClick={() =>
              change({
                mode: i === 0 ? 'interval' : 'week',
                days:
                  i === 2 ? [6, 7] : i === 3 ? [new Date(r.start + 'T12:00Z').getUTCDay() || 7] : [1, 2, 3, 4, 5],
                interval: i === 3 ? 2 : 1,
              })
            }
          >
            {x}
          </button>
        ))}
      </div>
      <div className="hrow">
        <select
          className="hc"
          aria-label="Повтор"
          value={r.mode}
          onChange={(e) => change({ mode: e.target.value, interval: 1 })}
        >
          {Object.entries(modes).map(([v, x]) => (
            <option key={v} value={v}>
              {x}
            </option>
          ))}
        </select>
        {!['month', 'year'].includes(r.mode) && (
          <label>
            Интервал{' '}
            <input
              className="hc w-20"
              type="number"
              min={1}
              max={r.mode === 'week' ? 2 : 365}
              required
              value={r.interval || ''}
              onChange={(e) => change({ interval: +e.target.value })}
            />{' '}
            {r.mode === 'week' ? 'нед.' : 'дн.'}
          </label>
        )}
      </div>
      {r.mode === 'week' && (
        <div className="hrow">
          {names.map((x, i) => (
            <button
              type="button"
              key={x}
              className="hc"
              aria-pressed={r.days.includes(i + 1)}
              onClick={() =>
                change({
                  days: r.days.includes(i + 1) ? r.days.filter((d) => d !== i + 1) : [...r.days, i + 1].sort(),
                })
              }
            >
              {x}
            </button>
          ))}
        </div>
      )}
      <h3>Исполнители по порядку</h3>
      <p>Выбери участников по очереди. Без исполнителей дело попадёт в общий бэклог.</p>
      <div className="hrow">
        {members.data?.map((m) => (
          <button
            type="button"
            key={m.id}
            className="hc"
            aria-pressed={r.people.includes(m.id)}
            onClick={() =>
              change({
                people: r.people.includes(m.id) ? r.people.filter((x) => x !== m.id) : [...r.people, m.id],
                away: '',
                until: null,
              })
            }
          >
            {r.people.includes(m.id) ? r.people.indexOf(m.id) + 1 + ' · ' : ''}
            {m.name}
          </button>
        ))}
      </div>
      {r.people.length > 1 && (
        <div className="hrow">
          <select
            aria-label="Распределение"
            className="hc"
            value={r.order}
            onChange={(e) => change({ order: e.target.value })}
          >
            <option value="turn">По очереди</option>
            <option value="weekday">По дням с понедельника по кругу</option>
          </select>
          <select
            aria-label="Отсутствует"
            className="hc"
            value={r.away}
            onChange={(e) => change({ away: e.target.value })}
          >
            <option value="">Все дома</option>
            {members.data
              ?.filter((x) => r.people.includes(x.id))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  Пропускает · {x.name}
                </option>
              ))}
          </select>
          {r.away && (
            <label>
              По{' '}
              <input
                required
                type="date"
                className="hc"
                min={me.today}
                value={r.until ?? ''}
                onChange={(e) => change({ until: e.target.value })}
              />
            </label>
          )}
        </div>
      )}
      {action.isError && <p role="alert">{prettyError(action.error)}</p>}
      <div className="hrow">
        <button
          className="hc prime"
          disabled={action.isPending || !members.data || (r.mode === 'week' && !r.days.length)}
        >
          Сохранить серию
        </button>
        <button type="button" className="hc" onClick={close}>
          Закрыть
        </button>
        {series && (
          <button
            type="button"
            className="hc"
            disabled={action.isPending}
            onClick={() => {
              if (confirm('Остановить будущие повторы?')) save(null)
            }}
          >
            Остановить серию
          </button>
        )}
      </div>
    </form>
  )
}
