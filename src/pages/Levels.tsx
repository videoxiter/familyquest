import { Link, useOutletContext } from 'react-router-dom'
import { FrameProgress, LevelList } from '../components/LevelProgress'
import { LevelWardrobe } from '../components/LevelStyle'
import { Card } from '../components/ui'
import { useAchievements, useLevels, useLevelStyle } from '../lib/queries'
import type { Profile } from '../lib/types'

export default function Levels() {
  const me = useOutletContext<Profile>()
  const catalog = useLevels()
  const achievements = useAchievements(me.id)
  const style = useLevelStyle(me.id)

  return (
    <div className="space-y-4">
      <Link to="/progress" className="inline-block text-sm text-accent underline">← Мой прогресс</Link>
      <h1 className="text-2xl font-bold">Уровни экспедиции</h1>
      <Link to="/progress/history" className="inline-block text-sm text-accent underline">История прогресса</Link>
      {catalog.error && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить уровни.</p>}
      {catalog.isLoading && <p role="status">Загрузка…</p>}
      {catalog.data && <FrameProgress catalog={catalog.data} xp={me.xp_total} frame={style.data?.selected.frame} />}
      {style.isLoading && <p role="status" className="text-sm text-mist-300">Загружаем оформление…</p>}
      {style.isError && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить оформление. <button className="min-h-11 underline" onClick={() => void style.refetch()}>Повторить</button></p>}
      {style.data && <LevelWardrobe profile={me} style={style.data} />}
      <Card>
        <details>
          <summary className="min-h-10 cursor-pointer py-2 font-semibold">Как получить значки</summary>
          <p className="text-sm text-mist-300">
            Подтверждённое совместное дело засчитывается каждому, кто завершил свою часть.
          </p>
          {achievements.isLoading && <p role="status" className="mt-2 text-sm">Загружаем значки…</p>}
          {achievements.isError && <p role="alert" className="mt-2 text-sm text-amber-200">Не удалось загрузить значки.</p>}
          <ul className="mt-3 space-y-3">
            {achievements.data?.all.map((badge) => {
              const mine = achievements.data?.mine.find((item) => item.code === badge.code)
              const goal = badge.rule?.n ?? 1
              return (
                <li key={badge.code} className="flex items-start gap-3 border-t border-white/10 pt-3">
                  <span aria-hidden="true" className="shrink-0 text-xl">{badge.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{badge.title}</p>
                    <p className="text-sm text-mist-300">{badge.description}</p>
                  </div>
                  <span className={'shrink-0 text-xs ' + (mine?.unlocked_at ? 'text-accent' : 'text-mist-300')}>
                    {mine?.unlocked_at ? 'Открыт' : `${Math.min(mine?.progress ?? 0, goal)} из ${goal}`}
                  </span>
                </li>
              )
            })}
          </ul>
        </details>
      </Card>
      {catalog.data && <>
        <h2 className="text-xl font-semibold">Карта уровней</h2>
        <LevelList catalog={catalog.data} xp={me.xp_total} rewards={style.data?.catalog ?? []} />
      </>}
    </div>
  )
}
