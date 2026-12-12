import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { prettyError } from '../lib/api'
import { campMonthName, claimCampDecor, placeCampDecor, useCampDecor, type CampDecorCode, type CampDecorItem, type CampDecorPlacement, type CampPosition, type OwnedCampDecor } from '../lib/campDecor'
import type { LevelStyleSelection } from '../lib/levelStyle'
import { useAction } from '../lib/queries'
import { ROUTE_THEMES, type RouteTheme } from '../lib/routeThemes'
import type { Profile } from '../lib/types'
import { RouteArt } from './Camp'
import { CampDecorProgress } from './CampDecorProgress'
import { Button } from './ui'
import '../camp-decor.css'

const spriteOrder: CampDecorCode[] = ['pennant', 'lantern', 'chest', 'tent', 'fire', 'beacon']
const sceneSpots = Array.from({ length: 15 }, (_, index) => ({
  x: 10 + (index % 5) * 20,
  y: 23 + Math.floor(index / 5) * 26,
}))

function positionStyle({ x, y }: CampPosition) {
  return { left: x + '%', top: y + '%' }
}

export function CampDecorArt({ code }: { code: CampDecorCode }) {
  const index = spriteOrder.indexOf(code)
  return <span aria-hidden="true" className="camp-object-art"
    style={{ backgroundImage: 'url(./art/camp-objects.webp)', backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 100 + '%' }} />
}

function MarkerContents({ item }: { item: CampDecorPlacement }) {
  return <>
    <span className="camp-object-light" data-object={item.code}
      style={{ '--camp-owner-color': item.color } as CSSProperties} aria-hidden="true">
      <CampDecorArt code={item.code} />
    </span>
  </>
}

export function CampDecorPreview({ memberId, theme }: { memberId: string; theme: RouteTheme }) {
  const decor = useCampDecor(memberId, theme)
  return <span className="camp-object-layer" aria-hidden="true">
    {decor.data?.placements.map(item => (
      <span className="camp-object-marker" key={item.item_id} style={positionStyle(item)}>
        <MarkerContents item={item} />
      </span>
    ))}
  </span>
}

export function CampDecorScene({ profile, theme, style }: {
  profile: Profile
  theme: RouteTheme
  style?: LevelStyleSelection
}) {
  const board = useRef<HTMLDivElement>(null)
  const decor = useCampDecor(profile.id, theme)
  const claim = useAction(claimCampDecor)
  const place = useAction(placeCampDecor)
  const [placing, setPlacing] = useState<OwnedCampDecor | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const decorations = decor.data?.placements ?? []
  const [highlight, setHighlight] = useState<string | null>(null)
  const owners = new Map(decorations.map(item => [item.owner_id, item]))
  const focusedOwner = highlight && owners.has(highlight) ? highlight : null
  const selected = decorations.find(item => item.item_id === selectedId)
  const progress = decor.data
  const owned = progress?.inventory ?? []
  const available = progress?.catalog.filter(item => item.xp_required <= progress.earned_xp) ?? []
  const busy = claim.isPending || place.isPending
  const freeSpots = sceneSpots.flatMap((position, index) => decorations.some(item => item.item_id !== placing?.item_id
    && Math.abs(item.x - position.x) < 14 && Math.abs(item.y - position.y) < 22) ? [] : [{ position, index }])

  useEffect(() => {
    if (placing && board.current) {
      board.current.scrollIntoView({ block: 'nearest' })
      board.current.querySelector<HTMLButtonElement>('[data-camp-place]')?.focus({ preventScroll: true })
    }
  }, [placing])

  function start(item: OwnedCampDecor) {
    setError('')
    setNotice('')
    setSelectedId(null)
    setHighlight(null)
    setPlacing(item)
  }

  async function getReward(item: CampDecorItem) {
    if (!progress || busy) return
    setError('')
    try {
      const itemId = await claim.mutateAsync({ month: progress.month_start, milestone: item.milestone })
      start({ code: item.code, title: item.title, item_id: itemId,
        earned_month: progress.month_start, earned_at_xp: item.xp_required, effect: item.effect })
    } catch (reason) {
      setError(prettyError(reason))
      void decor.refetch()
    }
  }

  async function save(item: { item_id: string; title: string }, position: CampPosition | null) {
    if (busy) return
    setError('')
    setNotice('')
    try {
      await place.mutateAsync({ itemId: item.item_id, theme, position })
      setPlacing(null)
      setSelectedId(null)
      setNotice(position === null ? `«${item.title}» убран с картинки. Предмет остался у тебя.` : `«${item.title}» теперь в лагере.`)
    } catch (reason) {
      setError(prettyError(reason))
      void decor.refetch()
    }
  }

  return (
    <section className="camp-editor">
      <div className="camp-editor-intro">
        <p className="text-sm font-semibold text-amber-200">Семейная экспедиция</p>
        <h1 className="camp-editor-title">{ROUTE_THEMES[theme].title}</h1>
        <p className="max-w-prose text-sm text-mist-300">Нажми на предмет, чтобы узнать, чей он и какой бонус даёт.</p>
      </div>
      <div ref={board} className="camp-editor-board" aria-label="Картинка общего лагеря"
        onKeyDown={event => {
          if (event.key === 'Escape' && placing && !busy) setPlacing(null)
        }}>
        <RouteArt hero showTitle={false} theme={theme} style={style}>
          <div className="camp-object-layer">
            {placing && <button type="button" className="camp-object-surface" data-camp-place
              aria-label="Поставить предмет на свободное место" disabled={busy}
              onClick={event => {
                if (event.detail === 0) {
                  if (freeSpots[0]) void save(placing, freeSpots[0].position)
                  else setError('Выбери точку на картинке или освободи место.')
                  return
                }
                const area = event.currentTarget.getBoundingClientRect()
                void save(placing, {
                  x: Math.max(6, Math.min(94, Math.round((event.clientX - area.left) * 100 / area.width))),
                  y: Math.max(10, Math.min(90, Math.round((event.clientY - area.top) * 100 / area.height))),
                })
              }} />}
            {decorations.map(item => (
              <button type="button" className="camp-object-marker" key={item.item_id} style={positionStyle(item)}
                data-muted={Boolean(focusedOwner && focusedOwner !== item.owner_id)}
                aria-label={item.title + ' · ' + item.owner_name} aria-pressed={selectedId === item.item_id}
                disabled={Boolean(placing) || busy} onClick={() => {
                  setError('')
                  setNotice('')
                  if (focusedOwner !== item.owner_id) setHighlight(null)
                  setSelectedId(selectedId === item.item_id ? null : item.item_id)
                }}>
                <MarkerContents item={item} />
              </button>
            ))}
            {placing && freeSpots.map(({ position, index }) => (
              <button type="button" className="camp-object-spot" key={index} style={positionStyle(position)}
                aria-label={'Свободное место ' + (index + 1)} disabled={busy}
                onClick={() => void save(placing, position)}>+</button>
            ))}
          </div>
        </RouteArt>
      </div>

      <div className="camp-editor-controls">
        {!placing && owners.size > 0 && <div className="camp-owners" role="group" aria-label="Подсветить предметы участника">
          <button type="button" aria-pressed={!focusedOwner} onClick={() => setHighlight(null)}>Все</button>
          {Array.from(owners.values(), owner => (
            <button type="button" key={owner.owner_id} aria-pressed={focusedOwner === owner.owner_id}
              onClick={() => {
                setSelectedId(null)
                setHighlight(focusedOwner === owner.owner_id ? null : owner.owner_id)
              }}>
              <span className="camp-owner-dot" style={{ backgroundColor: owner.color }} />
              {owner.owner_name}
            </button>
          ))}
        </div>}
        {placing && (
          <div className="camp-editor-selection">
            <CampDecorArt code={placing.code} />
            <p className="min-w-0 flex-1 text-sm" role="status">Куда поставить «{placing.title}»? Нажми в любое свободное место на картинке.</p>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setPlacing(null)}>Отмена</Button>
          </div>
        )}
        {selected && !placing && (
          <div className="camp-editor-selection flex-wrap">
            <span className="camp-owner-dot" style={{ backgroundColor: selected.color }} />
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold">{selected.title}</p>
              <p className="text-xs text-mist-300">{selected.owner_name}</p>
              <p className={'text-xs ' + (selected.active ? 'text-accent' : 'text-mist-300')}>
                {selected.effect} · {selected.active ? 'Действует' : 'Бонус не действует'}
              </p>
            </div>
            {selected.owner_id === profile.id && <>
              <Button type="button" variant="soft" disabled={busy} onClick={() => {
                const item = owned.find(entry => entry.item_id === selected.item_id)
                if (item) start(item)
              }}>Передвинуть</Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => void save(selected, null)}>Убрать с картинки</Button>
            </>}
          </div>
        )}
        {notice && <p role="status" className="text-sm text-accent">{notice}</p>}
        {error && <p role="alert" className="text-sm text-amber-200">{error}</p>}
        {decor.isLoading && <p role="status" className="text-sm text-mist-300">Загружаем предметы лагеря…</p>}
        {decor.isError && <p role="alert" className="text-sm text-amber-200">
          Не удалось загрузить предметы. <button type="button" className="min-h-11 underline" onClick={() => void decor.refetch()}>Повторить</button>
        </p>}

        {progress && <CampDecorProgress progress={progress} />}
        <div className="camp-editor-shelf">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-lg font-semibold">Мои предметы</h2>
            <Link to="/rewards?camp=1" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Призы для лагеря</Link>
          </div>
          {available.length > 0 && <div className="mb-2 space-y-2">
            <h3 className="text-sm font-semibold">Хватает опыта</h3>
            {available.map(item => <div key={item.milestone} className="flex flex-wrap items-center gap-2">
              <CampDecorArt code={item.code} />
              <div className="min-w-0 flex-1 text-sm">
                <p>{item.title} · {item.xp_required} опыта</p>
                <p className="text-xs text-mist-300">{item.effect}</p>
              </div>
              <Button type="button" variant="soft" disabled={busy || Boolean(placing)}
                onClick={() => void getReward(item)} aria-label={'Получить «' + item.title + '»'}>Получить</Button>
            </div>)}
          </div>}
          {owned.length > 0 && <ul className="camp-editor-items">
            {owned.map(item => {
              const onScene = decorations.some(entry => entry.item_id === item.item_id)
              return <li key={item.item_id}>
                <button type="button" className="camp-editor-item" disabled={busy || Boolean(placing)}
                  onClick={() => start(item)} aria-label={(onScene ? 'Передвинуть ' : 'Поставить ') + item.title}>
                  <CampDecorArt code={item.code} />
                  <span className="min-w-0">
                    <strong className="block break-words text-sm">{item.title}</strong>
                    <span className="block text-xs text-accent">{onScene ? 'Передвинуть' : 'Поставить'}</span>
                    <span className="text-xs text-mist-300">
                      {item.earned_month && item.earned_at_xp != null
                        ? `${item.earned_at_xp} опыта · ${campMonthName(item.earned_month)}`
                        : 'Из коллекции'}
                    </span>
                  </span>
                </button>
              </li>
            })}
          </ul>}
        </div>
      </div>
    </section>
  )
}
