import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { editFamilyTask, prettyError, rpc } from '../lib/api'
import { CATEGORIES } from '../lib/categories'
import { playSound } from '../lib/audio'
import { useAction, useCancelPermission, useTaskAssignees } from '../lib/queries'
import type { Profile, TaskImage, TaskRoute, TaskStatus } from '../lib/types'
import { TASK_ART } from './TaskArtwork'
import { Button } from './ui'

const field = 'mt-1 w-full min-w-0 rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'

export function TaskAssigneeField({ value, setValue, memberId, together, otherOnly }: {
  value: string
  setValue: (value: string) => void
  memberId: string
  together?: boolean
  otherOnly?: boolean
}) {
  const assignees = useTaskAssignees(true)
  const label = together ? 'Первый участник' : 'Исполнитель'
  return (
    <label className="block text-sm">
      {label}
      <select className={field} aria-label={label} value={value} required={otherOnly} onChange={(event) => setValue(event.target.value)}>
        <option value="" disabled={otherOnly}>
          {otherOnly ? 'Выбери участника' : together ? 'Без назначения' : 'В общий список'}
        </option>
        {!otherOnly && <option value={memberId}>Себе</option>}
        {value && value !== memberId && !assignees.data?.some((member) => member.id === value) &&
          <option value={value}>Текущий исполнитель</option>}
        {assignees.data?.filter((member) => member.id !== memberId).map((member) => (
          <option key={member.id} value={member.id}>{member.name}</option>
        ))}
      </select>
      {assignees.isError && <span className="mt-1 block text-xs text-amber-200">Не удалось загрузить список семьи.</span>}
    </label>
  )
}

export function TaskRouting({ task, profile, together }: { task: Pick<TaskRoute, 'id' | 'title' | 'can_edit'>; profile: Profile; together?: boolean }) {
  const [open, setOpen] = useState(false)
  const owner = useCancelPermission(profile.role === 'admin').data === true
  if (!task.can_edit && !owner) return null
  return open
    ? <TaskRoutingLoader task={task} profile={profile} together={together} owner={owner} onClose={() => setOpen(false)} />
    : <Button variant="ghost" type="button" className="mt-2" onClick={() => setOpen(true)}>Изменить дело</Button>
}

type EditableTask = TaskRoute & {
  category: string; task_image: TaskImage | null; weight: number; status: TaskStatus
}

function TaskRoutingLoader({ task, profile, together, owner, onClose }: {
  task: Pick<TaskRoute, 'id' | 'title' | 'can_edit'>
  profile: Profile
  together?: boolean
  owner: boolean
  onClose: () => void
}) {
  const details = useQuery({ queryKey: ['task-edit-details', task.id], queryFn: () =>
    rpc<EditableTask>('task_edit_details', { p_id: task.id }), staleTime: 0 })
  if (details.data) return <TaskRoutingForm task={details.data} profile={profile} together={together} owner={owner} onClose={onClose} />
  return <div className="mt-2 space-y-2">
    <p role={details.error ? 'alert' : 'status'}>{details.error ? prettyError(details.error) : 'Загружаем дело…'}</p>
    <Button type="button" variant="ghost" onClick={onClose}>Закрыть форму</Button>
  </div>
}

function TaskRoutingForm({ task, profile, together, owner, onClose }: {
  task: EditableTask
  profile: Profile
  together?: boolean
  owner: boolean
  onClose: () => void
}) {
  const [title, setTitle] = useState(task.title)
  const [category, setCategory] = useState(task.category)
  const [image, setImage] = useState<TaskImage | null>(task.task_image)
  const [weight, setWeight] = useState(String(task.weight))
  const [description, setDescription] = useState(task.description ?? '')
  const [date, setDate] = useState(task.due_date ?? profile.today)
  const [time, setTime] = useState(() => task.due_at
    ? new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: profile.family.timezone,
    }).format(new Date(task.due_at))
    : '')
  const [assignee, setAssignee] = useState(task.assignee_id ?? '')
  const [error, setError] = useState('')
  const save = useAction(editFamilyTask)
  const firstDay = task.due_date && task.due_date < profile.today ? task.due_date : profile.today
  const closed = !['pending', 'rejected', 'submitted'].includes(task.status)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!date || save.isPending) return
    setError('')
    try {
      await save.mutateAsync({ id: task.id, title, description, category, image,
        weight: Number(weight), date: closed ? task.due_date : date, time: time || null, assignee: assignee || null })
      void playSound(date !== task.due_date ? 'plan' : 'save')
      onClose()
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <form className="mt-3 border-t border-white/10 pt-3" onSubmit={(event) => void submit(event)}>
      <fieldset className="min-w-0 space-y-3" disabled={save.isPending}>
        <legend className="sr-only">Изменить дело {task.title}</legend>
        <label className="block text-sm">Название дела
          <input className={field} required maxLength={100} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="block text-sm">
          Описание дела
          <textarea className={field} maxLength={500} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="block text-sm">Категория
          <select className={field} value={category} onChange={(event) => setCategory(event.target.value)}>
            {!CATEGORIES.some((item) => item === category) && <option value={category}>{category}</option>}
            {CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <label className="block text-sm">Картинка
          <select className={field} value={image ?? ''} onChange={(event) => setImage(event.target.value as TaskImage || null)}>
            <option value="">По категории</option>
            {(Object.keys(TASK_ART) as TaskImage[]).map((item) => <option key={item} value={item}>{TASK_ART[item].label}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0 text-sm">
            Дата дела
            <input className={field} type="date" value={date} min={firstDay} required disabled={task.fixed_day || closed} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="block min-w-0 text-sm">
            Время дела
            <input className={field} type="time" value={time} disabled={closed} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        {task.fixed_day && <p className="text-xs text-mist-300">Дата этого экземпляра связана с расписанием.</p>}
        <fieldset disabled={closed || task.status === 'submitted'}>
          <TaskAssigneeField value={assignee} setValue={setAssignee} memberId={profile.id} together={together} />
        </fieldset>
        {owner && <label className="block text-sm">{together ? 'Монет каждому участнику' : 'Награда в монетах'}
          <input className={field} type="number" required min={1} max={200} disabled={closed} value={weight} onChange={(event) => setWeight(event.target.value)} />
        </label>}
        {closed && <p className="text-xs text-mist-300">Дело закрыто. Доступны название, описание, категория и картинка.</p>}
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Сохранить изменения</Button>
          <Button variant="ghost" type="button" onClick={onClose}>Закрыть форму</Button>
        </div>
      </fieldset>
    </form>
  )
}
