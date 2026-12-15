import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import type { Task, Profile } from '../lib/types'
import { useAction, useTaskAssignees } from '../lib/queries'
import { prettyError, rpc } from '../lib/api'
import { timeOf, dayLabel } from '../lib/format'
import { PersonalTaskForm } from '../components/PersonalTaskForm'
import { QuickReminder } from './DayGuide'
import { TaskRouting } from '../components/TaskRouting'
import { TaskReturnActions } from '../components/TaskReturnActions'
import { TaskArtFor } from '../components/TaskArtwork'
import { CampReview } from '../components/CampReview'
import { FocusTask } from '../components/FocusTask'
import { WhatsNewBanner } from '../components/WhatsNewBanner'
import { HubDetail } from './HubDetail'
import { HubSeries, describe, type Series } from './HubSeries'
import './hub.css'

type Item = Task & {
  offline?:boolean
  created_by?: string
  created_at?: string
  author?: string
  template_id?: string
  home_effect?: string
  focus?: string
  until_at?: string
  paused?: number
}
type Props = {
  me: Profile
  fallback: Task[]
  take: (t: Task) => void
  finish: (t: Task) => void
  busy: boolean
  review: boolean
  flash: string | null
  say: (s: string) => void
  team: ReactNode
  teamCount: number
  help: ReactNode
  helpCount: number
  request: (t: Task) => ReactNode
  changed: ReactNode
  choices: ReactNode
}
const labels: Record<string, string> = {
  home: 'Главная',
  mine: 'Мои дела',
  family: 'Дела семьи',
  pool: 'Общий бэклог',
  created: 'Созданные мной',
  series: 'Регулярные дела',
  review: 'На проверку',
  team: 'Вместе',
  help: 'Помощь',
  board: 'Доска дел',
  history: 'История',
  tasks: 'Все задания',
  create: 'Создать дело',
  world: 'Наш мир',
  more: 'Ещё',
  game: 'Игровая главная',
}
const hints: Record<string, string> = {
  mine: 'Я исполнитель',
  family: 'Кто чем занят',
  pool: 'Можно взять себе',
  created: 'Я автор',
  series: 'Расписание и повторы',
  review: 'Ждут решения',
  team: 'Общие усилия',
  help: 'Просьбы семьи',
  board: 'По статусам',
  history: 'За 90 дней',
  tasks: 'Поиск по всем спискам',
}
const icons = ['⌂', '✓', '♧', '▤', '✎', '↻', '◎', '∞', '♡', '▥', '◷', '⌕', '＋', '✧', '•••', '☆']
const presets = { self: 'Себе', other: 'Другому', queue: 'В бэклог', together: 'Вместе' }
const active = (t: Item) => t.status === 'pending' || t.status === 'rejected'
const state = (t: Item) =>
  t.offline?'Ждёт синхронизации':
  (
    ({
      submitted: 'На проверке',
      approved: 'Выполнено',
      missed: 'Пропущено',
      cancelled: 'Отменено',
      skipped: 'Пропущено',
    }) as Record<string, string>
  )[t.status] ||
  (t.focus === 'working'
    ? 'В работе'
    : t.focus === 'paused'
      ? 'На паузе'
      : t.status === 'rejected'
        ? 'Исправить'
        : t.in_pool
          ? 'Свободно'
          : t.focus === 'expired'
            ? 'Время вышло'
            : 'Назначено')
function shift(day: string, n: number) {
  return new Date(Date.parse(day) + 86400000 * n).toISOString().slice(0, 10)
}
function read(key: string, defaultValue = '') {
  try {
    return localStorage.getItem(key) ?? defaultValue
  } catch {
    return defaultValue
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Настройки останутся до перезагрузки */
  }
}
const link = (v: string) => '/today?view=' + v
const blank = {
  q: '',
  person: '',
  author: '',
  category: '',
  status: '',
  date: '',
  minutes: '',
  reward: '',
  route: '',
  sort: '',
  kind: '',
}
const base = ['mine', 'family', 'pool', 'created', 'series', 'review']
const modes: Record<string, string[]> = {
  Стандартный: base,
  Компактный: ['mine', 'pool'],
  Родитель: ['review', 'family', 'created', 'series', 'pool', 'mine'],
  Ребёнок: ['mine', 'pool', 'team', 'help'],
  Семья: ['family', 'board', 'team', 'help', 'mine', 'pool'],
  Игровой: ['mine', 'world', 'game', 'team'],
}
export function TaskHub(p: Props) {
  const { me } = p
  const [params, setParams] = useSearchParams()
  const key = 'fq:hub:' + me.id + ':'
  const [start, setStart] = useState(() => read(key + 'start', 'home'))
  const [blocks, setBlocks] = useState(() =>
    read(key + 'blocks', base.join())
      .split(',')
      .filter((x) => Object.hasOwn(labels, x)),
  )
  const [slim, setSlim] = useState(() => read(key + 'slim') === '1')
  const requested = params.get('view') ?? ''
  const view = Object.hasOwn(labels, requested) ? requested : 'home'
  const [draft, setDraft] = useState<Item>()
  const [preset, setPreset] = useState<keyof typeof presets>('self')
  const [editing, setEditing] = useState<Series | null>()
  const [detail, show] = useState('')
  const [limit, setLimit] = useState(24)
  const [group, groupBy] = useState('Исполнитель')
  const [filter, set] = useState(blank)
  const [saved, setSaved] = useState(() => read(key + 'filters'))
  const [swipe, setSwipe] = useState('')
  const [pinned, pin] = useState(() =>
    read(key + 'pinned')
      .split(',')
      .filter(Boolean),
  )
  const [onlyPins, filterPins] = useState(false)
  const [tag, filterTag] = useState('')
  const [tags, setTags] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(read(key + 'tags', '{}'))
    } catch {
      return {}
    }
  })
  const [after, depend] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(read(key + 'after', '{}'))
    } catch {
      return {}
    }
  })
  const touch = useRef(0)
  const go = (v: string) => setParams({ view: v })
  useEffect(() => {
    if (!params.has('view')) {
      const first = start === 'last' ? read(key + 'last', 'home') : start
      if (first !== 'home' && Object.hasOwn(labels, first)) setParams({ view: first }, { replace: true })
    } else if (view !== 'create' && view !== 'more') save(key + 'last', view)
    set(blank)
    filterPins(false)
    filterTag('')
    setLimit(24)
    show(params.get('item') || '')
    setEditing(undefined)
    window.scrollTo(0, 0)
    if (view !== 'create') {
      setDraft(undefined)
      setPreset('self')
    }
  }, [view, key, params, setParams, start])
  const hub = useQuery({
    queryKey: ['task-hub', me.id, me.today],
    queryFn: () =>
      rpc<{
        tasks: Item[]
        series: Series[]
        load?: { id: string; n: number; mins: number; working: number; unknown: boolean }[]
      }>('task_hub'),
    refetchInterval: 20000,
    retry: 1,
  })
  const members = useTaskAssignees(true).data ?? []
  const focus = useQuery({
    queryKey: ['hub-focus', me.id],
    queryFn: () => rpc<{ timer: { id: string } | null; revision: number }>('focus_state'),
    refetchInterval: 15000,
  })
  const timer = useAction(({ t, op }: { t: Item; op: string }) => {
    const args = { p_revision: focus.data?.revision, p_seconds: (t.duration_minutes || 15) * 60 }
    return t.in_pool
      ? rpc('hub_start', { ...args, p_id: t.id })
      : rpc('change_focus', { ...args, p_task: t.id, p_action: op })
  })
  function run(t: Item, op: string) {
    if (
      op === 'start' &&
      focus.data?.timer &&
      focus.data.timer.id !== t.id &&
      !confirm('Остановить таймер другого дела и начать это?')
    )
      return
    timer.mutate(
      { t, op },
      {
        onSuccess: () => {
          if (t.in_pool) go('mine')
        },
        onError: (e) => {
          p.say(prettyError(e))
          void focus.refetch()
          void hub.refetch()
        },
      },
    )
  }
  const busy = p.busy || timer.isPending
  const today = me.today
  const all = hub.data?.tasks ?? (p.fallback as Item[])
  const series = hub.data?.series ?? []
  const available = (t: Item) => !t.due_date || t.due_date <= today
  const late = (t: Item) => active(t) && !!((t.due_date && t.due_date < today) || (t.overdue && !t.keep_all_day))
  const priority = (t: Item) =>
    late(t)
      ? 0
      : t.status === 'rejected'
        ? 1
        : t.focus === 'working'
          ? 2
          : t.focus === 'paused'
            ? 3
            : t.due_date === today
              ? 4
              : !t.due_date
                ? 5
                : 6
  const sort = (a: Item, b: Item) =>
    Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) ||
    priority(a) - priority(b) ||
    (a.due_at || a.due_date || 'z').localeCompare(b.due_at || b.due_date || 'z')
  const solo = all.filter((t) => t.personal_work_mode !== 'together')
  const open = solo.filter(active).sort(sort)
  const mine = open.filter((t) => t.mine)
  const family = open.filter((t) => !t.in_pool && !t.mine && !!t.assignee_id)
  const pool = open.filter((t) => t.in_pool)
  const reviews = all.filter((t) => t.status === 'submitted' && (p.review || t.mine))
  const lists: Record<string, Item[]> = {
    home: mine.filter(available),
    mine,
    family,
    pool,
    created: all.filter((t) => t.created_by === me.id),
    review: reviews,
    board: solo.filter((t) => active(t) || t.status === 'submitted'),
    tasks: all,
    history: all
      .filter((t) => !active(t) && t.status !== 'submitted')
      .sort((a, b) => (b.decided_at || b.due_date || '').localeCompare(a.decided_at || a.due_date || '')),
  }
  const counts: Record<string, number> = { series: series.length, team: p.teamCount, help: p.helpCount }
  const count = (id: string) => counts[id] ?? lists[id]?.length
  const tasks = lists[view] ?? []
  const filtered = tasks.filter(
    (t) =>
      (!params.get('item') || t.id === params.get('item')) &&
      (!onlyPins || pinned.includes(t.id)) &&
      (!tag || tags[t.id] === tag) &&
      (!filter.q ||
        [t.title, t.description, t.category, t.author, t.assignee_name]
          .join(' ')
          .toLowerCase()
          .includes(filter.q.toLowerCase().trim())) &&
      (!filter.status || state(t) === filter.status) &&
      (!filter.category || t.category === filter.category) &&
      (!filter.person || t.assignee_id === filter.person) &&
      (!filter.author || t.created_by === filter.author) &&
      (!filter.minutes || (!!t.duration_minutes && t.duration_minutes <= +filter.minutes)) &&
      (!filter.reward || (filter.reward === 'Да') === t.weight > 0) &&
      (!filter.kind ||
        (filter.kind === 'Разовое'
          ? !t.fixed_day
          : filter.kind === 'Ежедневное'
            ? series.some((x) => x.id === t.template_id && x.repeat === 'daily')
            : t.fixed_day)) &&
      (!filter.route ||
        filter.route ===
          (t.personal_work_mode === 'together'
            ? 'Вместе'
            : t.mine
              ? 'Себе'
              : t.assignee_id
                ? 'Другому'
                : 'Без исполнителя')) &&
      (!filter.date ||
        (filter.date === 'late'
          ? late(t)
          : filter.date === 'future'
            ? !available(t)
            : filter.date === 'none'
              ? !t.due_date
              : t.due_date === filter.date)),
  )
  if (filter.sort === 'Минуты') filtered.sort((a, b) => (a.duration_minutes ?? 999) - (b.duration_minutes ?? 999))
  if (filter.sort === 'Монеты') filtered.sort((a, b) => b.weight - a.weight)
  if (filter.sort === 'Сначала новые')
    filtered.sort((a, b) => (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  function nav(id: string, tile = false) {
    const n = count(id)
    return (
      <Link
        key={id}
        title={labels[id]}
        aria-label={labels[id]}
        to={link(id)}
        className={tile ? 'htile' : 'hnav'}
        aria-current={id === view ? 'page' : undefined}
      >
        <i aria-hidden>{icons[Object.keys(labels).indexOf(id)]}</i>
        <span>
          {labels[id]}
          {tile && <small>{hints[id]}</small>}
        </span>
        {n != null && <b>{n}</b>}
      </Link>
    )
  }
  function select(k: keyof typeof blank, label: string, values: (string | undefined)[], people = false) {
    return (
      <select
        key={k}
        className="hc"
        aria-label={label}
        value={filter[k]}
        onChange={(e) => set({ ...filter, [k]: e.target.value })}
      >
        <option value="">{label}</option>
        {[...new Set(values.filter(Boolean))].map((x) => (
          <option key={x} value={x}>
            {people
              ? (members.find((m) => m.id === x)?.name ??
                tasks.find((t) => t.created_by === x)?.author ??
                'Участник')
              : x}
          </option>
        ))}
      </select>
    )
  }
  const tabs = [
    ['', 'Все'],
    [today, 'Сегодня'],
    [shift(today, 1), 'Завтра'],
    ['future', 'Планы'],
    ['late', 'Просрочено'],
    ['none', 'Без срока'],
  ]
  const controls = (
    <div className="space-y-2">
      {params.get('item') && (
        <button className="hc" onClick={() => go(view)}>
          Показать весь список
        </button>
      )}
      <div className="hrow">
        {pinned.length > 0 && (
          <button className="hc" aria-pressed={onlyPins} onClick={() => filterPins(!onlyPins)}>
            ★ Избранные
          </button>
        )}
        {Object.keys(tags).length > 0 && (
          <select className="hc" aria-label="Папка" value={tag} onChange={(e) => filterTag(e.target.value)}>
            <option value="">Все папки</option>
            {[...new Set(tasks.map((t) => tags[t.id]).filter(Boolean))].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
      </div>
      <div className="hrow">
        <input
          className="hc grow min-w-0"
          type="search"
          aria-label="Поиск дел"
          placeholder="Поиск по делам и людям"
          value={filter.q}
          onChange={(e) => set({ ...filter, q: e.target.value })}
        />
        <button className="hc" onClick={() => set(blank)}>
          Сбросить
        </button>
      </div>
      <div className="hrow">
        {tabs.map(([v, x]) => (
          <button
            key={v}
            className="hc"
            aria-pressed={filter.date === v}
            onClick={() => set({ ...filter, date: v })}
          >
            {x}
          </button>
        ))}
      </div>
      <details>
        <summary>Фильтры и сортировка · найдено {filtered.length}</summary>
        <div className="hrow">
          {select('status', 'Статус', tasks.map(state))}
          {select('kind', 'Повтор', ['Разовое', 'Регулярное', 'Ежедневное'])}
          {select(
            'category',
            'Категория',
            tasks.map((t) => t.category),
          )}
          {select(
            'person',
            'Исполнитель',
            tasks.map((t) => t.assignee_id ?? undefined),
            true,
          )}
          {select(
            'author',
            'Автор',
            tasks.map((t) => t.created_by),
            true,
          )}
          {select('route', 'Кому', ['Себе', 'Другому', 'Без исполнителя', 'Вместе'])}
          {select('reward', 'Награда', ['Да', 'Нет'])}
          {select('minutes', 'До минут', ['5', '15', '30', '60'])}
          {select('sort', 'Порядок', ['Минуты', 'Монеты', 'Сначала новые'])}
          <button
            className="hc"
            onClick={() => {
              const s = JSON.stringify({ ...filter, q: '' })
              save(key + 'filters', s)
              setSaved(s)
              p.say('Фильтры сохранены без текста поиска')
            }}
          >
            Сохранить фильтры
          </button>
          {saved && (
            <button
              className="hc"
              onClick={() => {
                try {
                  set({ ...blank, ...JSON.parse(saved) })
                } catch {
                  set(blank)
                }
              }}
            >
              Применить сохранённые
            </button>
          )}
        </div>
      </details>
    </div>
  )
  function card(t: Item) {
    const first = open.find((x) => x.id === after[t.id])
    const star = pinned.includes(t.id)
    const access = t.mine || t.created_by === me.id || me.role === 'admin'
    const own = active(t) && t.mine && available(t) && t.personal_work_mode !== 'together'
    const free = t.in_pool && available(t)
    const paused = t.focus === 'paused',
      running = t.focus === 'working'
    const date =
      t.due_date === today
        ? 'Сегодня'
        : t.due_date === shift(today, 1)
          ? 'Завтра'
          : t.due_date
            ? dayLabel(t.due_date)
            : 'Без срока'
    return (
      <article
        className="hpanel"
        key={t.id}
        draggable={view === 'board' && (own || free)}
        onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
        onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const dx = e.changedTouches[0].clientX - touch.current
          if (dx > 95 && own && !busy && confirm('Завершить «' + t.title + '»?')) p.finish(t)
          else if (Math.abs(dx) > 70) setSwipe(dx < 0 ? t.id : '')
        }}
      >
        <div className="flex items-start gap-3">
          <TaskArtFor task={t} />
          <div className="min-w-0 grow">
            <div className="hrow justify-between">
              <h3>{t.title}</h3>
              <span className="hstatus" data-active={running}>
                {state(t)}
              </span>
            </div>
            <p>
              {t.personal_work_mode === 'together'
                ? 'Вместе'
                : t.mine
                  ? 'Исполнитель · я'
                  : t.assignee_name
                    ? 'Исполнитель · ' + t.assignee_name
                    : 'Без исполнителя'}{' '}
              · Автор · {t.author || 'Система'}
            </p>
            <p>
              <span className={late(t) ? 'text-orange-300' : ''}>
                {late(t) && 'Просрочено · '}
                {date}
                {t.due_at && ' · ' + (t.keep_all_day ? 'ориентир ' : 'до ') + timeOf(t.due_at, me.family.timezone)}
              </span>
              {t.fixed_day &&
                ' · ↻ ' +
                  (series.find((s) => s.id === t.template_id)?.repeat === 'daily' ? 'Ежедневно' : 'По расписанию')}
              {t.duration_minutes ? ' · ' + t.duration_minutes + ' мин' : ''}
              {t.status === 'approved'
                ? ' · +' + t.coins_awarded + ' мон.'
                : t.weight > 0
                  ? ' · оценка ' + t.weight + ' мон.'
                  : ''}
            </p>
            {running && t.until_at && <p>Таймер до {timeOf(t.until_at, me.family.timezone)}</p>}
            {paused && t.paused && <p>Осталось {Math.ceil(t.paused / 60)} мин</p>}
            {t.review_reason && <p className="text-orange-200">Исправить · {t.review_reason}</p>}
            {t.cancellation_reason && <p>{t.cancellation_reason}</p>}
          </div>
        </div>
        <div className="hrow mt-3">
          {free && (
            <button className="hc prime" disabled={busy} onClick={() => p.take(t)}>
              Взять себе
            </button>
          )}
          {(own || free) && (
            <button
              className="hc"
              disabled={busy || !focus.data}
              onClick={() => run(t, running ? 'pause' : paused ? 'resume' : 'start')}
            >
              {free ? 'Взять и начать' : running ? 'Пауза' : paused ? 'Продолжить' : 'Начать'}
            </button>
          )}
          {own && (
            <button
              className="hc prime"
              disabled={busy}
              onClick={() => {
                if (!first || confirm('Сначала запланировано «' + first.title + '». Завершить текущее дело?'))
                  p.finish(t)
              }}
            >
              {t.status === 'rejected'
                ? 'Отправить повторно'
                : t.approval === 'review'
                  ? 'Сделал — на проверку'
                  : 'Выполнил'}
            </button>
          )}
          {t.personal_work_mode === 'together' && (
            <Link className="hc" to={link('team')}>
              К команде
            </Link>
          )}
          <button
            className="hc"
            aria-label={star ? 'Открепить' : 'Закрепить'}
            aria-pressed={star}
            onClick={() => {
              const ids = star ? pinned.filter((x) => x !== t.id) : [t.id, ...pinned]
              save(key + 'pinned', ids.join())
              pin(ids)
              if (!ids.length) filterPins(false)
            }}
          >
            {star ? '★' : '☆'}
          </button>
          <button className="hc" aria-expanded={detail === t.id} onClick={() => show(detail === t.id ? '' : t.id)}>
            {detail === t.id ? 'Свернуть' : 'Детали'}
          </button>
        </div>
        {(swipe === t.id || detail === t.id) && (
          <div className="hrow mt-2">
            <button
              className="hc"
              onClick={() => {
                setDraft(t)
                go('create')
              }}
            >
              Копировать
            </button>
            {active(t) && (
              <Link
                className="hc"
                to="/reminders"
                state={{
                  reminder: { title: t.title, day: t.due_date && t.due_date > today ? t.due_date : today },
                }}
              >
                Напомнить мне
              </Link>
            )}
            {own && p.request(t)}
            {t.mine && t.status === 'pending' && (
              <Link className="hc" to={'/life?tab=offer&task=' + t.id}>
                Предложить обмен
              </Link>
            )}
            {own && t.focus && (
              <button className="hc" disabled={busy} onClick={() => run(t, 'stop')}>
                Сбросить таймер
              </button>
            )}
          </div>
        )}
        {detail === t.id && (
          <div className="space-y-3 pt-3">
            <small>
              {t.category} ·{' '}
              {t.created_at &&
                'Создано ' + new Date(t.created_at).toLocaleDateString('ru', { timeZone: me.family.timezone })}
            </small>
            <p className="whitespace-pre-wrap">{t.description}</p>
            <details>
              <summary>Моя папка и порядок выполнения</summary>
              <p>Личные подсказки для этого устройства.</p>
              <label>
                Папка{' '}
                <input
                  className="hc"
                  placeholder="Например, дача"
                  maxLength={32}
                  value={tags[t.id] || ''}
                  onChange={(e) => {
                    const next = { ...tags, [t.id]: e.target.value }
                    setTags(next)
                    save(key + 'tags', JSON.stringify(next))
                  }}
                />
              </label>
              {own && (
                <label>
                  Сначала{' '}
                  <select
                    className="hc"
                    value={first?.id || ''}
                    onChange={(e) => {
                      const next = { ...after, [t.id]: e.target.value }
                      depend(next)
                      save(key + 'after', JSON.stringify(next))
                    }}
                  >
                    <option value="">Без условия</option>
                    {mine
                      .filter((x) => x.id !== t.id)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.title}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </details>
            {active(t) && <QuickReminder task={t} zone={me.family.timezone} />}
            <TaskRouting task={t} profile={me} together={t.personal_work_mode === 'together'} />
            <TaskReturnActions task={t} profile={me} onReturned={p.say} />
            {access && (
              <HubDetail
                id={t.id}
                me={me}
                edit={t.created_by === me.id || me.role === 'admin'}
                open={active(t)}
                mine={t.mine && (active(t) || t.status === 'submitted')}
                effect={t.home_effect}
              />
            )}
          </div>
        )}
      </article>
    )
  }
  const list = (items: Item[]) => (
    <div className="space-y-3">
      {items.slice(0, limit).map(card)}
      {!items.length && (
        <div className="hpanel">
          <h3>
            {view === 'home' || (view === 'mine' && !tasks.length)
              ? 'На сейчас всё сделано'
              : 'Здесь пока нет дел'}
          </h3>
          {view === 'home' || view === 'mine' ? (
            <Link className="text-accent" to={link('pool')}>
              Посмотреть свободные дела →
            </Link>
          ) : (
            <p>Проверь фильтры или добавь новое дело.</p>
          )}
        </div>
      )}
      {items.length > limit && (
        <button className="hc" onClick={() => setLimit(limit + 24)}>
          Показать ещё · {items.length - limit}
        </button>
      )}
    </div>
  )
  const loads = members
    .map((m) => {
      const items = open.filter((t) => t.assignee_id === m.id && available(t))
      const total = hub.data?.load?.find((x) => x.id === m.id)
      if (total) return { ...m, ...total }
      return {
        ...m,
        n: items.length,
        mins: items.reduce((sum, t) => sum + (t.duration_minutes || 0), 0),
        working: items.filter((t) => t.focus === 'working').length,
        unknown: items.some((t) => !t.duration_minutes),
      }
    })
    .sort((a, b) => a.mins - b.mins)
  function byFamily() {
    if (!filtered.length || !group) return list(filtered)
    const sections = new Map<string, Item[]>()
    for (const t of filtered) {
      const name =
        group === 'Исполнитель' ? t.assignee_name || 'Участник' : group === 'Статус' ? state(t) : t.category
      if (!sections.has(name)) sections.set(name, [])
      sections.get(name)!.push(t)
    }
    return [...sections].map(([name, items]) => (
      <section className="space-y-2" key={name}>
        <h2>
          {name} · {items.length}
        </h2>
        {list(items)}
      </section>
    ))
  }
  function board() {
    const columns = ['Свободно', 'Назначено', 'В работе', 'На паузе', 'На проверке']
    const col = (t: Item) => (columns.includes(state(t)) ? state(t) : 'Назначено')
    return (
      <>
        <p>
          Перетащи свободное дело в «Назначено», чтобы взять его. Своё можно запустить или поставить на паузу. На
          телефоне нажми кнопку в карточке.
        </p>
        <div className="hboard">
          {columns.map((x) => (
            <section
              key={x}
              className="space-y-3"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                const t = filtered.find((t) => t.id === e.dataTransfer.getData('text/plain'))
                if (!t || busy || !available(t) || !active(t)) return
                if (t.in_pool && x === 'Назначено') p.take(t)
                else if ((t.mine || t.in_pool) && x === 'В работе' && t.focus !== 'working' && focus.data)
                  run(t, t.focus === 'paused' ? 'resume' : 'start')
                else if (t.mine && x === 'На паузе' && t.focus === 'working') run(t, 'pause')
                else if (
                  t.mine &&
                  x === 'На проверке' &&
                  t.approval === 'review' &&
                  confirm('Отправить «' + t.title + '» на проверку?')
                )
                  p.finish(t)
                else p.say('Используй доступное действие в карточке')
              }}
            >
              <h3>
                {x} · {filtered.filter((t) => col(t) === x).length}
              </h3>
              {filtered.filter((t) => col(t) === x).map(card)}
            </section>
          ))}
        </div>
      </>
    )
  }
  function settings() {
    function change(ids: string[]) {
      setBlocks(ids)
      save(key + 'blocks', ids.join())
    }
    return (
      <div className="hpanel space-y-3">
        <h2>Настроить главную</h2>
        <label>
          При входе{' '}
          <select
            className="hc"
            value={start}
            onChange={(e) => {
              save(key + 'start', e.target.value)
              setStart(e.target.value)
            }}
          >
            {['home', 'mine', 'family', 'board', 'game', 'last'].map((x) => (
              <option key={x} value={x}>
                {labels[x] ?? 'Последний раздел'}
              </option>
            ))}
          </select>
        </label>
        <p>Порядок быстрых ссылок на этом устройстве. Права остаются прежними.</p>
        <div className="hrow">
          {Object.entries(modes).map(([m, ids]) => (
            <button key={m} className="hc" aria-pressed={blocks.join() === ids.join()} onClick={() => change(ids)}>
              {m}
            </button>
          ))}
        </div>
        {[...new Set([...blocks, ...base, 'team', 'help', 'history', 'board', 'world', 'game'])].map((id, i) => (
          <div className="hrow" key={id}>
            <label className="grow py-2">
              <input
                type="checkbox"
                checked={blocks.includes(id)}
                onChange={() => change(blocks.includes(id) ? blocks.filter((x) => x !== id) : [...blocks, id])}
              />{' '}
              {labels[id]}
            </label>
            {i > 0 && i < blocks.length && (
              <button
                className="hc"
                onClick={() => {
                  const next = [...blocks]
                  next.splice(i, 1)
                  next.splice(i - 1, 0, id)
                  change(next)
                }}
              >
                ↑ Выше
              </button>
            )}
          </div>
        ))}
      </div>
    )
  }
  function links(map: Record<string, string>) {
    return (
      <div className="htiles">
        {Object.entries(map).map(([to, x]) => (
          <Link className="htile" key={to} to={to}>
            {x} →
          </Link>
        ))}
      </div>
    )
  }
  const dates = Array.from({ length: 7 }, (_, i) => shift(today, i - 6))
  const admin = me.role === 'admin'
  const main = view === 'home'
  return (
    <div className={'hub ' + (slim ? 'narrow' : '')}>
      <aside>
        <button
          className="hnav"
          aria-label="Свернуть или раскрыть меню"
          onClick={() => {
            save(key + 'slim', slim ? '0' : '1')
            setSlim(!slim)
          }}
        >
          <i>☰</i>
          <span>Семейный центр</span>
        </button>
        {Object.keys(labels)
          .filter((x) => x !== 'game')
          .map((x) => nav(x))}
      </aside>
      <section className="min-w-0 space-y-4">
        <div className="hrow justify-between">
          <div>
            <small>
              {dayLabel(today)} · {me.family.name}
            </small>
            <h1>{main ? 'Мои дела на сегодня' : labels[view]}</h1>
          </div>
          {view !== 'create' && (
            <Link className="hc prime" to={link('create')}>
              ＋ Дело
            </Link>
          )}
        </div>
        {p.flash && (
          <div className="hnotice" role="status">
            {p.flash}
          </div>
        )}
        {p.changed}
        {hub.isError && (
          <p role="alert">
            Полный список недоступен. Показаны данные экрана «Сегодня».{' '}
            <button className="underline" onClick={() => void hub.refetch()}>
              Повторить
            </button>
          </p>
        )}
        {main && (
          <>
            <div className="hrow">
              <Link to={link('mine')} className="hstat">
                На сейчас · {lists.home.length}
              </Link>
              {mine.some(late) && (
                <button
                  className="hstat text-orange-200"
                  onClick={() => set({ ...blank, date: filter.date ? '' : 'late' })}
                >
                  Просрочено · {mine.filter(late).length} {filter.date ? '×' : ''}
                </button>
              )}
              {reviews.length > 0 && (
                <Link className="hstat" to={link('review')}>
                  {p.review ? 'Проверить' : 'Жду проверки'} · {reviews.length}
                </Link>
              )}
              {p.helpCount > 0 && (
                <Link className="hstat" to={link('help')}>
                  Просят помощи · {p.helpCount}
                </Link>
              )}
            </div>
            <div className="htiles">{blocks.map((x) => nav(x, true))}</div>
            <div className="hrow">
              <Link className="hc" to="/life">
                Жизнь семьи →
              </Link>
              <Link className="hc" to="/life?tab=mission">
                Уборка вместе
              </Link>
              <Link className="hc" to="/life?tab=list">
                Покупки
              </Link>
            </div>
          </>
        )}
        {view === 'tasks' && (
          <div className="htiles">{[...base, 'team', 'help', 'board', 'history'].map((x) => nav(x, true))}</div>
        )}
        {view === 'family' && (
          <>
            <p>
              Здесь дела других участников. В нагрузке за сегодня учтены и скрытые дела без названий, а также
              доступные просроченные и без срока. Знак + означает, что есть дела без оценки времени.
            </p>
            <div className="htiles">
              {loads.map((m) => (
                <button
                  className="htile"
                  key={m.id}
                  onClick={() =>
                    m.id === me.id ? go('mine') : set({ ...filter, person: filter.person === m.id ? '' : m.id })
                  }
                  aria-pressed={filter.person === m.id}
                >
                  <span>
                    {m.name} · {m.n}
                    <small>
                      {m.mins}
                      {m.unknown ? '+' : ''} мин · в работе {m.working}
                    </small>
                  </span>
                </button>
              ))}
            </div>
            {loads.length > 1 && loads.at(-1)!.mins > loads[0].mins + 15 && (
              <p>Меньше всего запланированных минут у {loads[0].name}. Договоритесь о переносе через «Детали».</p>
            )}
            <div className="hrow">
              <label>
                Группировать{' '}
                <select className="hc" value={group} onChange={(e) => groupBy(e.target.value)}>
                  <option value="">Без групп</option>
                  <option>Исполнитель</option>
                  <option>Статус</option>
                  <option>Категория</option>
                </select>
              </label>
              <button
                className="hc"
                aria-pressed={filter.status === 'В работе'}
                onClick={() => set({ ...filter, status: filter.status === 'В работе' ? '' : 'В работе' })}
              >
                Только в работе
              </button>
            </div>
          </>
        )}
        {view === 'review' &&
          (p.review ? (
            <CampReview
              profile={me}
              details={(id) => (
                <>
                  <button className="hc" onClick={() => show(detail === id ? '' : id)}>
                    Шаги, фото и обсуждение
                  </button>
                  {detail === id && <HubDetail id={id} me={me} edit={false} open={false} mine={false} />}
                </>
              )}
            />
          ) : (
            <p>Здесь твои дела, которые ждут решения.</p>
          ))}
        {view === 'created' && (
          <p>
            Все доступные дела, которые создал ты, включая переданные другим и завершённые за последние 90 дней.
          </p>
        )}
        {view === 'mine' && (
          <div className="hrow">
            <Link className="hc" to={link('review')}>
              На проверке · {reviews.length}
            </Link>
            <button
              className="hc"
              aria-pressed={filter.kind === 'Ежедневное'}
              onClick={() => set({ ...filter, kind: filter.kind === 'Ежедневное' ? '' : 'Ежедневное' })}
            >
              Ежедневные
            </button>
            <Link className="hc" to="/calendar">
              Неделя →
            </Link>
          </div>
        )}
        {lists[view] && !main && !(view === 'review' && p.review) && controls}
        {hub.isLoading && !tasks.length ? (
          <p>Загружаем дела…</p>
        ) : view === 'board' ? (
          board()
        ) : view === 'family' ? (
          byFamily()
        ) : (
          lists[view] && !(view === 'review' && p.review) && list(filtered)
        )}
        {(main || view === 'mine' || view === 'pool') && (
          <>
            <details className="hpanel">
              <summary>Подобрать дело на 5, 15 или 30 минут</summary>
              {p.choices}
            </details>
            <div className="hrow">
              <FocusTask tasks={open.filter((t) => (t.mine || t.in_pool) && available(t))} />
              <Link className="hc" to="/calendar">
                Календарь семьи
              </Link>
              <Link className="hc" to="/den?view=house">
                3D-дом
              </Link>
            </div>
          </>
        )}
        {main && <WhatsNewBanner memberId={me.id} />}
        {view === 'team' && p.team}
        {view === 'help' && (p.help || <p>Помощь пока недоступна.</p>)}
        {view === 'series' && (
          <>
            <div className="hrow">
              {admin && (
                <button className="hc prime" onClick={() => setEditing(null)}>
                  ＋ Серия
                </button>
              )}
              <Link className="hc" to="/calendar">
                План на неделю →
              </Link>
            </div>
            {editing !== undefined ? (
              <HubSeries me={me} series={editing ?? undefined} close={() => setEditing(undefined)} />
            ) : (
              <>
                <p>
                  Последние семь дней по времени семьи. ✓ выполнено, ◷ на проверке, • открыто, × закрыто без
                  выполнения, — нет видимого дела.
                </p>
                {series.length === 0 && <p>Пока нет доступных расписаний.</p>}
                {series.map((s) => (
                  <div key={s.id} className="hpanel space-y-2">
                    <h3>{s.title}</h3>
                    <p>
                      {describe(s)} · {s.time?.slice(0, 5) || 'Весь день'} ·{' '}
                      {s.cycle?.people.length
                        ? s.cycle.people.map((id) => members.find((m) => m.id === id)?.name).join(' → ')
                        : members.find((m) => m.id === s.owner)?.name || 'Бэклог'}
                    </p>
                    <div className="grid grid-cols-7 gap-1">
                      {dates.map((d) => {
                        const t = all.find((x) => x.template_id === s.id && x.due_date === d)
                        return (
                          <button
                            className="hday"
                            key={d}
                            disabled={!t}
                            onClick={() => show(detail === t?.id ? '' : t!.id)}
                          >
                            <small>{d.slice(-2)}</small>
                            {!t
                              ? '—'
                              : t.status === 'approved'
                                ? '✓'
                                : t.status === 'submitted'
                                  ? '◷'
                                  : active(t)
                                    ? '•'
                                    : '×'}
                          </button>
                        )
                      })}
                    </div>
                    {admin && !s.locked && (
                      <button
                        className="hc"
                        onClick={() => {
                          setEditing(s)
                          window.scrollTo(0, 0)
                        }}
                      >
                        Изменить серию
                      </button>
                    )}
                    {all.filter((t) => t.id === detail && t.template_id === s.id).map(card)}
                  </div>
                ))}
              </>
            )}
          </>
        )}
        {view === 'create' && (
          <>
            <div className="hrow">
              {Object.entries(presets).map(([v, x]) => (
                <button
                  key={v}
                  className="hc"
                  aria-pressed={preset === v && editing === undefined}
                  onClick={() => {
                    setEditing(undefined)
                    setPreset(v as keyof typeof presets)
                  }}
                >
                  {x}
                </button>
              ))}
              {admin && (
                <button className="hc" aria-pressed={editing === null} onClick={() => setEditing(null)}>
                  Регулярное
                </button>
              )}
            </div>
            {editing === null ? (
              <HubSeries me={me} close={() => go('series')} />
            ) : (
              <PersonalTaskForm
                key={preset}
                profile={me}
                preset={preset}
                draft={draft}
                onClose={() => go('home')}
                onSaved={(_, a) => {
                  p.say('Дело добавлено')
                  go(a === 'queue' ? 'pool' : a === 'together' ? 'team' : a === 'self' ? 'mine' : 'created')
                }}
              />
            )}
          </>
        )}
        {view === 'world' && (
          <>
            <Link className="hc" to="/life?tab=story">
              Карта посёлка и профессии →
            </Link>
            <Link className="hworld" to="/den?view=house">
              <img src="./art/living-family.png" alt="" />
              <span>Большой 3D-дом →</span>
            </Link>
            {links({
              '/den': 'Домик Искры · 2D',
              '/pals': 'Питомцы',
              '/expedition': 'Лагерь',
              '/today?view=game': 'Игровая главная',
              '/winter': 'Ёлка',
              '/holidays': 'Праздники',
              '/album': 'Альбом',
              '/rewards': 'Призы',
              '/progress': 'Мой прогресс',
            })}
          </>
        )}
        {view === 'more' && (
          <>
            <Link className="hc" to="/life">
              Жизнь семьи →
            </Link>
            {links({
              '/family': 'Участники семьи',
              '/board': 'Семейная доска',
              '/calendar': 'Календарь',
              '/goals': 'Копилка',
              '/pulse': 'Итоги',
              '/mail': 'Почта',
              '/feed': 'Лента',
              '/reminders': 'Напоминания',
              '/progress': 'Мой прогресс',
              '/rewards': 'Призы',
              '/settings': 'Настройки',
              '/how-to-play': 'Справка',
              '/whats-new': 'Что нового',
              ...(admin ? { '/admin': 'Управление семьёй' } : {}),
            })}
            {settings()}
          </>
        )}
      </section>
    </div>
  )
}
