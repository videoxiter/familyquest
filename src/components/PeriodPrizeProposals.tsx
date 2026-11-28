import { useState, type FormEvent } from 'react'
import { decidePeriodPrize, prettyError, proposePeriodPrize } from '../lib/api'
import { useAction, usePeriodPrizeProposals } from '../lib/queries'
import { REWARD_PERIODS } from '../lib/rewardPeriods'
import type { PeriodPrizeProposal, RewardPeriod } from '../lib/types'
import { RewardArtwork, RewardArtworkPicker } from './RewardArtwork'
import { Badge, Button, Card, Empty, SectionTitle, Spinner } from './ui'

const initial: PeriodPrizeProposal = { title: '', description: '', period_type: 'week', illustration: 'chest' }
const input = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'
const labels = { pending: 'На рассмотрении', approved: 'Добавлен в каталог', rejected: 'Отклонён' }

export default function PeriodPrizeProposals({ manage = false }: { manage?: boolean }) {
  const list = usePeriodPrizeProposals()
  const propose = useAction<PeriodPrizeProposal, string>(proposePeriodPrize)
  const decide = useAction<{ id: string; approve: boolean }, string | null>(decidePeriodPrize)
  const [draft, setDraft] = useState<PeriodPrizeProposal | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft?.title.trim() || propose.isPending) return
    setError('')
    try {
      await propose.mutateAsync(draft)
      setDraft(null)
      setNotice('Предложение отправлено администратору.')
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  async function review(id: string, approve: boolean) {
    setError('')
    try {
      await decide.mutateAsync({ id, approve })
      setNotice(approve ? 'Приз добавлен в каталог.' : 'Предложение отклонено.')
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <section className="space-y-3">
      <SectionTitle>{manage ? 'Предложения в каталог' : 'Добавить приз в каталог'}</SectionTitle>
      {list.isLoading && <Spinner />}
      {list.isError && <Empty>Не удалось загрузить предложения.</Empty>}
      {!manage && list.data && !draft && <Button variant="soft" onClick={() => setDraft(initial)}>Предложить приз</Button>}
      {draft && (
        <Card>
          <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <label className="block text-sm">Название
              <input required maxLength={100} className={input} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
            </label>
            <label className="block text-sm">Описание
              <textarea maxLength={500} className={input} value={draft.description ?? ''} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
            </label>
            <label className="block text-sm">Период
              <select className={input} value={draft.period_type} onChange={(event) => setDraft({ ...draft, period_type: event.target.value as RewardPeriod })}>
                {REWARD_PERIODS.map((period) => <option key={period.key} value={period.key}>{period.label}</option>)}
              </select>
            </label>
            <RewardArtworkPicker periodIcons value={draft.illustration} onChange={(illustration) => setDraft({ ...draft, illustration })} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={propose.isPending}>Отправить предложение</Button>
              <Button type="button" variant="ghost" disabled={propose.isPending} onClick={() => setDraft(null)}>Закрыть</Button>
            </div>
          </form>
        </Card>
      )}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {manage && list.data?.length === 0 && <Empty>Предложений пока нет.</Empty>}
      {list.data?.map((entry) => (
        <Card key={entry.id} className="space-y-2">
          <div className="flex gap-3">
            <RewardArtwork illustration={entry.illustration} />
            <div className="min-w-0 space-y-1">
              <h3 className="break-words font-semibold">{entry.title}</h3>
              {entry.description && <p className="break-words text-sm">{entry.description}</p>}
              <p className="text-xs text-mist-500">{REWARD_PERIODS.find((period) => period.key === entry.period_type)?.label} · {entry.author}</p>
              <Badge tone={entry.status === 'approved' ? 'success' : 'muted'}>{labels[entry.status]}</Badge>
            </div>
          </div>
          {manage && entry.status === 'pending' && (
            <div className="flex flex-wrap gap-2">
              <Button disabled={decide.isPending} onClick={() => void review(entry.id, true)}>Добавить в каталог</Button>
              <Button variant="ghost" disabled={decide.isPending} onClick={() => void review(entry.id, false)}>Отклонить</Button>
            </div>
          )}
        </Card>
      ))}
    </section>
  )
}
