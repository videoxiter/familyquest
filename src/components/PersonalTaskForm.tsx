import { useRef, useState, type FormEvent } from 'react'
import { createPersonalTask, prettyError } from '../lib/api'
import { CATEGORIES } from '../lib/categories'
import { useAction } from '../lib/queries'
import type { NewPersonalTask, Profile, TaskImage } from '../lib/types'
import { TASK_ART, TaskArtwork } from './TaskArtwork'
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
  { value: 'queue', label: 'В общий список', hint: 'Любой участник сможет взять дело и выполнить его самостоятельно.' },
] as const

function lastCategory(): Category {
  try {
    return CATEGORIES.find((category) => category === localStorage.getItem(categoryKey)) ?? CATEGORIES[0]
  } catch {
    return CATEGORIES[0]
  }
}

export function PersonalTaskForm({ profile, canSetReward, onClose, onSaved }: {
  profile: Profile
  canSetReward: boolean
  onClose: () => void
  onSaved: (date: string) => void
}) {
  const { today } = profile
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState(lastCategory)
  const [image, setImage] = useState<TaskImage>(categoryImages[category])
  const [assignment, setAssignment] = useState<typeof assignments[number]['value']>('self')
  const [other, setOther] = useState('')
  const [firstParticipant, setFirstParticipant] = useState(profile.id)
  const [weight, setWeight] = useState('4')
  const [date, setDate] = useState(today)
  const [time, setTime] = useState('')
  const [error, setError] = useState('')
  const create = useAction<NewPersonalTask, string>(createPersonalTask)
  const request = useRef<{ key: string; id: string } | null>(null)
  const canSubmit = Boolean(title.trim() && date && date >= today && (assignment !== 'other' || other))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit || create.isPending) return
    setError('')
    const assignee = { self: profile.id, other, together: firstParticipant || null, queue: null }[assignment]
    const mode = assignment === 'together' ? 'together' : 'self'
    const task: Omit<NewPersonalTask, 'id'> = {
      title: title.trim(), description: description.trim(), category, image, mode, date, time: time || null,
      assignee, weight: canSetReward ? Number(weight) : 4,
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
      onSaved(date)
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">Новое дело</h2>
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={create.isPending} className="min-w-0 space-y-3">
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
          {canSetReward ? (
            <label className="block text-sm">
              {assignment === 'together' ? 'Монет каждому участнику' : 'Награда в монетах'}
              <input className={field} type="number" required min={1} max={200} step={1} value={weight} onChange={(event) => setWeight(event.target.value)} />
            </label>
          ) : <p className="text-sm text-mist-300">Награда · 4 монеты. Папа может изменить оценку.</p>}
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
