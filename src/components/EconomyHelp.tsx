import { useState, type FormEvent } from 'react'
import { acceptHelp, closeHelp, prettyError, requestHelp } from '../lib/api'
import { playSound } from '../lib/audio'
import { useAction, useHelpBoard } from '../lib/queries'
import type { HelpRequest, Profile } from '../lib/types'
import { Badge, Button, Card, Empty, SectionTitle } from './ui'

export function RedHelpButton({ id, coins, vouchers }: { id: string; coins: number; vouchers: number }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [voucher, setVoucher] = useState(false)
  const [error, setError] = useState('')
  const send = useAction<{ id: string; reason: string; voucher: boolean }, null>(requestHelp)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reason.trim() || send.isPending) return
    setError('')
    try {
      await send.mutateAsync({ id, reason: reason.trim(), voucher })
      void playSound('help')
      setOpen(false)
    } catch (failure) {
      setError(prettyError(failure))
    }
  }

  if (!open) return (
    <Button type="button" variant="ghost" onClick={() => setOpen(true)} className="mt-2 w-full border-rose-400/50 text-rose-200">
      <span className="red-help-beacon" aria-hidden="true" />
      Красная кнопка
    </Button>
  )

  return (
    <form className="mt-3 space-y-2 rounded-xl border border-rose-400/40 bg-rose-950/40 p-3" onSubmit={(event) => void submit(event)}>
      <p className="text-sm text-mist-300">
        Когда кто-нибудь подтвердит помощь, с тебя спишется половина монет на тот момент. При балансе {coins} это {Math.ceil(coins / 2)} монет.
      </p>
      {vouchers > 0 && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={voucher} onChange={(event) => setVoucher(event.target.checked)} />
          Использовать месячное право на помощь без списания
        </label>
      )}
      <label className="block text-sm">
        Какая помощь нужна?
        <textarea required maxLength={500} className="mt-1 w-full rounded-lg border border-white/20 bg-ink-950 p-2" value={reason} onChange={(event) => setReason(event.target.value)} />
      </label>
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={send.isPending || !reason.trim()}>Попросить помощь</Button>
        <Button type="button" variant="ghost" disabled={send.isPending} onClick={() => setOpen(false)}>Закрыть</Button>
      </div>
    </form>
  )
}

export function HelpRequests({ profile, requests, manage = false }: {
  profile: Profile
  requests: HelpRequest[]
  manage?: boolean
}) {
  const accept = useAction<string, number>(acceptHelp)
  const close = useAction<{ id: string; refund: boolean }, null>(closeHelp)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const labels = { open: 'Ждёт помощника', accepted: 'Помощь подтверждена', closed: 'Запрос закрыт', refunded: 'Плата возвращена' }
  const openTask = (task: HelpRequest) => task.task_status === 'pending' || task.task_status === 'rejected'
  const items = manage ? requests : requests.filter((task) =>
    (openTask(task) && (task.status === 'open' || task.status === 'accepted')) || task.requester_id === profile.id,
  )

  async function run(action: () => Promise<unknown>, result: string) {
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(result)
    } catch (failure) {
      setError(prettyError(failure))
    }
  }

  if (!manage && items.length === 0) return null
  return (
    <section className="space-y-2">
      <SectionTitle>{manage ? 'Журнал Красной кнопки' : 'Кому нужна помощь'}</SectionTitle>
      {manage && items.length === 0 && <Empty>Запросов помощи пока нет.</Empty>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {message && <p role="status" className="text-sm text-accent">{message}</p>}
      {items.map((item) => (
        <Card key={item.assignment_id} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="break-words font-semibold">{item.title}</h3>
            <Badge tone={item.status === 'accepted' ? 'success' : 'muted'}>
              {item.status === 'open' && !openTask(item) ? 'Дело закрыто' : labels[item.status]}
            </Badge>
          </div>
          <p className="break-words text-sm text-mist-300">{item.requester_name}: {item.reason}</p>
          {item.helper_name && <p className="text-sm text-mist-300">Помогает {item.helper_name}</p>}
          {(manage || item.requester_id === profile.id) && item.balance_before !== null && (
            <p className="text-xs text-mist-500">
              {item.uses_voucher ? 'Использовано месячное право. ' : ''}
              Баланс при подтверждении: {item.balance_before} → {item.balance_after}. Списано {item.charged}.
            </p>
          )}
          {item.status === 'open' && openTask(item) && item.requester_id !== profile.id && !manage && (
            <Button disabled={accept.isPending} onClick={() => void run(async () => {
              await accept.mutateAsync(item.assignment_id)
              void playSound('help-confirm')
            }, 'Помощь подтверждена.')}>Я помогу</Button>
          )}
          {item.status === 'open' && (manage || item.requester_id === profile.id) && (
            <Button variant="ghost" disabled={close.isPending} onClick={() => void run(
              () => close.mutateAsync({ id: item.assignment_id, refund: false }), 'Запрос закрыт без списания.',
            )}>Закрыть запрос</Button>
          )}
          {manage && item.status === 'accepted' && item.task_status !== 'approved' && (
            <Button variant="ghost" disabled={close.isPending} onClick={() => void run(
              () => close.mutateAsync({ id: item.assignment_id, refund: true }), 'Возврат записан в журнал.',
            )}>Вернуть плату за помощь</Button>
          )}
        </Card>
      ))}
    </section>
  )
}

export function HelpHistory({ profile }: { profile: Profile }) {
  const board = useHelpBoard()
  if (board.isError) return <Empty>Не удалось загрузить журнал Красной кнопки.</Empty>
  return <HelpRequests profile={profile} requests={board.data?.requests ?? []} manage />
}
