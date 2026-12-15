import { effects } from '../lib/taskEffects'
import { usePreferences, usePreferenceChange } from '../lib/preferences'
import { useRef, useState, type FormEvent } from 'react'
import { createPersonalTask, prettyError } from '../lib/api'
import { CATEGORIES } from '../lib/categories'
import { useAction } from '../lib/queries'
import type { NewPersonalTask, Profile, TaskImage } from '../lib/types'
import { TASK_ART, TaskArtwork } from './TaskArtwork'
import { TaskDurationField } from './TaskDurationField'
import { TaskAssigneeField } from './TaskRouting'
import { Button, Card } from './ui'

type Category = typeof CATEGORIES[number]
const categoryImages: Record<Category, TaskImage> = {
  дом: 'home', кухня: 'cooking', мусор: 'trash', уборка: 'cleaning',
  питомцы: 'pet', развитие: 'book', семья: 'family', бюрократия: 'paper',
  участок: 'yard', магазин: 'shop',
}
const categoryKey = 'fq:personal-task-category'
const field = 'mt-1 w-full min-w-0 rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'
const assignments = [
  { value: 'self', label: 'Сделаю сам', hint: 'Дело появится у тебя. После выполнения его проверит Папа.' },
  { value: 'other', label: 'Другой исполнитель', hint: 'Дело появится у выбранного участника. После выполнения его проверит Папа.' },
  { value: 'together', label: 'Вместе', hint: 'Любой может присоединиться, пока дело открыто.' },
  { value: 'queue', label: 'В общий бэклог', hint: 'Любой участник сможет взять дело и выполнить его самостоятельно.' },
] as const

function lastCategory(): Category {
  try {
    return CATEGORIES.find((category) => category === localStorage.getItem(categoryKey)) ?? CATEGORIES[0]
  } catch {
    return CATEGORIES[0]
  }
}

export function PersonalTaskForm({ profile, onClose, onSaved, initialDay, draft, preset }: {
  draft?: {title:string;description?:string|null;duration_minutes?:number|null;category:string}
  preset?: typeof assignments[number]['value']
  initialDay?: string
  profile: Profile
  onClose: () => void
  onSaved: (date: string, assignment:string) => void
}) {
  const { today } = profile
  const [title, setTitle] = useState(draft?.title??'')
  const [description, setDescription] = useState(draft?.description??'')
  const [category, setCategory] = useState(()=>CATEGORIES.find(c=>c===draft?.category)??lastCategory())
  const [image, setImage] = useState<TaskImage>(categoryImages[category])
  const [assignment, setAssignment] = useState<typeof assignments[number]['value']>(preset??'self')
  const [other, setOther] = useState('')
  const [firstParticipant, setFirstParticipant] = useState(profile.id)
  const [duration, setDuration] = useState(String(draft?.duration_minutes??30))
  const [date, setDate] = useState(initialDay ?? today)
  const [quick, setQuick] = useState('')
  const [hint, setHint] = useState('')
  const savedKey = 'fq:templates:' + profile.id
  const remote = usePreferences(profile.id).data
  const save = usePreferenceChange(profile.id)
  const [local, setPresets] = useState<string[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(savedKey) || '[]')
      if (Array.isArray(stored) && stored.length && stored.every(item => typeof item === 'string')) return stored
    } catch { /* Используем начальный набор. */ }
    return ['Полить цветы 5 мин','Помыть посуду 15 мин','Пропылесосить 30 мин']
  })
  const presets = [...new Set([...(remote?.presets ?? []), ...local])].slice(0,6)
  const [effect,setEffect] = useState('')
  const [time, setTime] = useState('')
  const [error, setError] = useState('')
  const create = useAction<NewPersonalTask, string>(createPersonalTask)
  const request = useRef<{ key: string; id: string } | null>(null)
  const canSubmit = Boolean(title.trim() && date && date >= today && (assignment !== 'other' || other))

  function parseLine(input: string) {
    const when = input.match(/^(сегодня|завтра|послезавтра)\s+/i)
    const at = input.match(/(?:^|\s)(?:в\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/i)
    const length = input.match(/(?:^|\s)(\d{1,3})\s*мин(?:ут[аы]?|\.)?\s*$/i)
    const name = input.replace(at?.[0] ?? '', ' ').replace(length?.[0] ?? '', ' ').replace(/^(сегодня|завтра|послезавтра)\s+/i,'').trim()
    if (!name || name.length > 100 || (length && (+length[1] < 1 || +length[1] > 480))) {
      setHint('Укажи название до 100 символов и от 1 до 480 минут.')
      return
    }
    if (when) {
      const days = ['сегодня','завтра','послезавтра'].indexOf(when[1].toLowerCase())
      const next = new Date(today + 'T00:00:00Z')
      next.setUTCDate(next.getUTCDate() + days)
      setDate(next.toISOString().slice(0,10))
    }
    if (at) setTime(at[1].padStart(2,'0') + ':' + at[2])
    if (length) setDuration(length[1])
    setTitle(name)
    if (/посуд/i.test(name)) { setCategory('кухня'); setImage('dishes') }
    if (/полить|цветы/i.test(name)) { setCategory('участок'); setImage('garden') }
    if (/пылесос|убрать/i.test(name)) { setCategory('уборка'); setImage('cleaning') }
    setHint('Поля заполнены. Проверь время, длительность и исполнителя ниже.')
  }

  function remember() {
    const line = title.trim() + ' ' + duration + ' мин'
    const next = [line,...presets.filter(item => item !== line)].slice(0,6)
    save.mutate({field:'preset',value:line},{
      onSuccess:()=>{
        setPresets(next)
        try { localStorage.setItem(savedKey, JSON.stringify(next)) } catch { /* Сохранено в профиле. */ }
        setHint('Шаблон сохранён в профиле.')
      },
      onError:()=>setHint('Не удалось сохранить шаблон. Попробуй ещё раз.')
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || create.isPending) return
    setError('')
    const assignee = { self: profile.id, other, together: firstParticipant || null, queue: null }[assignment]
    const mode = assignment === 'together' ? 'together' : 'self'
    const task: Omit<NewPersonalTask, 'id'> = {
      title: title.trim(), description: description.trim(), category, image, mode, date, time: time || null,
      assignee, effect, duration: Number(duration),
    }
    try {
      const key = JSON.stringify(task)
      if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() }
      await create.mutateAsync({ ...task, id: request.current.id })
      try {
        localStorage.setItem(categoryKey, category)
      } catch {
        /* В приватном режиме категория не запоминается. */
      }
      onSaved(date,assignment)
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">Новое дело</h2>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={create.isPending} className="min-w-0 space-y-3">
          <div className="space-y-2">
            <label className="block text-sm">Быстрый ввод
              <input className={field} value={quick} placeholder="Завтра в 18:00 полить цветы 15 мин"
                onChange={event => setQuick(event.target.value)} onKeyDown={event => {
                  if (event.key === 'Enter') { event.preventDefault(); parseLine(quick.trim()) }
                }} />
            </label>
            <Button type="button" variant="soft" disabled={!quick.trim()} onClick={() => parseLine(quick.trim())}>Разобрать</Button>
            <details>
              <summary className="cursor-pointer py-3">Шаблоны дел</summary>
              <div className="flex flex-wrap gap-2">
                {presets.map(item => <Button className="break-all" variant="ghost" type="button" key={item} onClick={() => parseLine(item)}>{item}</Button>)}
              </div>
            </details>
            {hint && <p role="status" className="text-sm text-accent">{hint}</p>}
          </div>
          <label className="block text-sm">
            Название дела
            <input className={field} value={title} required maxLength={100} onChange={(event) => setTitle(event.target.value)} />
          </label>
          <label className="block text-sm">
            Описание (по желанию)
            <textarea className={field} value={description} rows={2} maxLength={500} onChange={(event) => setDescription(event.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block min-w-0 text-sm">
              Дата дела
              <input className={field} type="date" required min={today} value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <label className="block min-w-0 text-sm">
              Время (по желанию)
              <input className={field} type="time" value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
          </div>
          <label className="block text-sm">
            Категория
            <select className={field} value={category} onChange={(event) => {
              const next = event.target.value as Category
              if (image === categoryImages[category]) setImage(categoryImages[next])
              setCategory(next)
            }}>
              {CATEGORIES.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-medium">Картинка дела</legend>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(TASK_ART) as TaskImage[]).map((name) => (
                <label key={name} className="flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-xl border border-white/15 p-1.5 text-center text-xs has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-accent">
                  <input name="task-image" type="radio" className="sr-only" checked={image === name} onChange={() => setImage(name)} />
                  <TaskArtwork image={name} />
                  <span className="break-words">{TASK_ART[name].label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Кто будет делать?</legend>
            <div className="grid gap-2 min-[360px]:grid-cols-2">
              {assignments.map(({ value, label }) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm has-checked:border-accent has-checked:bg-accent-soft">
                  <input type="radio" name="task-work-mode" checked={assignment === value} onChange={() => setAssignment(value)} />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-mist-300">
              {assignments.find(({ value }) => value === assignment)?.hint}
              {assignment !== 'together' && ' Награда начисляется после подтверждения Папой.'}
            </p>
          </fieldset>
          {assignment === 'other' && <TaskAssigneeField value={other} setValue={setOther} memberId={profile.id} otherOnly />}
          {assignment === 'together' && (
            <TaskAssigneeField value={firstParticipant} setValue={setFirstParticipant} memberId={profile.id} together />
          )}
          <label className="block text-sm">Влияние на 3D-дом
            <select className={field} value={effect} onChange={event=>setEffect(event.target.value)}>
              {Object.entries(effects).map(([v,label])=><option key={v} value={v}>{label}</option>)}
            </select>
          </label>
          <TaskDurationField fieldClass={field} value={duration} onChange={setDuration} together={assignment === 'together'} />
          <Button type="button" variant="ghost" disabled={save.isPending || !title.trim() || !duration || +duration < 1 || +duration > 480} onClick={remember}>Сохранить как шаблон</Button>
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canSubmit}>
              {create.isPending ? 'Сохраняю…' : date > today ? 'Запланировать' : 'Добавить на сегодня'}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>Закрыть форму</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  )
}
