import { Link } from 'react-router-dom'
import { dayLabel, plural } from '../lib/format'
import { REWARD_PERIODS } from '../lib/rewardPeriods'
import { ROUTE_THEMES, type RouteTheme } from '../lib/routeThemes'
import type { Reward, RewardPeriodProgress } from '../lib/types'
import { RewardArtwork } from './RewardArtwork'
import { ExpeditionFlag } from './LevelStyle'
import { RouteSceneMotion } from './RouteSceneMotion'
import type { LevelStyleSelection } from '../lib/levelStyle'
import { Card, ProgressBar } from './ui'

export function RouteArt({ theme, hero = false, style }: { theme: RouteTheme; hero?: boolean; style?: LevelStyleSelection }) {
  const art = ROUTE_THEMES[theme]
  const Frame = hero ? 'div' : 'span'
  return (
    <Frame className={hero ? 'winter-camp-scene' : 'route-art'} data-route-theme={theme} data-camp-style={style?.camp}>
      <span className="route-scene-panel">
        <img src={art.image} alt="" width="960" height="640" loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} />
        <RouteSceneMotion theme={theme} />
      </span>
      <span className="route-atmosphere" aria-hidden="true" />
      {style?.camp && <span className="camp-style-lights" aria-hidden="true" />}
      {style?.flag && <span className="camp-scene-flag"><ExpeditionFlag code={style.flag} /></span>}
      {hero && <div className="winter-camp-title">
        <p>Семейная экспедиция</p>
        <h1>{art.title}</h1>
      </div>}
    </Frame>
  )
}

export function WeekRoute({ week }: { week: RewardPeriodProgress }) {
  const target = Math.ceil(week.planned * week.ratio / 100)
  const remaining = Math.max(0, target - week.done)
  return (
    <Card className="camp-panel space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-semibold">Маршрут недели</h2>
        <span className="text-xs text-mist-300">{dayLabel(week.start)} — {dayLabel(week.end)}</span>
      </div>
      <div className="camp-route" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => <span key={i} data-lit={i < week.half_days} />)}
      </div>
      <p className="text-sm text-mist-100">Семья закрыла в срок {week.done} из {week.planned} ежедневных дел. Цель недели — {week.ratio}%.</p>
      {week.planned > 0 && (
        <p className="text-sm text-mist-300">{remaining > 0 ? `До цели по текущему плану — ещё ${remaining} ${plural(remaining, 'дело', 'дела', 'дел')}.` : 'Порог по текущему плану достигнут.'}</p>
      )}
      <dl className="grid grid-cols-2 gap-3 text-xs text-mist-300">
        <div><dt>Твой вклад</dt><dd className="text-base font-semibold text-mist-100">{week.personal_days} / {week.required_days} дней</dd></div>
        <div><dt>Дни с половиной плана</dt><dd className="text-base font-semibold text-mist-100">{week.half_days} / 5 дней</dd></div>
      </dl>
      {week.waiting > 0 && <p className="text-xs text-amber-200">На проверке: {week.waiting}</p>}
      <Link to="/rewards" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">Условия призов</Link>
    </Card>
  )
}

export function SavingsGoal({ reward, coins, period }: {
  reward: Reward; coins: number; period?: RewardPeriodProgress
}) {
  const missing = Math.max(0, reward.price_coins - coins)
  const periodLabel = REWARD_PERIODS.find(item => item.key === reward.period_type)?.label
  let availability = 'Можно выбрать сейчас'
  if (reward.period_type) {
    if (period?.used) availability = 'Приз за закрытый период уже выбран'
    else if (!period?.previous_period) availability = 'Выбор после первого полного периода'
    else if (!period.eligible) availability = period.waiting > 0 ? 'Период ждёт проверки дел' : 'Условия закрытого периода не выполнены'
    else if (missing > 0) availability = 'Условия периода выполнены'
  } else if (missing > 0) availability = 'Выбор, когда хватит монет'

  return (
    <Card className="camp-panel space-y-3">
      <h2 className="font-semibold">Коплю на…</h2>
      <div className="flex items-center gap-3">
        <div className="camp-goal-art"><RewardArtwork illustration={reward.illustration} /></div>
        <div className="min-w-0">
          <p className="break-words font-medium text-mist-100">{reward.title}</p>
          {periodLabel && <p className="text-xs text-mist-300">{periodLabel}</p>}
        </div>
      </div>
      {reward.price_coins > 0 && (
        <div role="progressbar" aria-label="Монеты на приз" aria-valuenow={Math.min(coins, reward.price_coins)} aria-valuemax={reward.price_coins}>
          <ProgressBar value={coins} max={reward.price_coins} />
        </div>
      )}
      <p className="text-sm text-mist-100">{missing > 0 ? `Осталось накопить ${missing} ${plural(missing, 'монету', 'монеты', 'монет')}` : reward.price_coins > 0 ? 'Монет хватает' : 'Этот приз без списания монет'}</p>
      <p className="text-xs text-mist-300">{availability}</p>
    </Card>
  )
}
