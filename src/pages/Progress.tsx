import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { signOut } from '../lib/api'
import { SoundSettings } from '../components/SoundSettings'
import { ExpeditionFlag } from '../components/LevelStyle'
import { frameStyle } from '../components/LevelEmblem'
import {
  currentSubscription,
  disablePush,
  enablePush,
  pushConfigured,
  pushSupported,
  sendTestPush,
} from '../lib/push'
import { useAchievements, useLevelStyle, useRewards } from '../lib/queries'
import type { Profile } from '../lib/types'
import { Avatar, Badge, Button, Card, ProgressBar, SectionTitle, Spinner } from '../components/ui'

export default function Progress() {
  const me = useOutletContext<Profile>()
  const achievements = useAchievements(me.id)
  const style = useLevelStyle(me.id)
  const prizes = useRewards()
  const affordablePrizes = prizes.data?.rewards.filter(reward => reward.price_coins > 0 && reward.price_coins <= me.coins
    && (!reward.period_type || prizes.data?.periods?.some(period => period.period === reward.period_type && period.eligible))) ?? []

  const [pushOn, setPushOn] = useState<boolean | null>(null)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushNote, setPushNote] = useState<string | null>(null)

  useEffect(() => {
    void currentSubscription().then((subscription) => setPushOn(Boolean(subscription)))
  }, [])

  async function togglePush(enable: boolean) {
    setPushBusy(true)
    try {
      const result = enable ? await enablePush() : await disablePush()
      setPushNote(result.message)
      if (result.ok) setPushOn(enable)
    } catch (e) {
      setPushNote(e instanceof Error ? e.message : String(e))
    } finally {
      setPushBusy(false)
    }
  }

  const nextThreshold = me.next_level?.threshold ?? me.level.threshold
  const span = Math.max(1, nextThreshold - me.level.threshold)

  const mineMap = new Map(
    (achievements.data?.mine ?? []).map((item) => [item.code, item] as const),
  )

  const badges = (achievements.data?.all ?? [])
    .map((achievement) => {
      const mine = mineMap.get(achievement.code)
      return {
        ...achievement,
        unlocked: Boolean(mine?.unlocked_at),
        progress: mine?.progress ?? 0,
      }
    })
    .filter((achievement) => !achievement.hidden || achievement.unlocked)
    .sort((a, b) => Number(b.unlocked) - Number(a.unlocked))

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Мой прогресс</h1>
      <Link className="flex min-h-11 items-center rounded-xl bg-accent-soft p-3 text-accent" to="/pals">🐾 Мой зверёк и способности →</Link>
      <Link className="inline-flex min-h-11 items-center text-accent" to="/pulse">Активность и медали →</Link>
      <Card className={frameStyle(me.level.idx)} data-profile-frame={style.data?.selected.frame}>
        <div className="flex items-center gap-3">
          <Avatar emoji={me.emoji} color={me.color} src={me.avatar_url} size="lg" />
          <div className="min-w-0">
            <div className="text-lg font-semibold">{me.display_name}</div>
            <div className="text-sm text-mist-500">
              {me.role === 'admin' ? 'родитель' : 'участник'}
              {me.age !== null ? ` · ${me.age} лет` : ''}
            </div>
          </div>
          <ExpeditionFlag code={style.data?.selected.flag} />
        </div>

        <Link to="/levels" className="mt-4 block rounded-lg focus-visible:outline focus-visible:outline-accent">
          <div className="mb-1.5 flex items-baseline justify-between text-sm">
            <span className="font-medium text-accent">
              {me.level.name} · {me.level.idx} ур.
            </span>
            <span className="text-mist-500">
              {me.next_level
                ? `${me.xp_total} / ${me.next_level.threshold} опыта`
                : `${me.xp_total} опыта`}
            </span>
          </div>
          <ProgressBar value={me.xp_total - me.level.threshold} max={span} />
          {me.next_level && (
            <p className="mt-1.5 text-xs text-mist-500">
              до «{me.next_level.name}» — {me.next_level.threshold - me.xp_total} опыта
            </p>
          )}
        </Link>

        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Stat label="монеты" value={`${me.coins} 🪙`} />
          <Stat label="серия" value={`${me.streak} 🔥`} />
          <Stat label="лучшая" value={`${me.streak_best}`} />
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Link to="/levels" className="flex min-h-11 items-center justify-center rounded-lg bg-accent-soft px-2 py-2 text-center text-sm font-semibold text-accent hover:underline">Карта уровней</Link>
          <Link to="/progress/history" className="flex min-h-11 items-center justify-center rounded-lg bg-white/10 px-2 py-2 text-center text-sm font-semibold hover:underline">История прогресса</Link>
        </div>
      </Card>

      <Card className="space-y-2">
        <h2 className="text-lg font-semibold">На эти призы уже хватает монет</h2>
        {prizes.isLoading && <p role="status" className="text-sm text-mist-300">Загружаем призы…</p>}
        {prizes.isError && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить призы.</p>}
        {prizes.isSuccess && affordablePrizes.length === 0 && <p className="text-sm text-mist-300">Доступные по балансу призы появятся здесь.</p>}
        {affordablePrizes.length > 0 && <ul className="divide-y divide-white/10">
          {affordablePrizes.map(reward => <li key={reward.id} className="flex justify-between gap-3 py-2 text-sm">
            <span className="min-w-0 break-words">{reward.title}</span>
            <span className="shrink-0 text-accent">{reward.price_coins} 🪙</span>
          </li>)}
        </ul>}
        <Link to="/rewards" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Открыть призы</Link>
      </Card>

      <section>
        <SectionTitle>Значки</SectionTitle>
        {achievements.isLoading && (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {badges.map((badge) => (
            <Card
              key={badge.code}
              className={badge.unlocked ? 'border-accent/30 bg-accent-soft/40' : 'opacity-60'}
            >
              <div className="flex items-start gap-2">
                <span className="text-2xl">{badge.unlocked ? badge.icon : '🔒'}</span>
                <div className="min-w-0">
                  <div className="text-sm font-medium leading-tight">{badge.title}</div>
                  <div className="mt-0.5 text-xs text-mist-500">
                    {badge.unlocked ? badge.description : `прогресс: ${badge.progress}`}
                  </div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      <SoundSettings login={me.login} />

      <section>
        <SectionTitle>Уведомления</SectionTitle>
        <Card className="space-y-3">
          <p className="text-xs text-mist-500">
            Напоминание за час до дедлайна. На Android работает прямо в браузере, на iPhone —
            только если приложение добавлено на экран «Домой».
          </p>

          <div className="flex gap-2">
            <Button
              className="flex-1"
              disabled={pushBusy || pushOn === true || !pushConfigured || !pushSupported()}
              onClick={() => void togglePush(true)}
            >
              {pushOn ? 'Включены' : 'Включить'}
            </Button>
            <Button
              variant="ghost"
              className="flex-1"
              disabled={pushBusy || pushOn !== true}
              onClick={() => void togglePush(false)}
            >
              Выключить
            </Button>
          </div>

          {me.role === 'admin' && pushOn && (
            <button
              type="button"
              className="text-xs text-accent underline-offset-4 hover:underline"
              onClick={() => {
                setPushBusy(true)
                void sendTestPush()
                  .then((result) => setPushNote(result.message))
                  .finally(() => setPushBusy(false))
              }}
            >
              Отправить тестовое уведомление
            </button>
          )}

          {pushNote && <p className="text-xs text-accent">{pushNote}</p>}
          {!pushConfigured && (
            <p className="text-xs text-mist-500">
              На этой сборке нет публичного ключа — уведомления недоступны.
            </p>
          )}
        </Card>
      </section>

      <div className="pt-2">
        <Button variant="ghost" className="w-full" onClick={() => void signOut()}>
          Выйти из аккаунта
        </Button>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-2 py-2">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-mist-500">{label}</div>
    </div>
  )
}

// Используется в админке: badge-хелпер оставлен здесь, чтобы не дублировать стили.
export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { tone: 'default' | 'muted' | 'accent' | 'success'; text: string }> = {
    pending: { tone: 'default', text: 'в работе' },
    submitted: { tone: 'accent', text: 'на проверке' },
    approved: { tone: 'success', text: 'закрыто' },
    rejected: { tone: 'muted', text: 'возвращено' },
    missed: { tone: 'muted', text: 'срок истёк' },
    skipped: { tone: 'muted', text: 'пропущено' },
    cancelled: { tone: 'muted', text: 'отменено' },
  }
  const item = map[status] ?? { tone: 'default' as const, text: status }
  return <Badge tone={item.tone}>{item.text}</Badge>
}
