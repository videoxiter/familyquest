import { useState } from 'react'
import { Link } from 'react-router-dom'
import { prettyError } from '../lib/api'
import { claimCampDecor, useCampDecor, type CampDecorItem } from '../lib/campDecor'
import { useAction, useRouteBallot } from '../lib/queries'
import type { Profile } from '../lib/types'
import { CampDecorArt } from './CampDecorScene'
import { CampDecorProgress } from './CampDecorProgress'
import { Button, Card } from './ui'

export function CampDecorShop({ profile, expanded }: { profile: Profile; expanded: boolean }) {
  const ballot = useRouteBallot(profile.id)
  const decor = useCampDecor(profile.id, ballot.data?.current_theme ?? 'winter')
  const claim = useAction(claimCampDecor)
  const progress = decor.data
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function getItem(item: CampDecorItem) {
    if (!progress || claim.isPending) return
    setMessage('')
    setError('')
    try {
      await claim.mutateAsync({ month: progress.month_start, milestone: item.milestone })
      setMessage(`«${item.title}» теперь в твоих предметах. Поставь его в лагере.`)
    } catch (reason) {
      setError(prettyError(reason))
      void decor.refetch()
    }
  }

  return (
    <Card>
      <details open={expanded}>
        <summary className="min-h-11 cursor-pointer py-2 text-lg font-semibold">Предметы для лагеря</summary>
        <div className="space-y-3">
          <p className="text-sm text-mist-300">Опыт с начала месяца открывает награды и остаётся у тебя. В новом месяце счётчик начинается заново, полученные предметы сохраняются. Бонус действует, пока предмет стоит в лагере и идёт месяц, когда он заработан.</p>
          {decor.isLoading && <p role="status" className="text-sm text-mist-300">Загружаем предметы…</p>}
          {decor.isError && <p role="alert" className="text-sm text-amber-200">
            Не удалось загрузить предметы. <button type="button" className="min-h-11 underline" onClick={() => void decor.refetch()}>Повторить</button>
          </p>}
          {progress && <>
            <CampDecorProgress progress={progress} />
            <ul className="camp-shop-list">
              {progress.catalog.map(item => {
                const missingXp = Math.max(0, item.xp_required - progress.earned_xp)
                return <li key={item.milestone} className="camp-shop-item">
                  <div className="flex items-center gap-2">
                    <CampDecorArt code={item.code} />
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold">{item.title}</p>
                      <p className="text-xs text-mist-300">За {item.xp_required} опыта в этом месяце</p>
                      <p className="text-xs text-accent">{item.effect}</p>
                    </div>
                  </div>
                  {missingXp > 0 ? <p className="text-xs text-mist-300">Ещё {missingXp} опыта</p> : (
                    <Button type="button" variant="soft" disabled={claim.isPending}
                      onClick={() => void getItem(item)}>Получить</Button>
                  )}
                </li>
              })}
            </ul>
          </>}
          {message && <p role="status" className="text-sm text-accent">{message}</p>}
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Открыть картинку лагеря</Link>
        </div>
      </details>
    </Card>
  )
}
