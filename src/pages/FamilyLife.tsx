import { useEffect, useRef, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { rpc, prettyError, createPersonalTask } from '../lib/api'
import { useAction } from '../lib/queries'
import type { Task, Profile } from '../lib/types'
import { rooms } from '../lib/homeWorld'
import { Inbox } from '../components/LifeBell'
import { DayGuide } from './DayGuide'
import { ProductPhoto, usePhotos } from '../components/ProductPhoto'
import { jobs, Village, VillageSummary } from './Village'
import { dayLabel, timeOf } from '../lib/format'
import './hub.css'
import './life.css'

type Member = {
  id: string
  name: string
  role: string
  done: number
  minutes: number
  timed: number
  unknown: number
  helped: number
}
type Entry = {
  id: string
  kind: string
  author: string
  title: string
  note: string
  day?: string
  target?: string
  revision: number
  state: string
  deadline?: string
  stamp: string
  details: {
    value?: string
    extra?: string
    members?: string[]
    votes?: string[]
    minutes?: number
    level?: number
    steps?: { text: string; who?: string; done?: boolean }[]
    otherTitle?: string
  }
}
type Job = Task & { focus?: string; created_by?: string; home_effect?: string }
type Data = { now: string; day: string; members: Member[]; items: Entry[] }
type Payload = Record<string, unknown>
const tabs: Record<string, string> = {
  plan: 'Мой день',
  balance: 'Баланс',
  mission: 'Уборка вместе',
  project: 'Проекты',
  offer: 'Обмен делами',
  promise: 'Договорённости',
  event: 'Календарь',
  limit: 'Режим дня',
  room: 'Комнаты',
  list: 'Покупки',
  stock: 'Запасы',
  menu: 'Меню',
  recipe: 'Книга рецептов',
  skill: 'Навыки',
  thanks: 'Спасибо',
  council: 'Семейный совет',
  wish: 'Желания',
  capsule: 'Капсула времени',
  story: 'Наш посёлок',
  inbox: 'Уведомления',
}
const groups = [
  ['Планы и время', 'plan', 'balance', 'event', 'limit', 'inbox'],
  ['Дела вместе', 'mission', 'project', 'offer', 'promise', 'room'],
  ['На кухне', 'list', 'stock', 'menu', 'recipe'],
  ['Традиции', 'skill', 'thanks', 'council', 'wish', 'capsule', 'story'],
]
const scenarios: Record<string, string> = {
  'Гости через час': 'Собрать вещи\nПротереть стол\nПропылесосить\nВынести мусор',
  'Чистый замок': 'Разложить вещи\nПротереть пыль\nПропылесосить\nПомыть пол\nВынести мусор',
  'Семейный ужин': 'Выбрать блюдо\nПроверить продукты\nПриготовить вместе\nНакрыть на стол\nУбрать посуду',
  'День стирки': 'Рассортировать бельё\nПостирать\nРазвесить\nСложить вещи',
  'В отпуск': 'Проверить документы\nСоставить список\nСобрать чемоданы\nПроверить дом',
  'Скоро праздник': 'Придумать программу\nУкрасить дом\nПодготовить подарки\nНакрыть на стол',
  'В школу': 'Собрать портфель\nПроверить расписание\nПодготовить одежду',
  'Большая закупка': 'Проверить запасы\nСоставить список\nСходить за продуктами\nРазобрать пакеты',
  'Весенняя уборка': 'Перебрать шкафы\nУбрать зимние вещи\nПротереть окна\nНавести порядок во дворе',
  'Поездка на дачу': 'Проверить прогноз\nСобрать вещи\nВзять продукты\nПроверить автомобиль',
}
const status: Record<string, string> = {
  open: 'Открыто',
  running: 'Идёт',
  accepted: 'Принято',
  declined: 'Отклонено',
  done: 'Готово',
  closed: 'В архиве',
  low: 'Заканчивается',
  out: 'Закончилось',
  bought: 'Куплено',
  missing: 'Нет в продаже',
  clean: 'Чисто',
  dirty: 'Нужна уборка',
}
const modes = [
  'Обычный день',
  'Учёба',
  'Выходной',
  'Каникулы',
  'Болезнь',
  'Отпуск',
  'Экзамены',
  'День рождения',
  'Гости',
]
const stages = ['Знакомство', 'Вместе со взрослым', 'С подсказками', 'Самостоятельно', 'Могу научить']
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10)
const url = (tab: string) => '/life?tab=' + tab
function Countdown({ deadline, offset }: { deadline: string; offset: number }) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const sec = Math.ceil((Date.parse(deadline) - now - offset) / 1000)
  return (
    <strong className="lifeclock">
      {sec > 0 ? Math.floor(sec / 60) + ' мин ' + (sec % 60) + ' с' : 'Время вышло · заверши оставшиеся шаги'}
    </strong>
  )
}
function roomOf(t: Job) {
  const s = [t.home_effect, t.task_image, t.category, t.title].join(' ').toLowerCase()
  return (
    (
      [
        [2, /dishes|cooking|кухн|посуд/],
        [3, /bed|кроват|постел/],
        [4, /toys|игруш/],
        [6, /garden|полив|полить/],
        [9, /laundry|стир|бель/],
        [10, /ванн/],
        [8, /обув|прихож/],
        [11, /book|урок|учёб/],
        [12, /кладов/],
        [5, /yard|двор|участок/],
      ] as [number, RegExp][]
    ).find(([, re]) => re.test(s))?.[0] ?? 1
  )
}
function sayToInput(write: (s: string) => void, fail: (s: string) => void) {
  type Voice = {
    lang: string
    start: () => void
    onerror: () => void
    onresult: (e: { results: { transcript: string }[][] }) => void
  }
  const w = window as unknown as { SpeechRecognition?: new () => Voice; webkitSpeechRecognition?: new () => Voice }
  const Speech = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!Speech) {
    fail('Этот браузер не поддерживает диктовку. Можно использовать микрофон клавиатуры.')
    return
  }
  if (!confirm('Запустить диктовку? Браузер может отправить звук своей службе распознавания.')) return
  const rec = new Speech()
  rec.lang = 'ru-RU'
  rec.onerror = () => fail('Не удалось распознать речь')
  rec.onresult = (e) => write(e.results[0][0].transcript)
  rec.start()
}
export default function FamilyLife() {
  const me = useOutletContext<Profile>()
  const [params] = useSearchParams()
  const tab = params.get('tab') || 'plan'
  return (
    <div className="life space-y-4">
      <div className="hrow justify-between">
        <Link to="/today?view=home" className="text-accent py-2">
          ← Главная
        </Link>
        <Link to={url('inbox')} className="text-accent py-2">
          Уведомления
        </Link>
      </div>
      <header className="lifehero">
        <div>
          <small>ЖИЗНЬ СЕМЬИ</small>
          <h1>{tabs[tab] || 'Мой день'}</h1>
        </div>
        <img src="./art/family-days.svg" alt="" />
      </header>
      <details key={'menu' + tab} className="hpanel">
        <summary>Все разделы семьи</summary>
        {groups.map(([group, ...keys]) => (
          <div key={group} className="my-3">
            <h3>{group}</h3>
            <div className="hrow">
              {keys.map((k) => (
                <Link className={'hc ' + (k === tab ? 'prime' : '')} key={k} to={url(k)}>
                  {tabs[k]}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </details>
      {tab === 'inbox' ? (
        <Inbox id={me.id} zone={me.family.timezone} />
      ) : (
        <Workspace key={me.id + params.toString()} me={me} tab={tab} params={params} />
      )}
    </div>
  )
}
function Workspace({ me, tab, params }: { me: Profile; tab: string; params: URLSearchParams }) {
  const [span, setSpan] = useState(7)
  const photos = usePhotos(me.id, false, tab === 'list')
  const query = useQuery({
    queryKey: ['life', me.id, span],
    queryFn: () => rpc<Data>('life_state', { p_span: span }),
    refetchInterval: tab === 'mission' ? 4000 : 20000,
  })
  const tasks = useQuery({
    queryKey: ['task-hub', me.id, me.today],
    queryFn: () => rpc<{ tasks: Job[] }>('task_hub'),
    refetchInterval: 30000,
  })
  const [notice, info] = useState('')
  const [title, name] = useState(params.get('title') || '')
  const [note, write] = useState(tab === 'mission' && params.has('title') ? scenarios['Семейный ужин'] : '')
  const [value, setValue] = useState(params.get('value') || '')
  const [extra, setExtra] = useState('')
  const [target, to] = useState(['limit', 'skill'].includes(tab) ? me.id : '')
  const [task, select] = useState(params.get('task') || '')
  const [other, swap] = useState('')
  const [minutes, duration] = useState(tab === 'limit' ? 30 : 15)
  const [day, date] = useState(tab === 'capsule' ? shift(me.today, 30) : me.today)
  const [editing, edit] = useState<Entry>()
  const [archive, toggle] = useState(false)
  const [find, search] = useState('')
  const [zone, room] = useState(rooms[Number(params.get('zone'))] ? Number(params.get('zone')) : 0)
  const [big, expand] = useState(false)
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])
  const [week, move] = useState(me.today)
  const [selected, choose] = useState<Record<string, string>>({})
  const [bulk, batch] = useState('')
  const [saved, store] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('life:recipes:' + me.id) || '{}')
    } catch {
      return {}
    }
  })
  const draftKey = 'life:draft:' + me.id + ':' + tab
  const [offline, remember] = useState(() => {
    try {
      return localStorage.getItem(draftKey) || ''
    } catch {
      return ''
    }
  })
  const form = useRef<HTMLFormElement>(null)
  const attempt = useRef({ key: '', id: '' })
  const action = useAction(async (fn: () => Promise<unknown>) => fn())
  const busy = action.isPending
  const data = query.data
  const items = data?.items ?? [],
    members = data?.members ?? []
  const all = tasks.data?.tasks ?? []
  const active = all.filter(
    (t) => ['pending', 'rejected'].includes(t.status) && t.personal_work_mode !== 'together',
  )
  const current = active.filter((t) => !t.due_date || t.due_date <= me.today)
  const mine = current
    .filter((t) => t.mine)
    .sort(
      (a, b) =>
        Number(b.focus === 'working') - Number(a.focus === 'working') ||
        Number(b.overdue) - Number(a.overdue) ||
        (a.due_at || 'z').localeCompare(b.due_at || 'z'),
    )
  const person = (id?: string) => members.find((m) => m.id === id)?.name || 'Все'
  const admin = me.role === 'admin'
  const open = items.filter((x) => x.state !== 'closed')
  const entries = open.filter((x) => x.kind === tab)
  const rule = (id: string) => open.find((x) => x.kind === 'limit' && x.target === id && x.day === me.today)
  const pending = (id: string) =>
    current.filter((t) => t.assignee_id === id).reduce((s, t) => s + (t.duration_minutes || 0), 0)
  const mode = rule(me.id)
  const multi = ['mission', 'project'].includes(tab)
  const calendar = ['event', 'menu', 'limit', 'capsule', 'promise'].includes(tab)
  const people = ['offer', 'promise', 'limit', 'skill', 'thanks', 'list', 'event'].includes(tab)
  const post = (id: string, op: string, rev: number, p_data: Payload) =>
    rpc('life_change', { p_id: id, p_op: op, p_rev: rev, p_data })
  async function run(fn: () => Promise<unknown>, message = 'Сохранено') {
    info('')
    try {
      await action.mutateAsync(fn)
      info(message)
      return true
    } catch (e) {
      info(prettyError(e))
      void query.refetch()
      void tasks.refetch()
      return false
    }
  }
  function change(x: Entry, op: string, p: Payload = {}) {
    return run(() => post(x.id, op, x.revision, p))
  }
  function add(payload: Payload) {
    const key = JSON.stringify(payload)
    if (key !== attempt.current.key) attempt.current = { key, id: crypto.randomUUID() }
    return post(attempt.current.id, 'create', 0, payload)
  }
  async function submit() {
    const payload = {
      kind: tab,
      title: tab === 'offer' ? 'Передача' : title,
      note,
      day: calendar ? day : null,
      target: people && target ? target : null,
      minutes,
      task: task || null,
      other: other || null,
      value,
      extra,
    }
    if (!navigator.onLine) {
      try {
        localStorage.setItem(draftKey, JSON.stringify(payload))
        remember(JSON.stringify(payload))
        info('Черновик сохранён на устройстве. После подключения проверь и отправь.')
      } catch {
        info('Не удалось сохранить черновик')
      }
      return
    }
    if (await run(() => (editing ? post(editing.id, 'edit', editing.revision, { title, note }) : add(payload)))) {
      edit(undefined)
      name('')
      write('')
      setValue('')
      setExtra('')
      attempt.current.key = ''
      try {
        localStorage.removeItem(draftKey)
        remember('')
      } catch {
        /* Нет локального хранилища */
      }
    }
  }
  const btn = (label: string, click: () => unknown, prime = false) => (
    <button type="button" className={'hc ' + (prime ? 'prime' : '')} disabled={busy} onClick={click}>
      {label}
    </button>
  )
  const memberSelect = (v: string, set: (v: string) => void, required = false, exclude = false) => (
    <select
      className="hc"
      required={required}
      aria-label="Участник"
      value={v}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{required ? 'Выбери участника' : 'Без назначения'}</option>
      {members
        .filter((m) => !exclude || m.id !== me.id)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name}
          </option>
        ))}
    </select>
  )
  const shortcuts = (map: Record<string, string>) => (
    <div className="hrow">
      {Object.entries(map).map(([k, x]) => (
        <Link key={k} className="hc" to={url(k)}>
          {x}
        </Link>
      ))}
    </div>
  )
  function mission(x: Entry) {
    const steps = x.details.steps || [],
      joined = x.details.members?.includes(me.id),
      count = steps.filter((s) => s.done).length
    return (
      <div className="space-y-3">
        <p>
          {x.details.members?.map(person).join(' · ')} · {count} из {steps.length}
        </p>
        <progress max={steps.length} value={count} className="w-full accent-teal-300" />
        {x.deadline && x.state === 'running' && (
          <Countdown deadline={x.deadline} offset={Date.parse(data!.now) - query.dataUpdatedAt} />
        )}
        {x.state === 'done' && (
          <p>
            🏆 Все этапы готовы!{' '}
            <Link className="text-accent" to="/den?view=house">
              В гости к питомцам →
            </Link>
          </p>
        )}
        {steps.map((s, i) => (
          <div className="hrow border-t border-white/10 pt-2" key={i}>
            <span className="grow">
              {s.done ? '✓ ' : ''}
              {s.text}
              <small>{s.who ? person(s.who) : 'Свободно'}</small>
            </span>
            {joined && ['open', 'running'].includes(x.state) && (
              <>
                {!s.who && btn('Взять', () => change(x, 'take', { index: i }))}
                {(!s.who || s.who === me.id || x.author === me.id || admin) &&
                  btn(
                    s.done ? 'Отменить отметку' : 'Готово',
                    () => change(x, s.done ? 'undo' : 'step', { index: i }),
                    !s.done,
                  )}
              </>
            )}
          </div>
        ))}
        <div className="hrow">
          {!joined && ['open', 'running'].includes(x.state) && btn('Я участвую', () => change(x, 'join'), true)}
          {tab === 'mission' &&
            x.state === 'open' &&
            (admin || x.author === me.id) &&
            btn('Начать · ' + x.details.minutes + ' мин', () => change(x, 'start'), true)}
          {btn('На весь экран', () => expand(true))}
          {btn('Запомнить сценарий', () => {
            try {
              const next = { ...saved, [x.title]: x.note }
              localStorage.setItem('life:recipes:' + me.id, JSON.stringify(next))
              store(next)
              info('Сохранено на этом устройстве')
            } catch {
              info('Не удалось сохранить')
            }
          })}
        </div>
      </div>
    )
  }
  function editor() {
    const own = active.filter((t) => t.mine && t.status === 'pending')
    const options = active.filter((t) => target && t.assignee_id === target && t.status === 'pending')
    const product = tab === 'list' || tab === 'stock'
    return (
      <form
        className="hpanel space-y-3"
        ref={form}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <h2>
          {editing
            ? 'Изменить запись'
            : multi
              ? 'Выбери сценарий или создай свой'
              : tab === 'offer'
                ? 'Предложить передачу или обмен'
                : 'Добавить'}
        </h2>
        {multi && (
          <>
            <p>Все участники семьи увидят этапы. Они не начисляют монеты за обычные задания повторно.</p>
            <div className="hrow">
              {Object.entries({ ...scenarios, ...saved }).map(([k, v]) => (
                <button
                  type="button"
                  className="hc"
                  key={k}
                  onClick={() => {
                    name(k)
                    write(v)
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
          </>
        )}
        {tab === 'offer' ? (
          <>
            <p>
              Получатель увидит название. После согласия он получит доступ к истории и фото. При обмене он передаёт
              тебе своё дело. Сначала остановите активные таймеры.
            </p>
            <select
              className="hc"
              required
              value={task}
              aria-label="Моё дело"
              onChange={(e) => select(e.target.value)}
            >
              <option value="">Моё дело</option>
              {own.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </>
        ) : (
          <div className="hrow">
            {tab === 'limit' ? (
              <select
                className="hc"
                required
                aria-label="Режим"
                value={title}
                onChange={(e) => {
                  name(e.target.value)
                  if (['Болезнь', 'Отпуск'].includes(e.target.value)) duration(0)
                }}
              >
                <option value="">Режим дня</option>
                {modes.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            ) : (
              <>
                <input
                  aria-label="Название"
                  className="hc grow"
                  maxLength={120}
                  required
                  value={title}
                  placeholder={
                    product
                      ? 'Название товара'
                      : tab === 'thanks'
                        ? 'За что поблагодарить?'
                        : tab === 'story'
                          ? 'Имя питомца'
                          : tab === 'room'
                            ? 'Название комнаты'
                            : 'Название'
                  }
                  onChange={(e) => name(e.target.value)}
                />
                {btn('Диктовать', () => sayToInput(name, info))}
              </>
            )}
          </div>
        )}
        {!editing && (
          <div className="hrow">
            {people &&
              memberSelect(
                target,
                (v) => {
                  to(v)
                  swap('')
                },
                !['event', 'list'].includes(tab),
                ['offer', 'promise', 'thanks'].includes(tab),
              )}
            {tab === 'offer' && (
              <select className="hc" aria-label="В обмен" value={other} onChange={(e) => swap(e.target.value)}>
                <option value="">Передать без обмена</option>
                {options.map((t) => (
                  <option key={t.id} value={t.id}>
                    В обмен на «{t.title}»
                  </option>
                ))}
              </select>
            )}
            {calendar && (
              <input
                className="hc"
                aria-label="Дата"
                required
                type="date"
                min={tab === 'capsule' ? shift(me.today, 1) : undefined}
                value={day}
                onChange={(e) => date(e.target.value)}
              />
            )}
            {tab === 'mission' && (
              <select
                className="hc"
                aria-label="Таймер"
                value={minutes}
                onChange={(e) => duration(+e.target.value)}
              >
                {[5, 10, 15, 30, 60].map((n) => (
                  <option key={n} value={n}>
                    {n} мин
                  </option>
                ))}
              </select>
            )}
            {tab === 'limit' && (
              <label>
                Минут на дела{' '}
                <input
                  type="number"
                  min={0}
                  max={1440}
                  required
                  className="hc w-24"
                  value={minutes}
                  onChange={(e) => duration(+e.target.value)}
                />
              </label>
            )}
            {tab === 'event' && (
              <>
                <label>
                  С{' '}
                  <input
                    type="time"
                    required
                    className="hc"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
                <label>
                  До{' '}
                  <input
                    type="time"
                    required
                    min={value}
                    className="hc"
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                  />
                </label>
              </>
            )}
            {product && (
              <>
                <input
                  aria-label="Количество"
                  className="hc"
                  placeholder="Количество и цена"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                />
                <input
                  aria-label="Магазин"
                  className="hc"
                  placeholder="Магазин или категория"
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                />
              </>
            )}
            {['story', 'menu', 'room'].includes(tab) && (
              <select
                className="hc"
                aria-label="Вариант"
                required
                value={value}
                onChange={(e) => setValue(e.target.value)}
              >
                <option value="">
                  {tab === 'story' ? 'Профессия' : tab === 'menu' ? 'Приём пищи' : 'Место в доме'}
                </option>
                {(tab === 'story' ? jobs : tab === 'menu' ? ['Завтрак', 'Обед', 'Ужин', 'Перекус'] : rooms).map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            )}
          </div>
        )}
        <textarea
          className="hc w-full"
          aria-label="Описание"
          maxLength={1800}
          rows={multi ? 5 : 2}
          required={multi || tab === 'recipe' || tab === 'capsule'}
          value={note}
          onChange={(e) => write(e.target.value)}
          placeholder={
            multi
              ? 'Каждый этап с новой строки'
              : tab === 'recipe'
                ? 'Ингредиенты, каждый с новой строки'
                : tab === 'capsule'
                  ? 'Письмо семье в будущее'
                  : 'Подробности'
          }
        />
        {tab === 'capsule' && (
          <small>До даты открытия запись доступна только автору. Потом её увидит семья.</small>
        )}
        {tab === 'story' && (
          <small>
            Это общая карточка профессии. Публикуй только то, чем хочешь поделиться. Видимость 3D-питомца останется
            прежней.
          </small>
        )}
        <div className="hrow">
          <button className="hc prime" disabled={busy}>
            {editing
              ? 'Сохранить'
              : tab === 'offer'
                ? 'Отправить предложение'
                : multi
                  ? 'Пригласить семью'
                  : 'Добавить'}
          </button>
          {editing &&
            btn('Отмена', () => {
              edit(undefined)
              name('')
              write('')
            })}
          {offline &&
            btn('Вернуть черновик', () => {
              try {
                const x = JSON.parse(offline)
                name(x.title)
                write(x.note)
                date(x.day || me.today)
                to(x.target || '')
                setValue(x.value)
                setExtra(x.extra)
                duration(x.minutes)
                select(x.task || '')
                swap(x.other || '')
              } catch {
                info('Черновик повреждён')
              }
            })}
        </div>
      </form>
    )
  }
  function card(x: Entry) {
    const owner = admin || x.author === me.id,
      open = x.state !== 'closed'
    const states: Record<string, string[]> = {
      list: ['open', 'bought', 'missing'],
      stock: ['open', 'low', 'out'],
      room: ['open', 'clean', 'dirty'],
    }
    const voted = x.details.votes?.includes(me.id)
    const ingredients = x.note
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    const addShopping = (text: string) =>
      run(
        () => post(crypto.randomUUID(), 'create', 0, { kind: 'list', title: text, note: '' }),
        'Добавлено в покупки',
      )
    return (
      <article className={'hpanel space-y-3 ' + (big ? 'lifebig' : '')} key={x.id}>
        <div className="hrow justify-between">
          <h3>{x.title}</h3>
          <span className="hstatus">{status[x.state]}</span>
        </div>
        <small>
          {person(x.author)} {x.target && ' → ' + person(x.target)} ·{' '}
          {x.day ? dayLabel(x.day) : new Date(x.stamp).toLocaleDateString('ru', { timeZone: me.family.timezone })}{' '}
          {x.details.value} {x.details.extra}
        </small>
        {x.details.otherTitle && <p>В обмен на «{x.details.otherTitle}»</p>}
        {multi ? mission(x) : <p className="whitespace-pre-wrap">{x.note}</p>}
        {tab === 'list' && x.state !== 'closed' && <ProductPhoto item={x.id} title={x.title} version={photos.data?.[x.id]} />}
        {tab === 'skill' && (
          <div>
            <progress className="accent-teal-300" max={5} value={x.details.level || 0} />
            <p>{stages[(x.details.level || 0) - 1] || 'Начинаем обучение'}</p>
          </div>
        )}
        {tab === 'limit' && <p>{x.details.minutes} мин</p>}
        {tab === 'recipe' && (
          <div className="space-y-1">
            {ingredients.map((v, i) => {
              const have = items.some(
                (y) => y.kind === 'stock' && y.state === 'open' && y.title.toLowerCase() === v.toLowerCase(),
              )
              const bought = items.some(
                (y) => y.kind === 'list' && y.state === 'open' && y.title.toLowerCase() === v.toLowerCase(),
              )
              return (
                <div key={i} className="hrow">
                  <span className="grow">{v}</span>
                  {have ? 'Есть дома' : bought ? 'Уже в списке' : btn('В покупки', () => addShopping(v))}
                </div>
              )
            })}
          </div>
        )}
        {open && (
          <div className="hrow">
            {tab === 'skill' &&
              admin &&
              (x.details.level || 0) < 5 &&
              btn('Подтвердить · ' + stages[x.details.level || 0], () => change(x, 'advance'))}
            {['offer', 'promise'].includes(tab) && x.target === me.id && x.state === 'open' && (
              <>
                {btn(
                  'Принять',
                  () => {
                    if (
                      confirm(
                        'Подтвердить договорённость? При обмене исполнители изменятся сразу, включая доступ к истории дела.',
                      )
                    )
                      void change(x, 'accept')
                  },
                  true,
                )}
                {btn('Отказаться', () => change(x, 'decline'))}
              </>
            )}
            {['event', 'wish', 'recipe', 'menu', 'council', 'story'].includes(tab) &&
              btn(
                (voted ? 'Отозвать голос' : '♡ Поддержать') + ' · ' + (x.details.votes?.length || 0),
                () => change(x, 'vote'),
                !voted,
              )}
            {tab === 'list' && !x.target && x.state === 'open' && btn('Я куплю', () => change(x, 'take'))}
            {states[tab]
              ?.filter((k) => k !== x.state)
              .map((k) => (
                <button className="hc" disabled={busy} key={k} onClick={() => change(x, 'state', { state: k })}>
                  {k === 'open' ? (tab === 'stock' ? 'Есть' : 'Вернуть') : status[k]}
                </button>
              ))}
            {tab === 'stock' && btn('В покупки', () => addShopping(x.title))}
            {tab === 'room' &&
              btn('Показать дела', () => {
                room(rooms.indexOf(x.details.value || ''))
                window.scrollTo(0, 0)
              })}
            {tab === 'story' && (
              <Link
                className="hc"
                to={
                  '/den?view=house&zone=' +
                  ([2, 6, 9, 11, 4, 12, 4, 5][jobs.indexOf(x.details.value || '')] || 1) +
                  '&career=' +
                  encodeURIComponent(x.details.value || '')
                }
              >
                Занятие в 3D-доме
              </Link>
            )}
            {tab === 'recipe' && (
              <Link className="hc" to={url('menu') + '&title=' + encodeURIComponent(x.title)}>
                В меню
              </Link>
            )}
            {tab === 'menu' && (
              <Link className="hc" to={url('mission') + '&title=' + encodeURIComponent(x.title)}>
                Готовить вместе
              </Link>
            )}
            {tab === 'list' && btn('Повторить', () => addShopping(x.title))}
            {!['offer', 'mission', 'project', 'skill', 'limit'].includes(tab) &&
              (owner || ['list', 'stock', 'menu', 'recipe'].includes(tab)) &&
              btn('Изменить', () => {
                edit(x)
                name(x.title)
                write(x.note)
                form.current?.scrollIntoView({ block: 'center' })
              })}
            {owner &&
              btn('В архив', () => {
                if (confirm('Перенести запись в архив?')) void change(x, 'close')
              })}
          </div>
        )}
      </article>
    )
  }
  const list = items.filter(
    (x) =>
      x.kind === tab &&
      (archive ? x.state === 'closed' : x.state !== 'closed') &&
      [x.title, x.note, x.details.extra].join(' ').toLowerCase().includes(find.toLowerCase()),
  )
  if (tab === 'event' || tab === 'menu')
    list.sort(
      (a, b) =>
        (a.day || '').localeCompare(b.day || '') || (a.details.value || '').localeCompare(b.details.value || ''),
    )
  if (tab === 'list')
    list.sort(
      (a, b) =>
        Number(b.state === 'open') - Number(a.state === 'open') ||
        (a.details.extra || '').localeCompare(b.details.extra || ''),
    )
  const taskLink = (t: Job) => (
    <Link className="hpanel block" key={t.id} to={'/today?view=tasks&item=' + t.id}>
      <b>{t.title} →</b>
      <small>
        {t.focus === 'working' ? 'В работе · ' : ''}
        {t.mine ? 'Моё дело' : t.assignee_name || 'Свободно'} · {t.duration_minutes || '?'} мин ·{' '}
        {dayLabel(t.due_date)} {t.due_at && timeOf(t.due_at, me.family.timezone)}
      </small>
    </Link>
  )
  const days = Array.from({ length: 7 }, (_, i) => shift(week, i))
  function free(d: string) {
    const events = open.filter((x) => x.kind === 'event' && x.day === d)
    const slots: string[] = []
    for (let n = 8; n < 21; n++) {
      const a = String(n).padStart(2, '0') + ':00',
        b = String(n + 1).padStart(2, '0') + ':00'
      if (!events.some((x) => (x.details.value || '') < b && (x.details.extra || '') > a)) slots.push(a)
    }
    return slots
  }
  function planner() {
    const load = members.map((m) => ({ ...m, planned: pending(m.id), cap: rule(m.id)?.details.minutes }))
    const pool = current.filter((t) => t.in_pool)
    const plan = pool.map((t) => {
      const n = t.duration_minutes || 15
      const suggest = load
        .filter((m) => m.cap == null || m.planned + n <= m.cap)
        .sort((a, b) => a.planned - b.planned)[0]
      const id = selected[t.id] ?? suggest?.id ?? ''
      const chosen = load.find((m) => m.id === id)
      if (chosen) chosen.planned += n
      return { id, t }
    })
    const total = members.reduce((n, m) => n + m.minutes, 0)
    return (
      <>
        <div className="hrow">
          {[1, 7, 30, 90].map((n) => (
            <button className="hc" key={n} aria-pressed={span === n} onClick={() => setSpan(n)}>
              {n} дн.
            </button>
          ))}
        </div>
        <p>
          Выполненные дела по дате подтверждения. Для работы от минуты берём сохранённое время таймера с этого
          выпуска. Иначе используем оценку.
        </p>
        <div className="lifegrid">
          {members.map((m) => (
            <div key={m.id} className="hpanel">
              <h3>
                {m.name} · {m.minutes} мин
              </h3>
              <progress max={total || 1} value={m.minutes} className="w-full accent-teal-300" />
              <p>
                {m.done} дел · помощь {m.helped} · {Math.round((100 * m.minutes) / (total || 1))}%
              </p>
              <small>
                Таймер · {Math.round(m.timed / 60)} мин · без оценки {m.unknown}
              </small>
              <p>
                На сейчас · {pending(m.id)} мин {rule(m.id) && 'из ' + rule(m.id)?.details.minutes}
              </p>
            </div>
          ))}
        </div>
        <Link className="hc" to={url('limit')}>
          Настроить ориентиры дня
        </Link>
        <h2>Как разделить свободные дела</h2>
        <p>
          Предложение учитывает доступные назначения, ориентиры дня и длительность. Для дела без оценки заложено 15
          минут. Проверь возраст и возможности каждого перед назначением.
        </p>
        {plan.map(({ t, id }) => (
          <div key={t.id} className="hpanel hrow">
            <b className="grow">{t.title}</b>
            {memberSelect(id, (v) => choose({ ...selected, [t.id]: v }))}
            <small>После распределения · {load.find((m) => m.id === id)?.planned || 0} мин</small>
          </div>
        ))}
        {!plan.length && <p>Нет свободных дел на сегодня.</p>}
        {admin &&
          plan.some((x) => x.id) &&
          btn(
            'Подтвердить распределение',
            () => {
              if (confirm('Назначить выбранные дела? Семья получит уведомления.'))
                void run(() =>
                  rpc('life_distribute', {
                    p_plan: plan.filter((x) => x.id).map((x) => ({ task: x.t.id, member: x.id })),
                  }),
                )
            },
            true,
          )}
      </>
    )
  }
  const dayEvents = open
    .filter((x) => x.kind === 'event' && x.day === me.today && (!x.target || x.target === me.id))
    .sort((a, b) => (a.details.value || '').localeCompare(b.details.value || ''))
  const roomJobs = all.filter((t) => (!zone || roomOf(t) === zone) && t.due_date === me.today)
  const done = roomJobs.filter((t) => t.status === 'approved').length
  const tasksToday = roomJobs.filter((t) => ['approved', 'pending', 'rejected', 'submitted'].includes(t.status))
  const [place, visit] = useState(0)
  const places = ['Дом', 'Парк', 'Кафе', 'Библиотека', 'Мастерская', 'Сад', 'Театр', 'Вокзал', 'Озеро']
  const unlocked = members.reduce((n, m) => n + m.done, 0)
  const [from, setFrom] = useState(me.today)
  const [view, setView] = useState('Неделя')
  const [filter, personFilter] = useState('')
  const lines = bulk
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
  const batchIds = useRef(new Map<string, string>())
  async function createMany() {
    if (!lines.length || !confirm('Добавить дел себе · ' + lines.length + '? По каждому придёт уведомление.'))
      return
    const rest = [...lines]
    for (const [i, line] of lines.entries()) {
      const key = i + line
      const id = batchIds.current.get(key) ?? crypto.randomUUID()
      batchIds.current.set(key, id)
      const ok = await run(() =>
        createPersonalTask({
          id,
          title: line,
          description: '',
          category: 'дом',
          image: 'home',
          mode: 'self',
          date: me.today,
          time: null,
          assignee: me.id,
          duration: 15,
        }),
      )
      if (!ok) {
        batch(rest.join('\n'))
        return
      }
      rest.shift()
    }
    batch('')
    batchIds.current.clear()
  }
  if (!data)
    return (
      <div className="hpanel">
        {query.isError ? (
          <>Не удалось загрузить семейные данные. {btn('Повторить', () => query.refetch())}</>
        ) : (
          'Собираем планы…'
        )}
      </div>
    )
  if (big)
    return (
      <div className="lifeTV space-y-4">
        {btn('Выйти из полноэкранного режима', () => expand(false))}
        {notice && <p role="status">{notice}</p>}
        {list.map(card)}
      </div>
    )
  return (
    <>
      {notice && (
        <div className="hnotice hrow justify-between" role="status">
          {notice}
          {btn('×', () => info(''))}
        </div>
      )}
      {(query.isError || tasks.isError) && (
        <p role="alert">
          Часть данных недоступна.{' '}
          {btn('Обновить', () => {
            void query.refetch()
            void tasks.refetch()
          })}
        </p>
      )}
      {tab === 'plan' ? (
        <>
          <div className="hpanel space-y-3">
            <h2>
              {me.display_name}, сегодня · {pending(me.id)} мин
            </h2>
            <p>
              {mode?.title || 'Обычный день'} {mode && ' · ориентир ' + mode.details.minutes + ' мин'} · дел на
              сейчас {mine.length}
            </p>
            {mode && pending(me.id) > (mode.details.minutes ?? 0) && (
              <Link className="text-accent" to={url('offer')}>
                Выше ориентира · предложить подмену →
              </Link>
            )}
            {dayEvents.map((x) => (
              <p key={x.id}>
                {x.details.value}–{x.details.extra} · {x.title}
              </p>
            ))}
            {mine.length ? taskLink(mine[0]) : <p>Все текущие назначения закрыты.</p>}
            <div className="hrow">
              {mine.length > 0 &&
                btn('Случайное дело', () => info(mine[Math.floor(Math.random() * mine.length)].title))}
              <Link className="hc" to="/today?view=mine">
                К моим делам
              </Link>
            </div>
          </div>
          <DayGuide me={me} tasks={mine} events={dayEvents} cap={mode?.details.minutes} />
          {groups.map(([group, ...keys]) => (
            <section className="space-y-2" key={group}>
              <h2>{group}</h2>
              <div className="lifegrid">
                {keys
                  .filter((k) => k !== 'plan')
                  .map((k) => (
                    <Link className="htile" key={k} to={url(k)}>
                      {tabs[k]} <b>{open.filter((x) => x.kind === k).length || '→'}</b>
                    </Link>
                  ))}
              </div>
            </section>
          ))}
          <details className="hpanel">
            <summary>Добавить несколько дел себе</summary>
            <p>По одному на строку, на сегодня, по 15 минут. Перед сохранением проверь список.</p>
            <textarea
              className="hc w-full"
              aria-label="Список дел"
              rows={5}
              value={bulk}
              onChange={(e) => batch(e.target.value)}
            />
            <div className="hrow">
              {btn('Диктовать', () => sayToInput((v) => batch(bulk + '\n' + v.replace(/, /g, '\n')), info))}
              <button
                className="hc prime"
                disabled={busy || lines.length > 20 || lines.some((v) => v.length > 100) || !lines.length}
                onClick={createMany}
              >
                Добавить · {lines.length} из 20
              </button>
            </div>
          </details>
        </>
      ) : tab === 'balance' ? (
        planner()
      ) : (
        <>
          {tab === 'room' && (
            <>
              <div className="hrow">
                <select className="hc" aria-label="Комната" value={zone} onChange={(e) => room(+e.target.value)}>
                  {rooms.map((x, i) => (
                    <option key={i} value={i}>
                      {x}
                    </option>
                  ))}
                </select>
                <Link to={'/den?view=house&zone=' + zone} className="hc">
                  Перейти в 3D-дом
                </Link>
              </div>
              <div className="hpanel space-y-2">
                <h2>{rooms[zone]} · сегодня</h2>
                <p>
                  {tasksToday.length
                    ? 'По доступным делам · ' + done + ' из ' + tasksToday.length
                    : 'Дел с датой на сегодня нет'}
                </p>
                <progress className="w-full accent-teal-300" max={tasksToday.length || 1} value={done} />
                {tasksToday.map(taskLink)}
                <details>
                  <summary>QR-код комнаты</summary>
                  <img
                    width={220}
                    height={220}
                    src={'./art/room-qr/' + zone + '.svg'}
                    alt={'Код · ' + rooms[zone]}
                  />
                  <a
                    className="text-accent block py-3"
                    href={'./art/room-qr/' + zone + '.svg'}
                    download={rooms[zone] + '.svg'}
                  >
                    Скачать для печати
                  </a>
                </details>
                <div className="hrow">
                  <Link className="hc" to="/today?view=create">
                    Добавить дело
                  </Link>
                  <Link className="hc" to={url('mission')}>
                    Убирать вместе
                  </Link>
                </div>
              </div>
              <p>
                Назови свои комнаты и выбери соответствующее место в доме. Ручная отметка порядка хранится отдельно
                от выполненных дел.
              </p>
            </>
          )}
          {tab === 'limit' && (
            <p>
              Ориентир учитывается при распределении свободных дел. Поставь 0 на время отдыха. Уже назначенные дела
              сохраняются. Режим виден семье.
            </p>
          )}
          {tab === 'story' && (
            <>
              <Village id={me.id} zone={me.family.timezone} {...{place,visit,places,unlocked}}/>
              <div className="lifeMap">
                {places.map((x, i) => (
                  <button
                    key={x}
                    className="hc"
                    disabled={unlocked < i * 3}
                    aria-pressed={i === place}
                    onClick={() => visit(i)}
                  >
                    {['🏡', '🌲', '☕', '📚', '🛠️', '🌻', '🎭', '🚂', '🏞️'][i]} {x}
                    {unlocked < i * 3 ? ' · ' + i * 3 : ''}
                  </button>
                ))}
              </div>
              <div className="hpanel space-y-3">
                <h2>{places[place]} · маршрут недели</h2>
                <p>
                  За последние 7 дней семья подтвердила дел · {unlocked}. Каждые три открывают следующую остановку.
                </p>
                <Link
                  className="hc prime"
                  to={
                    [
                      '/den?view=house',
                      url('event'),
                      url('menu'),
                      url('skill'),
                      url('project'),
                      url('room') + '&zone=6',
                      url('council'),
                      '/expedition',
                      url('wish'),
                    ][place]
                  }
                >
                  {
                    [
                      'Зайти в дом',
                      'Запланировать прогулку',
                      'Выбрать блюдо',
                      'Освоить навык',
                      'Начать проект',
                      'Ухаживать за садом',
                      'Обсудить спектакль',
                      'В экспедицию',
                      'Загадать желание',
                    ][place]
                  }{' '}
                  →
                </Link>
              </div>
            </>
          )}
          {tab === 'event' && (
            <>
              <div className="hrow">
                <Link className="hc" to="/calendar">
                  Календарь заданий
                </Link>
                {memberSelect(filter, personFilter)}
                {['День', 'Неделя', 'Месяц'].map((v) => (
                  <button key={v} className="hc" aria-pressed={view === v} onClick={() => setView(v)}>
                    {v}
                  </button>
                ))}
                <input
                  type="date"
                  aria-label="Начало"
                  className="hc"
                  value={from}
                  onChange={(e) => e.target.value && setFrom(e.target.value)}
                />
              </div>
              <div className="lifegrid">
                {Array.from(
                  {
                    length:
                      view === 'День'
                        ? 1
                        : view === 'Неделя'
                          ? 7
                          : new Date(Date.UTC(+from.slice(0, 4), +from.slice(5, 7), 0)).getUTCDate(),
                  },
                  (_, i) => shift(view === 'Месяц' ? from.slice(0, 8) + '01' : from, i),
                ).map((d) => (
                  <button className="hpanel text-left" key={d} onClick={() => date(d)}>
                    <b>{dayLabel(d)}</b>
                    {entries
                      .filter((x) => x.day === d && (!filter || !x.target || x.target === filter))
                      .map((x) => (
                        <small key={x.id}>
                          {x.details.value} · {x.title}
                        </small>
                      ))}
                  </button>
                ))}
              </div>
              <p>Свободные часы по добавленным мероприятиям · {dayLabel(day)}. Проверь также расписание дел.</p>
              <div className="hrow">
                {free(day).map((s) => (
                  <button
                    key={s}
                    className="hc"
                    onClick={() => {
                      setValue(s)
                      setExtra(String(+s.slice(0, 2) + 1).padStart(2, '0') + ':00')
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </>
          )}
          {tab === 'menu' && (
            <>
              <div className="hrow">
                {btn('← Неделя', () => move(shift(week, -7)))}
                {btn('Неделя →', () => move(shift(week, 7)))}
                {shortcuts({ recipe: 'Рецепты', list: 'Покупки' })}
              </div>
              <div className="lifegrid">
                {days.map((d) => (
                  <button key={d} className="hpanel text-left" onClick={() => date(d)}>
                    {dayLabel(d)}
                    {entries
                      .filter((x) => x.day === d)
                      .map((x) => (
                        <small key={x.id}>
                          {x.details.value} · {x.title}
                        </small>
                      ))}
                  </button>
                ))}
              </div>
            </>
          )}
          {['stock', 'list', 'recipe'].includes(tab) &&
            shortcuts({ list: 'Покупки', stock: 'Запасы', recipe: 'Рецепты', menu: 'Меню' })}
          {tab === 'council' && (
            <p>Что получилось на этой неделе? Кому нужна помощь? Предложи идею и собери голоса семьи.</p>
          )}
          {multi&&<VillageSummary id={me.id}/>}
          {editor()}
          <div className="hrow">
            <input
              className="hc grow"
              type="search"
              placeholder="Поиск по разделу"
              aria-label="Поиск"
              value={find}
              onChange={(e) => search(e.target.value)}
            />
            {btn(archive ? 'Активные' : 'Архив', () => toggle(!archive))}
            {['list', 'mission', 'project'].includes(tab) &&
              btn(tab === 'list' ? 'Я в магазине' : 'Общий экран', () => expand(true))}
          </div>
          {!list.length && <p>Пока нет записей.</p>}
          {list.map(card)}
        </>
      )}
    </>
  )
}
