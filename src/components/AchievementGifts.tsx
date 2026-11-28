import { useState, type FormEvent } from 'react'
import { actOnAchievementGift, prettyError, proposeAchievementGift } from '../lib/api'
import { playSound } from '../lib/audio'
import { useAchievementGifts, useAction, useLevels } from '../lib/queries'
import type { AchievementGift, GiftAction, GiftGoal, GiftProposal, Profile, RewardIllustration } from '../lib/types'
import { RewardArtwork, RewardArtworkPicker } from './RewardArtwork'
import { Badge, Button, Card, Empty, SectionTitle, Spinner } from './ui'

const field = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'
const goalLabels: Record<GiftGoal, string> = {
  level: 'Конкретный уровень',
  perfect_month: 'Идеальный месяц',
  perfect_year: 'Идеальный год',
}
const statusLabels: Record<AchievementGift['status'], string> = {
  pending: 'На рассмотрении',
  approved: 'Условие ещё не выполнено',
  rejected: 'Отклонён',
  claimed: 'Ожидает выдачи',
  delivered: 'Выдан',
}

function goalText(gift: AchievementGift) {
  if (gift.goal === 'level') return `Достичь уровня ${gift.level_idx}`
  if (!gift.period_start) return goalLabels[gift.goal]
  if (gift.goal === 'perfect_year') return `Идеальный год · ${gift.period_start.slice(0, 4)}`
  const date = new Date(`${gift.period_start}T00:00:00Z`)
  return `Идеальный месяц · ${date.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })}`
}

export default function AchievementGifts({ profile, manage = false }: { profile: Profile; manage?: boolean }) {
  const board = useAchievementGifts()
  const act = useAction<{ id: string; action: GiftAction }, string>(actOnAchievementGift)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const allGifts = board.data?.gifts ?? []
  const gifts = manage ? allGifts : allGifts.filter(
    (gift) => gift.proposer_id === profile.id || (gift.recipient_id === profile.id && gift.status !== 'pending' && gift.status !== 'rejected'),
  )

  async function update(id: string, action: GiftAction) {
    setError('')
    setNotice('')
    try {
      await act.mutateAsync({ id, action })
      if (action === 'claim') {
        void playSound('prize')
        setNotice('Подарок получен. Он появится у Папы в списке на выдачу.')
      }
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <section className="space-y-3">
      <SectionTitle>{manage ? 'Подарки на проверку и выдачу' : 'Подарки за достижения'}</SectionTitle>
      {!manage && <p className="text-sm text-mist-300">Предложи подарок другому участнику. Его можно получить за уровень, идеальный месяц или год.</p>}
      {board.data && !manage && <GiftForm profile={profile} members={board.data.members} onSaved={() => setNotice('Папа увидит предложение в админке.')} />}
      {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
      {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
      {board.isLoading && <Spinner />}
      {board.isError && <Empty>Не удалось загрузить подарки за достижения.</Empty>}
      {board.isSuccess && gifts.length === 0 && <Empty>Подарков за достижения пока нет.</Empty>}
      {gifts.map((gift) => {
        const ready = gift.status === 'approved' && gift.ready
        return (
          <Card key={gift.id} className="space-y-3">
            <div className="flex gap-3">
              <RewardArtwork illustration={gift.illustration} />
              <div className="min-w-0 space-y-1">
                <h3 className="break-words font-semibold">{gift.title}</h3>
                {gift.description && <p className="break-words text-sm text-mist-300">{gift.description}</p>}
                <p className="text-sm text-mist-300">{goalText(gift)}</p>
                <p className="text-xs text-mist-500">От {gift.proposer_name} · Для {gift.recipient_name}</p>
                <Badge tone={ready ? 'success' : 'muted'}>{ready ? 'Можно получить' : statusLabels[gift.status]}</Badge>
              </div>
            </div>
            {manage && gift.status === 'pending' && (
              <div className="flex flex-wrap gap-2">
                <Button disabled={act.isPending} onClick={() => void update(gift.id, 'approved')}>Одобрить предложение</Button>
                <Button variant="ghost" disabled={act.isPending} onClick={() => void update(gift.id, 'rejected')}>Отклонить</Button>
              </div>
            )}
            {manage && gift.status === 'claimed' && (
              <Button disabled={act.isPending} onClick={() => void update(gift.id, 'deliver')}>Отметить выдачу</Button>
            )}
            {!manage && profile.id === gift.recipient_id && ready && (
              <Button disabled={act.isPending} onClick={() => void update(gift.id, 'claim')}>Получить подарок</Button>
            )}
          </Card>
        )
      })}
    </section>
  )
}

function GiftForm({
  profile, members, onSaved,
}: {
  profile: Profile
  members: { id: string; display_name: string }[]
  onSaved: () => void
}) {
  const [open, setOpen] = useState(false)
  const [recipient, setRecipient] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [illustration, setIllustration] = useState<RewardIllustration>('chest')
  const [goal, setGoal] = useState<GiftGoal>('level')
  const [level, setLevel] = useState('')
  const [month, setMonth] = useState(profile.today.slice(0, 7))
  const [year, setYear] = useState(profile.today.slice(0, 4))
  const [error, setError] = useState('')
  const levels = useLevels()
  const propose = useAction<GiftProposal, string>(proposeAchievementGift)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const period = goal === 'perfect_month' ? `${month}-01` : goal === 'perfect_year' ? `${year}-01-01` : null
    if (propose.isPending || !title.trim() || !recipient) return
    if ((goal === 'level' && !level) ||
        (goal === 'perfect_month' && !/^\d{4}-\d{2}$/.test(month)) ||
        (goal === 'perfect_year' && !/^\d{4}$/.test(year))) {
      setError('Заполни условие для подарка.')
      return
    }
    setError('')
    try {
      await propose.mutateAsync({
        recipient_id: recipient, title: title.trim(), description: description.trim(),
        illustration, goal, level_idx: goal === 'level' ? Number(level) : null, period_start: period,
      })
      setTitle('')
      setDescription('')
      setOpen(false)
      onSaved()
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  if (members.length === 0) return null
  if (!open) return <Button variant="soft" onClick={() => setOpen(true)}>Предложить подарок</Button>

  return (
    <Card>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <label className="block text-sm">
          Кому подарок
          <select required className={field} value={recipient} onChange={(event) => setRecipient(event.target.value)}>
            <option value="">Выбери участника</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          Название подарка
          <input required maxLength={100} className={field} value={title} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="block text-sm">
          Описание
          <textarea maxLength={500} className={field} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <RewardArtworkPicker value={illustration} onChange={setIllustration} />
        <label className="block text-sm">
          За какое достижение
          <select className={field} value={goal} onChange={(event) => setGoal(event.target.value as GiftGoal)}>
            {(Object.keys(goalLabels) as GiftGoal[]).map((key) => <option key={key} value={key}>{goalLabels[key]}</option>)}
          </select>
        </label>
        {goal === 'level' && (
          <label className="block text-sm">
            Уровень
            <select required className={field} value={level} onChange={(event) => setLevel(event.target.value)}>
              <option value="">Выбери уровень</option>
              {levels.data?.map((item) => <option key={item.idx} value={item.idx}>{item.idx}. {item.name}</option>)}
            </select>
            {levels.isError && <span role="alert" className="text-amber-200">Не удалось загрузить уровни.</span>}
          </label>
        )}
        {goal === 'perfect_month' && (
          <label className="block text-sm">
            Месяц
            <input required type="month" className={field} value={month} onChange={(event) => setMonth(event.target.value)} />
            <span className="text-mist-500">Формат при ручном вводе: ГГГГ-ММ.</span>
          </label>
        )}
        {goal === 'perfect_year' && (
          <label className="block text-sm">
            Год
            <input required type="number" min={2000} max={9999} className={field} value={year} onChange={(event) => setYear(event.target.value)} />
          </label>
        )}
        {goal !== 'level' && (
          <p className="text-sm text-mist-300">
            {goal === 'perfect_month' ? 'В этом месяце нужно вовремя выполнить все обязательные дела из расписания.' : 'Нужно вовремя выполнить все обязательные дела в каждом из 12 месяцев.'}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={propose.isPending}>Отправить Папе</Button>
          <Button type="button" variant="ghost" disabled={propose.isPending} onClick={() => setOpen(false)}>Закрыть</Button>
        </div>
      </form>
    </Card>
  )
}
