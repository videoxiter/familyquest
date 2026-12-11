import { useEffect, useState } from 'react'
import { useOutletContext, useSearchParams } from 'react-router-dom'
import { prettyError, redeemReward, rpc } from '../lib/api'
import { playSound } from '../lib/audio'
import { dayLabel } from '../lib/format'
import { useAction, useCamp, useRewards } from '../lib/queries'
import { REWARD_PERIODS } from '../lib/rewardPeriods'
import type { Profile, Reward, RewardPeriodProgress } from '../lib/types'
import { Art } from '../components/Art'
import { SavingsGoal } from '../components/Camp'
import { CampDecorShop } from '../components/CampDecorShop'
import AchievementGifts from '../components/AchievementGifts'
import PeriodPrizeProposals from '../components/PeriodPrizeProposals'
import { RewardArtwork } from '../components/RewardArtwork'
import { Badge, Button, Card, Empty, SectionTitle, Spinner } from '../components/ui'

const TIER_LABEL: Record<string, string> = {
  micro: 'маленький',
  medium: 'средний',
  global: 'большой',
}
const REDEMPTION_STATUS = {
  pending: 'Ожидает выдачи',
  approved: 'Ожидает выдачи',
  rejected: 'Отклонён',
  delivered: 'Выдан',
}

export default function Rewards() {
  const me = useOutletContext<Profile>()
  const [params] = useSearchParams()
  const bundle = useRewards()
  const camp = useCamp(me.id)
  const saveGoal = useAction((id: string | null) => rpc<null>('set_my_reward_goal', { p_reward: id }))
  const redeem = useAction<string, { redemption_id: string; coins_spent: number }>(redeemReward)
  const [flash, setFlash] = useState<string | null>(null)
  const [priceOrder, setPriceOrder] = useState<'asc' | 'desc'>('asc')
  const [selected, setSelected] = useState<Reward | null>(null)
  const [prizeReveal, setPrizeReveal] = useState<{ id: string; title: string; coins: number } | null>(null)

  useEffect(() => {
    if (!prizeReveal) return
    const timer = window.setTimeout(() => setPrizeReveal(null), 4200)
    return () => window.clearTimeout(timer)
  }, [prizeReveal])

  async function changeGoal(reward: Reward) {
    const removing = camp.data?.goal_id === reward.id
    try {
      await saveGoal.mutateAsync(removing ? null : reward.id)
      setFlash(removing ? 'Цель снята' : `Теперь копишь на «${reward.title}»`)
    } catch (e) {
      setFlash(prettyError(e))
    }
  }

  async function onRedeem(reward: Reward) {
    try {
      const result = await redeem.mutateAsync(reward.id)
      void playSound('prize')
      setSelected(null)
      setFlash(null)
      setPrizeReveal({ id: result.redemption_id, title: reward.title, coins: result.coins_spent })
    } catch (e) {
      setFlash(prettyError(e))
      window.setTimeout(() => setFlash(null), 4000)
    }
  }

  const items = bundle.data?.rewards ?? []
  const redemptions = bundle.data?.redemptions ?? []
  const periodProgress = bundle.data?.periods ?? []
  const goal = items.find(item => item.id === camp.data?.goal_id)
  const periodGroups = REWARD_PERIODS.filter(group => items.some(item => item.period_type === group.key))
  const groups = [{ key: null, label: 'Призы за монеты' }, ...periodGroups]

  return (
    <div className="space-y-5">
      <Card className="anim-fade-up">
        <div className="flex items-baseline justify-between">
          <span className="text-sm text-mist-500">В кошельке</span>
          <span className="text-2xl font-semibold text-accent">{me.coins} 🪙</span>
        </div>
        <p className="mt-1 text-xs text-mist-500">
          Монеты нельзя увести в минус: тратишь только то, что заработал.
        </p>
      </Card>

      <CampDecorShop profile={me} expanded={params.has('camp')} />

      {goal && <SavingsGoal key={goal.id} reward={goal} coins={me.coins} period={periodProgress.find(item => item.period === goal.period_type)} />}
      {camp.isError && <p className="text-sm text-mist-300">Не удалось загрузить цель накопления.</p>}

      <div className="reward-header-art">
        <Art src="./art/rewards.webp" alt="" className="size-full object-contain" />
        <span className="reward-header-glints" aria-hidden="true"><i /><i /><i /></span>
      </div>

      {flash && (
        <div role="status" className="animate-pop rounded-xl border border-accent/40 bg-accent-soft px-3 py-2 text-sm text-accent">
          {flash}
        </div>
      )}
      {prizeReveal && (
        <div key={prizeReveal.id} className="prize-receipt" role="status">
          <div className="prize-receipt-art">
            <RewardArtwork illustration="chest" reveal />
            <span className="task-award-sparks" aria-hidden="true"><i /><i /><i /></span>
          </div>
          <div className="min-w-0">
            <p className="break-words font-semibold text-amber-100">«{prizeReveal.title}»</p>
            <p className="text-sm text-mist-300">Ожидает выдачи · списано {prizeReveal.coins} 🪙</p>
          </div>
        </div>
      )}

      <section className="space-y-4">
        <label className="block text-sm">Порядок по цене
          <select className="mt-1 block min-h-11 w-full rounded-lg border border-white/15 bg-ink-950 px-2" value={priceOrder}
            onChange={event => setPriceOrder(event.target.value as typeof priceOrder)}>
            <option value="asc">Сначала дешевле</option>
            <option value="desc">Сначала дороже</option>
          </select>
        </label>
        {bundle.isLoading && (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        )}
        {bundle.isError && <Empty>Не удалось загрузить призы.</Empty>}
        {groups.map((group) => {
          const progress = periodProgress.find((period) => period.period === group.key)
          const rewards = items.filter((reward) => (reward.period_type ?? null) === group.key)
            .sort((a, b) => (priceOrder === 'asc' ? a.price_coins - b.price_coins : b.price_coins - a.price_coins)
              || a.title.localeCompare(b.title, 'ru'))
          return (
            <section key={group.key ?? 'legacy'} className="space-y-2">
              <SectionTitle>{group.label}</SectionTitle>
              {progress && <PeriodProgress item={progress} />}
              {rewards.length === 0 && bundle.isSuccess && <Empty>В этой категории пока нет доступных призов.</Empty>}
              {rewards.map((reward) => {
            const affordable = me.coins >= reward.price_coins
            const allowed = (!reward.period_type || progress?.eligible === true) && affordable
            return (
              <Card key={reward.id}>
                <div className="flex items-start justify-between gap-3">
                  <RewardArtwork illustration={reward.illustration} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium">{reward.title}</h3>
                      {!reward.period_type && <Badge tone="muted">{TIER_LABEL[reward.tier] ?? reward.tier}</Badge>}
                    </div>
                    {reward.description && (
                      <p className="mt-1 text-sm text-mist-500">{reward.description}</p>
                    )}
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-accent">
                    {reward.price_coins} 🪙
                  </span>
                </div>
                <Button
                  className="mt-3 w-full"
                  variant={allowed ? 'primary' : 'soft'}
                  disabled={!allowed || redeem.isPending}
                  onClick={() => setSelected(reward)}
                >
                  {progress?.used ? 'Выбор уже сделан' : reward.period_type && !progress?.eligible
                    ? (progress?.previous_period ? 'Условия периода не выполнены' : 'После первого полного периода')
                    : affordable ? (reward.period_type ? 'Выбрать приз' : 'Обменять') : `Не хватает ${reward.price_coins - me.coins} 🪙`}
                </Button>
                {camp.isSuccess && (
                  <Button
                    className="mt-1 w-full"
                    variant="ghost"
                    aria-label={camp.data?.goal_id === reward.id ? `Снять цель: ${reward.title}` : `Коплю на приз: ${reward.title}`}
                    disabled={saveGoal.isPending || camp.isFetching}
                    onClick={() => void changeGoal(reward)}
                  >
                    {camp.data?.goal_id === reward.id ? 'Снять цель' : 'Коплю на этот приз'}
                  </Button>
                )}
                {reward.period_type && !progress?.eligible && !progress?.used && !affordable && (
                  <p className="mt-1.5 text-center text-xs text-mist-300">Также не хватает {reward.price_coins - me.coins} 🪙</p>
                )}
                {selected?.id === reward.id && (
                  <div className="mt-3 space-y-2">
                    <p className="text-sm text-mist-300">
                      Списать {reward.price_coins} монет? После выбора останется {Math.max(0, me.coins - reward.price_coins)}.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={redeem.isPending || !allowed} onClick={() => void onRedeem(reward)}>Подтвердить выбор</Button>
                      <Button variant="ghost" disabled={redeem.isPending} onClick={() => setSelected(null)}>Закрыть</Button>
                    </div>
                  </div>
                )}
              </Card>
            )
              })}
            </section>
          )
        })}
      </section>

      {redemptions.length > 0 && (
        <section>
          <SectionTitle>Мои обмены</SectionTitle>
          <div className="space-y-1.5">
            {redemptions.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2 text-sm"
              >
                <RewardArtwork illustration={item.illustration} />
                <div className="min-w-0 flex-1">
                  <div className="break-words">{item.title}</div>
                  <div className="text-xs text-mist-500">{REDEMPTION_STATUS[item.status]}</div>
                    {item.gift_direction && <div className="text-xs text-accent">{item.gift_direction === 'in' ? 'Подарок от ' : 'Передан участнику '}{item.gift_name}</div>}
                  {item.reward_special && ['waiver', 'help'].includes(item.reward_special) && (
                    <div className="text-xs text-accent">{item.used_at ? 'Право использовано' : 'Право в запасе'}</div>
                  )}
                </div>
                <span className="shrink-0 text-xs text-mist-500">{item.gift_direction === 'in' ? '🎁' : item.coins_spent + ' 🪙'}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <PeriodPrizeProposals />
      <AchievementGifts profile={me} />
    </div>
  )
}

function PeriodProgress({ item }: { item: RewardPeriodProgress }) {
  return (
    <Card className="space-y-1">
      {item.previous_period ? (
        <>
          <p className="text-sm font-medium">{dayLabel(item.start)} — {dayLabel(item.end)}</p>
          <p className="text-sm text-mist-300">
            Семья: {item.done} из {item.planned} дел · Нужно {item.ratio}%
          </p>
          <p className="text-sm text-mist-300">Твой вклад: {item.personal_days} из {item.required_days} дней</p>
          {item.period === 'week' && <p className="text-sm text-mist-300">Дней с половиной плана: {item.half_days} из 5</p>}
          {item.waiting > 0 && <p className="text-sm text-amber-200">Ждём проверки: {item.waiting}</p>}
        </>
      ) : <p className="text-sm text-mist-300">Первый полный период ещё не закончился.</p>}
    </Card>
  )
}
