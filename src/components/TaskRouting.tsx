import { useState, type FormEvent } from 'react'
import { editFamilyTask, prettyError } from '../lib/api'
import { playSound } from '../lib/audio'
import { useAction, useTaskAssignees } from '../lib/queries'
import type { Profile, TaskRoute } from '../lib/types'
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

export function TaskRouting({ task, profile, together }: { task: TaskRoute; profile: Profile; together?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!task.can_edit) return null
  return open
    ? <TaskRoutingForm task={task} profile={profile} together={together} onClose={() => setOpen(false)} />
    : <Button variant="ghost" type="button" className="mt-2" onClick={() => setOpen(true)}>Изменить дело</Button>
}

function TaskRoutingForm({ task, profile, together, onClose }: {
  task: TaskRoute
  profile: Profile
  together?: boolean
  onClose: () => void
}) {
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!date || save.isPending) return
    setError('')
    try {
      await save.mutateAsync({ id: task.id, description, date, time: time || null, assignee: assignee || null })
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
        <label className="block text-sm">
          Описание дела
          <textarea className={field} maxLength={500} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0 text-sm">
            Дата дела
            <input className={field} type="date" value={date} min={firstDay} required disabled={task.fixed_day} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label className="block min-w-0 text-sm">
            Время дела
            <input className={field} type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
        </div>
        {task.fixed_day && <p className="text-xs text-mist-300">Дата этого экземпляра связана с расписанием.</p>}
        <TaskAssigneeField value={assignee} setValue={setAssignee} memberId={profile.id} together={together} />
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Сохранить изменения</Button>
          <Button variant="ghost" type="button" onClick={onClose}>Закрыть форму</Button>
        </div>
      </fieldset>
    </form>
  )
}
