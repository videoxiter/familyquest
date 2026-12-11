import { useState, type FormEvent } from 'react'
import AchievementGifts from '../components/AchievementGifts'
import PeriodPrizeProposals from '../components/PeriodPrizeProposals'
import { RewardArtwork, RewardArtworkPicker } from '../components/RewardArtwork'
import { Badge, Button, Card, Empty, SectionTitle, Spinner } from '../components/ui'
import { deliverRedemption, prettyError, saveReward } from '../lib/api'
import { playSound } from '../lib/audio'
import { useAction, useAdminRewards } from '../lib/queries'
import { REWARD_PERIODS } from '../lib/rewardPeriods'
import type { AdminMember, Profile, RewardEditor, RewardPeriod, RewardSpecial } from '../lib/types'

const emptyReward: RewardEditor = {
  id: '', title: '', description: '', tier: 'micro', price_coins: 65, stock: null, illustration: 'chest', active: true, period_type: null,
}
const field = 'mt-1 w-full rounded-xl border border-white/20 bg-ink-950 px-3 py-2.5 text-base'

export default function AdminRewards({ profile, members }: { profile: Profile; members: AdminMember[] }) {
  const catalog = useAdminRewards()
  const deliver = useAction<string, null>(deliverRedemption)
  const [draft, setDraft] = useState<RewardEditor | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function markDelivered(id: string) {
    setError('')
    setNotice('')
    try {
      await deliver.mutateAsync(id)
      void playSound('deliver')
      setNotice('Приз отмечен как выданный.')
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <SectionTitle>Каталог призов за монеты</SectionTitle>
        {catalog.isLoading && <Spinner />}
        {catalog.isError && <Empty>Не удалось загрузить каталог призов.</Empty>}
        {catalog.data && !draft && <Button variant="soft" onClick={() => setDraft(emptyReward)}>Добавить приз</Button>}
        {draft && <RewardForm key={draft.id || 'new'} source={draft} members={members} onClose={() => setDraft(null)} onSaved={() => {
          void playSound('save')
          setDraft(null)
          setNotice('Приз сохранён.')
        }} />}
        {catalog.data?.catalog.map((reward) => (
          <Card key={reward.id} className="flex flex-wrap items-center gap-3">
            <RewardArtwork illustration={reward.illustration} />
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="break-words font-semibold">{reward.title}</h3>
              <p className="text-xs text-mist-500">{REWARD_PERIODS.find((period) => period.key === reward.period_type)?.label ?? 'Прежний каталог'}</p>
              <p className="text-sm text-mist-300">{reward.price_coins} монет · {reward.stock === null ? 'Без ограничения' : `Осталось: ${reward.stock}`}</p>
              {!reward.active && <Badge tone="muted">Скрыт</Badge>}
            </div>
            <Button variant="ghost" disabled={Boolean(draft)} onClick={() => setDraft(reward)}>Изменить</Button>
          </Card>
        ))}
      </section>
      <section className="space-y-3">
        <SectionTitle>Обменянные призы к выдаче</SectionTitle>
        {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        {catalog.data?.pending.length === 0 && <Empty>Все обменянные призы выданы.</Empty>}
        {catalog.data?.pending.map((item) => (
          <Card key={item.id} className="space-y-2">
            <h3 className="break-words font-semibold">{item.title}</h3>
            <p className="text-sm text-mist-300">{item.display_name} · {item.coins_spent} монет</p>
            <Button disabled={deliver.isPending} onClick={() => void markDelivered(item.id)}>
              {item.reward_special === 'help' ? 'Отметить выполненный заказ' : 'Отметить выдачу'}
            </Button>
          </Card>
        ))}
      </section>
      <PeriodPrizeProposals manage />
      <AchievementGifts profile={profile} manage />
    </div>
  )
}

function RewardForm({
  source, members, onSaved, onClose,
}: { source: RewardEditor; members: AdminMember[]; onSaved: () => void; onClose: () => void }) {
  const [reward, setReward] = useState(source)
  const [error, setError] = useState('')
  const save = useAction<RewardEditor & { updateStock: boolean }, string>(saveReward)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!reward.title.trim() || save.isPending) return
    setError('')
    try {
      await save.mutateAsync({ ...reward, title: reward.title.trim(), updateStock: reward.stock !== source.stock })
      onSaved()
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <Card>
      <form className="space-y-3" onSubmit={(event) => void submit(event)}>
        <h3 className="font-semibold">{reward.id ? 'Изменить приз' : 'Новый приз'}</h3>
        <label className="block text-sm">
          Название приза
          <input required maxLength={100} className={field} value={reward.title} onChange={(event) => setReward({ ...reward, title: event.target.value })} />
        </label>
        <label className="block text-sm">
          Описание
          <textarea maxLength={500} className={field} value={reward.description ?? ''} onChange={(event) => setReward({ ...reward, description: event.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm">
            Цена в монетах
            <input required type="number" min={0} max={100000} className={field} value={reward.price_coins} onChange={(event) => setReward({ ...reward, price_coins: Number(event.target.value) })} />
          </label>
          <label className="block text-sm">
            Остаток
            <input type="number" min={0} className={field} placeholder="Без ограничения" value={reward.stock ?? ''} onChange={(event) => setReward({ ...reward, stock: event.target.value ? Number(event.target.value) : null })} />
          </label>
        </div>
        <label className="block text-sm">
          Период
          <select className={field} value={reward.period_type ?? ''} onChange={(event) => {
            const period = REWARD_PERIODS.find((item) => item.key === (event.target.value as RewardPeriod))
            if (!period) {
              setReward({ ...reward, period_type: null,
                special: reward.special === 'waiver' || reward.special === 'help' ? null : reward.special })
              return
            }
            setReward({
              ...reward, period_type: period.key, price_coins: period.price,
              tier: period.key === 'week' ? 'micro' : period.key === 'month' ? 'medium' : 'global',
              special: period.key !== 'month' && (reward.special === 'waiver' || reward.special === 'help') ? null : reward.special,
            })
          }}>
            <option value="">За монеты без периода</option>
            {REWARD_PERIODS.map((period) => <option key={period.key} value={period.key}>{period.label}</option>)}
          </select>
        </label>
        <label className="block text-sm">
          Особое условие
          <select className={field} value={reward.special ?? ''} onChange={(event) => {
            const special = (event.target.value || null) as RewardSpecial | null
            setReward({
              ...reward, special, price_coins: special === 'waiver' ? 0 : reward.price_coins,
              audience_member: special === 'school' ? members.find((member) => member.login === 'alyosha')?.id ?? null : reward.audience_member,
            })
          }}>
            <option value="">Обычный приз</option>
            <option value="adult">Только для взрослых</option>
            <option value="school">Школьный приз для Лёши</option>
            {reward.period_type === 'month' && <option value="waiver">Освобождение от задачи</option>}
            {reward.period_type === 'month' && <option value="help">Одно право на помощь</option>}
          </select>
        </label>
        <label className="block text-sm">
          Кому доступен
          <select className={field} disabled={reward.special === 'school'} value={reward.audience_member ?? ''} onChange={(event) => setReward({ ...reward, audience_member: event.target.value || null })}>
            <option value="">Всей семье</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
          </select>
        </label>
        <RewardArtworkPicker periodIcons value={reward.illustration ?? 'chest'} onChange={(illustration) => setReward({ ...reward, illustration })} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={reward.active} onChange={(event) => setReward({ ...reward, active: event.target.checked })} />
          Показывать в каталоге
        </label>
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={save.isPending || !reward.title.trim()}>Сохранить приз</Button>
          <Button variant="ghost" type="button" disabled={save.isPending} onClick={onClose}>Закрыть</Button>
        </div>
      </form>
    </Card>
  )
}
