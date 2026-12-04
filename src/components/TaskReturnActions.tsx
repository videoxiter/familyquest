import { useState } from 'react'
import { prettyError, rpc } from '../lib/api'
import { playSound } from '../lib/audio'
import { useAction, useCancelPermission } from '../lib/queries'
import type { Profile } from '../lib/types'
import { Button } from './ui'

type Destination = 'work' | 'pool'
type ReturnTask = {
  id: string; title: string; status: string
  mine?: boolean; assignee_id?: string | null; can_edit?: boolean; in_pool?: boolean
  personal_work_mode?: string | null; due_date?: string | null
  participants?: { id: string; finished: boolean }[]
}

export function TaskReturnActions({ task, profile, onReturned }: {
  task: ReturnTask; profile: Profile; onReturned?: (message: string) => void
}) {
  const owner = useCancelPermission(profile.role === 'admin').data === true
  const [confirm, setConfirm] = useState<Destination | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  const move = useAction((destination: Destination) => rpc<{ coins_reversed: number }>('return_assignment', {
    p_id: task.id, p_destination: destination, p_status: task.status,
  }))
  const mine = task.mine || task.assignee_id === profile.id
  const current = task.participants?.find(person => person.id === profile.id)
  const team = Boolean(task.participants) || task.personal_work_mode === 'together'
  const approved = task.status === 'approved'
  const submitted = task.status === 'submitted'
  const rejected = task.status === 'rejected'
  const active = task.status === 'pending'
  const canEdit = mine || owner || task.can_edit === true
  const assignedOrPlanned = Boolean(mine || task.assignee_id || task.in_pool === false
    || (task.in_pool === undefined && task.due_date))
  const canWork = approved ? owner : submitted ? mine || owner : rejected ? canEdit : active && team && current?.finished
  const canPool = approved ? owner : submitted ? mine || owner : rejected ? canEdit
    : active && (team
      ? (owner && (assignedOrPlanned || Boolean(task.participants?.length)))
        || (Boolean(current) && task.participants?.length === 1)
      : canEdit && assignedOrPlanned)

  if (!canWork && !canPool && !message) return null

  async function returnTo(destination: Destination) {
    setMessage(null)
    if (approved && confirm !== destination) {
      setConfirm(destination)
      return
    }
    try {
      const { coins_reversed } = await move.mutateAsync(destination)
      setConfirm(null)
      const text = `«${task.title}» снова ${destination === 'pool' ? 'в бэклоге' : 'в работе'}${coins_reversed > 0 ? ` · списано ${coins_reversed} 🪙, запись в журнале` : ''}`
      if (onReturned) onReturned(text)
      else setMessage({ text, error: false })
      void playSound('release')
    } catch (error) {
      setMessage({ text: prettyError(error), error: true })
    }
  }

  return (
    <div className="mt-2 space-y-2">
      {confirm ? (
        <div className="space-y-2 rounded-xl border border-amber-200/30 p-3">
          <p className="text-sm text-mist-300">Начисленные за дело монеты спишутся в пределах остатка. Опыт сохранится.</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={move.isPending} onClick={() => void returnTo(confirm)}>
              {confirm === 'pool' ? 'Подтвердить возврат в бэклог' : 'Подтвердить возврат в работу'}
            </Button>
            <Button type="button" variant="ghost" disabled={move.isPending} onClick={() => setConfirm(null)}>Закрыть</Button>
          </div>
        </div>
      ) : <div className="flex flex-wrap gap-2">
        {canWork && <Button type="button" variant="ghost" disabled={move.isPending} onClick={() => void returnTo('work')}>Вернуть в работу</Button>}
        {canPool && <Button type="button" variant="ghost" disabled={move.isPending} onClick={() => void returnTo('pool')}>Вернуть в бэклог</Button>}
      </div>}
      {message && <p role={message.error ? 'alert' : 'status'} className="break-words text-sm text-amber-200">{message.text}</p>}
    </div>
  )
}
