import { useState, type FormEvent } from 'react'
import { changeTeamParticipation, prettyError, rpc, setTogetherReward } from '../lib/api'
import { playFeedback, playSound } from '../lib/audio'
import { categoryEmoji } from '../lib/categories'
import { dayLabel, timeOf } from '../lib/format'
import { useAction, useTaskAssignees, useTogetherTasks } from '../lib/queries'
import type { Profile, TogetherTask } from '../lib/types'
import { TaskArtwork, WorkModeBadge } from './TaskArtwork'
import { TaskRouting } from './TaskRouting'
import { Badge, Button, Card, Empty, SectionTitle } from './ui'

export function TogetherTasks({ profile, canSetReward }: { profile: Profile; canSetReward: boolean }) {
  const tasks = useTogetherTasks()
  if (!tasks.data?.length && !tasks.isError) return null
  return (
    <section className="space-y-2">
      <SectionTitle>Совместные дела</SectionTitle>
      {tasks.isError && <Empty>Не удалось загрузить совместные дела.</Empty>}
      {tasks.data?.map((task) => <TogetherCard key={task.id} task={task} profile={profile} canSetReward={canSetReward} />)}
    </section>
  )
}

function TogetherCard({ task, profile, canSetReward }: { task: TogetherTask; profile: Profile; canSetReward: boolean }) {
  const change = useAction(changeTeamParticipation)
  const [error, setError] = useState('')
  const [editingReward, setEditingReward] = useState(false)
  const [recording, setRecording] = useState(false)
  const current = task.participants.find((participant) => participant.id === profile.id)
  const future = task.due_date !== null && task.due_date > profile.today
  const active = task.status === 'pending'
  const hasFinished = task.participants.some((participant) => participant.finished)

  async function act(action: 'join' | 'finish' | 'leave') {
    setError('')
    try {
      const result = await change.mutateAsync({ id: task.id, action })
      if (action === 'join') void playFeedback('claim', 'task_claimed', profile.login)
      else if (action === 'leave') void playSound('release')
      else if (result.coins > 0) void playFeedback('award', 'task_done', profile.login)
      else void playFeedback('save', 'task_done', profile.login)
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <Card className="space-y-2">
      <div className="flex items-start gap-3">
        {task.task_image ? <TaskArtwork image={task.task_image} /> : <span className="text-xl">{categoryEmoji(task.category)}</span>}
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="break-words font-medium">{task.title}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            <WorkModeBadge mode="together" />
            {task.weight > 0 && <Badge tone="accent">{task.weight} 🪙 каждому</Badge>}
            {task.status === 'approved' && <Badge tone="success">Завершено</Badge>}
            {task.status === 'cancelled' && <Badge tone="muted">Отменено</Badge>}
          </div>
          <p className="text-xs text-mist-300">
            {dayLabel(task.due_date)}{task.due_at && ` · до ${timeOf(task.due_at, profile.family.timezone)}`}
          </p>
        </div>
      </div>
      {task.description && <p className="whitespace-pre-wrap break-words text-sm text-mist-300">{task.description}</p>}
      {active && task.assignee_name && <p className="text-xs text-mist-300">Назначен: {task.assignee_name}</p>}
      {task.participants.length > 0 && (
        <ul aria-label="Участники дела" className="flex flex-wrap gap-1.5">
          {task.participants.map((participant) => (
            <li key={participant.id}>
              <Badge tone={participant.finished ? 'success' : 'default'}>
                {participant.name} · {participant.finished ? 'готово' : 'в деле'}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {active && current?.finished && <p className="text-sm text-mist-300">Твоя часть готова. Ждём остальных.</p>}
      {task.cancellation_reason && <p className="break-words text-sm text-mist-300">Причина отмены — {task.cancellation_reason}</p>}
      {active && (
        <div className="flex flex-wrap gap-2">
          {!current && <Button disabled={change.isPending} onClick={() => void act('join')}>Присоединиться</Button>}
          {current && !current.finished && !future && (
            <Button disabled={change.isPending} onClick={() => void act('finish')}>Моя часть готова</Button>
          )}
          {current && !current.finished && (
            <Button variant="ghost" disabled={change.isPending} onClick={() => void act('leave')}>Выйти из дела</Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      <TaskRouting task={task} profile={profile} together />
      {canSetReward && !future && (active || task.status === 'approved') && (recording
        ? <TeamCompletionForm task={task} onClose={() => setRecording(false)} />
        : <Button variant="ghost" onClick={() => setRecording(true)}>Учесть вклад участника</Button>)}
      {active && canSetReward && !hasFinished && (editingReward
        ? <TeamRewardForm task={task} onClose={() => setEditingReward(false)} />
        : <Button variant="ghost" onClick={() => setEditingReward(true)}>Задать стоимость</Button>)}
    </Card>
  )
}

function TeamRewardForm({ task, onClose }: { task: TogetherTask; onClose: () => void }) {
  const [weight, setWeight] = useState(String(task.weight))
  const [error, setError] = useState('')
  const save = useAction(setTogetherReward)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      await save.mutateAsync({ id: task.id, weight: Number(weight) })
      void playSound('save')
      onClose()
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <form className="space-y-2" onSubmit={(event) => void submit(event)}>
      <label className="block text-sm">
        Монет каждому участнику
        <input className="ml-2 w-20 rounded-lg border border-white/20 bg-ink-950 px-2 py-1" type="number" required min={0} max={200} value={weight} onChange={(event) => setWeight(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={save.isPending}>Сохранить стоимость</Button>
        <Button variant="ghost" type="button" disabled={save.isPending} onClick={onClose}>Закрыть</Button>
      </div>
    </form>
  )
}

function TeamCompletionForm({ task, onClose }: { task: TogetherTask; onClose: () => void }) {
  const members = useTaskAssignees(true)
  const [member, setMember] = useState('')
  const save = useAction((id: string) => rpc('record_together_completion', { p_id: task.id, p_member: id }))
  const options = members.data?.filter((person) => !task.participants.some((item) => item.id === person.id && item.finished)) ?? []

  return (
    <form className="space-y-2" onSubmit={async (event) => {
      event.preventDefault()
      try { await save.mutateAsync(member); onClose() } catch { /* ошибка показана ниже */ }
    }}>
      <label className="block text-sm">Кто выполнил свою часть
        <select className="ml-2 rounded-lg border border-white/20 bg-ink-950 px-2 py-1" required value={member} onChange={(event) => setMember(event.target.value)}>
          <option value="">Выбери участника</option>
          {options.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
      </label>
      {members.isSuccess && options.length === 0 && <p className="text-sm text-mist-300">Вклад всех участников уже отмечен.</p>}
      {(save.error || members.error) && <p role="alert" className="text-sm text-amber-200">{prettyError(save.error || members.error)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!member || save.isPending}>Подтвердить вклад</Button>
        <Button type="button" variant="ghost" disabled={save.isPending} onClick={onClose}>Закрыть</Button>
      </div>
    </form>
  )
}
