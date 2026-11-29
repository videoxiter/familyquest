import { Link, useOutletContext } from 'react-router-dom'
import { FrameProgress, LevelList } from '../components/LevelProgress'
import { Card } from '../components/ui'
import { useLevels } from '../lib/queries'
import type { Profile } from '../lib/types'

export default function Levels() {
  const me = useOutletContext<Profile>()
  const catalog = useLevels()

  return (
    <div className="space-y-4">
      <Link to="/progress" className="inline-block text-sm text-accent underline">← Мой прогресс</Link>
      <h1 className="text-2xl font-bold">Уровни экспедиции</h1>
      {catalog.error && <p role="alert" className="text-sm text-amber-200">Не удалось загрузить уровни.</p>}
      {catalog.isLoading && <p role="status">Загрузка…</p>}
      {catalog.data && <>
        <FrameProgress catalog={catalog.data} xp={me.xp_total} />
        <Card><p className="text-sm text-mist-300">За каждый уровень открывается знак. На 5, 10, 15, 20 и 25 уровнях появляется новая рамка в профиле.</p></Card>
        <LevelList catalog={catalog.data} xp={me.xp_total} />
      </>}
    </div>
  )
}
