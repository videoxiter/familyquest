import { useState } from 'react'
import { Link } from 'react-router-dom'
import { prettyError } from '../lib/api'
import { claimCampDecor, useCampDecor, type CampDecorItem } from '../lib/campDecor'
import { useAction, useRouteBallot } from '../lib/queries'
import type { Profile } from '../lib/types'
import { CampDecorArt } from './CampDecorScene'
import { Button, Card } from './ui'

export function CampDecorShop({ profile, expanded }: { profile: Profile; expanded: boolean }) {
  const ballot = useRouteBallot(profile.id)
  const decor = useCampDecor(profile.id, ballot.data?.current_theme ?? 'winter')
  const claim = useAction(claimCampDecor)
  const [offer, setOffer] = useState<CampDecorItem | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function getItem(item: CampDecorItem) {
    if (claim.isPending) return
    setMessage('')
    setError('')
    try {
      await claim.mutateAsync(item.code)
      setOffer(null)
      setMessage(`«${item.title}» теперь в твоих предметах. Поставь его в лагере.`)
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  return (
    <Card>
      <details open={expanded}>
        <summary className="min-h-11 cursor-pointer py-2 text-lg font-semibold">Предметы для лагеря</summary>
        <div className="space-y-3">
          <p className="text-sm text-mist-300">Полученный предмет можно поставить на общей картинке рядом с твоей аватаркой. Опыт открывает предметы и остаётся у тебя.</p>
          {decor.isLoading && <p role="status" className="text-sm text-mist-300">Загружаем предметы…</p>}
          {decor.isError && <p role="alert" className="text-sm text-amber-200">
            Не удалось загрузить предметы. <button type="button" className="min-h-11 underline" onClick={() => void decor.refetch()}>Повторить</button>
          </p>}
          {decor.data && <ul className="camp-shop-list">
            {decor.data.catalog.map(item => {
              const owned = item.item_id !== null
              const missingXp = Math.max(0, item.xp_required - profile.xp_total)
              const missingCoins = Math.max(0, item.price_coins - profile.coins)
              return <li key={item.code} className="camp-shop-item">
                <div className="flex items-center gap-2">
                  <CampDecorArt code={item.code} />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold">{item.title}</p>
                    <p className="text-xs text-mist-300">{item.price_coins > 0
                      ? item.price_coins + ' 🪙'
                      : item.xp_required > 0 ? item.xp_required + ' опыта' : 'Бесплатно'}</p>
                  </div>
                </div>
                {owned ? <p className="text-xs text-accent">У тебя</p> : offer?.code === item.code ? (
                  <div className="flex flex-wrap gap-1">
                    <Button type="button" variant="soft" disabled={claim.isPending || missingCoins > 0}
                      onClick={() => void getItem(item)}>Списать {item.price_coins} 🪙</Button>
                    <Button type="button" variant="ghost" disabled={claim.isPending} onClick={() => setOffer(null)}>Отмена</Button>
                  </div>
                ) : (
                  <Button type="button" variant="soft" disabled={claim.isPending || missingXp > 0 || missingCoins > 0}
                    onClick={() => item.price_coins > 0 ? setOffer(item) : void getItem(item)}>
                    {missingXp > 0 ? `Ещё ${missingXp} опыта` : missingCoins > 0 ? `Не хватает ${missingCoins} 🪙` : item.price_coins > 0 ? 'Купить' : 'Получить'}
                  </Button>
                )}
              </li>
            })}
          </ul>}
          {message && <p role="status" className="text-sm text-accent">{message}</p>}
          {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
          <Link to="/expedition" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Открыть картинку лагеря</Link>
        </div>
      </details>
    </Card>
  )
}
