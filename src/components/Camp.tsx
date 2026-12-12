import type { ReactNode } from 'react'
import { Sky, Trail } from './Adventure'
import { Link } from 'react-router-dom'
import { dayLabel, plural } from '../lib/format'
import { REWARD_PERIODS } from '../lib/rewardPeriods'
import { ROUTE_THEMES, type RouteTheme } from '../lib/routeThemes'
import type { CampMonth, Reward, RewardPeriodProgress } from '../lib/types'
import { RewardArtwork } from './RewardArtwork'
import { ExpeditionFlag } from './LevelStyle'
import { RouteSceneMotion } from './RouteSceneMotion'
import type { LevelStyleSelection } from '../lib/levelStyle'
import { Card, ProgressBar } from './ui'

export function RouteArt({ theme, hero = false, entrance = false, showTitle = true, style, children }: {
  theme: RouteTheme; hero?: boolean; entrance?: boolean; showTitle?: boolean; style?: LevelStyleSelection; children?: ReactNode
}) {
  const art = ROUTE_THEMES[theme]
  const Frame = hero ? 'div' : 'span'
  return (
    <Frame className={hero ? 'winter-camp-scene' : 'route-art'} data-route-theme={theme} data-camp-style={style?.camp}>
      <span className="route-scene-panel">
        <img src={art.image} alt="" width="960" height="640" loading={hero ? 'eager' : 'lazy'} fetchPriority={hero ? 'high' : 'auto'} />
        <RouteSceneMotion theme={theme} />
      </span>
      {hero && <Sky theme={theme} />}
      <span className="route-atmosphere" aria-hidden="true" />
      {style?.camp && <span className="camp-style-lights" aria-hidden="true" />}
      {style?.flag && <span className="camp-scene-flag"><ExpeditionFlag code={style.flag} /></span>}
      {hero && showTitle && <div className="winter-camp-title">
        <p>Семейная экспедиция</p>
        <h1>{art.title}</h1>
        {entrance && <span className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-amber-100 group-hover:underline">
          Войти в экспедицию <span aria-hidden="true">→</span>
        </span>}
      </div>}
      {children}
    </Frame>
  )
}

export function MonthRoute({ month, theme }: { month: CampMonth; theme: RouteTheme }) {
  const remaining = Math.max(0, month.target - month.done)
  return (
    <Card className="camp-panel space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-semibold">Маршрут месяца</h2>
        <span className="text-xs text-mist-300">{dayLabel(month.start)} — {dayLabel(month.end)}</span>
      </div>
      <Trail done={month.done} theme={theme} />
      <div role="progressbar" aria-label="Семейные дела для открытки" aria-valuenow={Math.min(month.done, month.target)} aria-valuemax={month.target}>
        <ProgressBar value={month.done} max={month.target} />
      </div>
      <p className="text-sm text-mist-100">К открытке · {month.done} из {month.target} ежедневных дел.</p>
      <p className="text-sm text-mist-300">{remaining > 0
        ? `Осталось ${remaining} ${plural(remaining, 'дело', 'дела', 'дел')}. Открытка появится после окончания месяца.`
        : 'Цель достигнута. Открытка появится после окончания месяца.'}</p>
      <p className="text-sm text-mist-300">Личная цель · {month.personal_days} из {month.personal_target} дней участия</p>
      {month.waiting > 0 && <p className="text-xs text-amber-200">На проверке {month.waiting}</p>}
      <Link to="/album" className="inline-flex min-h-11 items-center text-sm font-medium text-accent hover:underline">Открыть альбом</Link>
    </Card>
  )
}

export function SavingsGoal({ reward, coins, period }: {
  reward: Reward; coins: number; period?: RewardPeriodProgress
}) {
  const missing = Math.max(0, reward.price_coins - coins)
  const percent = reward.price_coins > 0 ? Math.min(100, Math.floor(100 * coins / reward.price_coins)) : 0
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
      <h2 className="font-semibold">Моя копилка</h2>
      {reward.price_coins > 0 && <div className="piggy" key={coins}>
        <span className="jar" aria-hidden="true"><i style={{ height: percent + '%' }} /><b>★</b></span>
        <div><strong className="text-xl">{percent}%</strong>
          <p>{coins} из {reward.price_coins} монет</p>
          {missing === 0 && <p className="goal-party">✨ Цель накоплений достигнута!</p>}
        </div>
      </div>}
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
