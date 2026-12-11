import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { prettyError } from '../lib/api'
import { claimCampDecor, placeCampDecor, useCampDecor, type CampDecorCode, type CampDecorItem, type CampDecorPlacement } from '../lib/campDecor'
import type { LevelStyleSelection } from '../lib/levelStyle'
import { useAction } from '../lib/queries'
import { ROUTE_THEMES, type RouteTheme } from '../lib/routeThemes'
import type { Profile } from '../lib/types'
import { RouteArt } from './Camp'
import { Avatar, Button } from './ui'
import '../camp-decor.css'

const spriteOrder: CampDecorCode[] = ['pennant', 'lantern', 'chest', 'tent', 'fire', 'beacon']
const sceneSpots = Array.from({ length: 15 }, (_, index) => index + 1)

function spotPosition(slot: number) {
  const index = slot - 1
  return { left: (10 + (index % 5) * 20) + '%', top: (23 + Math.floor(index / 5) * 26) + '%' }
}

export function CampDecorArt({ code }: { code: CampDecorCode }) {
  const index = spriteOrder.indexOf(code)
  return <span aria-hidden="true" className="camp-object-art"
    style={{ backgroundImage: 'url(./art/camp-objects.webp)', backgroundPosition: (index % 3) * 50 + '% ' + Math.floor(index / 3) * 100 + '%' }} />
}

function MarkerContents({ item }: { item: CampDecorPlacement }) {
  return <>
    <CampDecorArt code={item.code} />
    <span className="camp-object-owner" aria-hidden="true">
      <Avatar src={item.avatar_url} emoji={item.emoji} color={item.color} size="sm" />
    </span>
  </>
}

export function CampDecorPreview({ memberId, theme }: { memberId: string; theme: RouteTheme }) {
  const decor = useCampDecor(memberId, theme)
  return <span className="camp-object-layer" aria-hidden="true">
    {decor.data?.placements.map(item => (
      <span className="camp-object-marker" key={item.item_id} style={spotPosition(item.slot)}>
        <MarkerContents item={item} />
      </span>
    ))}
  </span>
}

type OwnedItem = CampDecorItem & { item_id: string }

export function CampDecorScene({ profile, theme, style }: {
  profile: Profile
  theme: RouteTheme
  style?: LevelStyleSelection
}) {
  const board = useRef<HTMLDivElement>(null)
  const decor = useCampDecor(profile.id, theme)
  const claim = useAction(claimCampDecor)
  const place = useAction(placeCampDecor)
  const [placing, setPlacing] = useState<OwnedItem | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const decorations = decor.data?.placements ?? []
  const selected = decorations.find(item => item.item_id === selectedId)
  const owned = (decor.data?.catalog ?? []).filter((item): item is OwnedItem => item.item_id !== null)
  const freeFlag = decor.data?.catalog.find(item => item.code === 'pennant' && item.item_id === null)
  const busy = claim.isPending || place.isPending
  const freeSpots = sceneSpots.filter(slot => !decorations.some(item => item.slot === slot))
  const selectable = placing && freeSpots.length > 0

  useEffect(() => {
    if (placing && board.current) {
      board.current.scrollIntoView({ block: 'nearest' })
      board.current.querySelector<HTMLButtonElement>('[data-camp-spot]')?.focus({ preventScroll: true })
    }
  }, [placing])

  function start(item: OwnedItem) {
    setError('')
    setNotice('')
    setSelectedId(null)
    setPlacing(item)
  }

  async function getFlag(item: CampDecorItem) {
    try {
      start({ ...item, item_id: await claim.mutateAsync(item.code) })
    } catch (reason) {
      setError(prettyError(reason))
    }
  }

  async function save(item: { item_id: string; title: string }, slot: number | null) {
    if (busy) return
    setError('')
    setNotice('')
    try {
      await place.mutateAsync({ itemId: item.item_id, theme, slot })
      setPlacing(null)
      setSelectedId(null)
      setNotice(slot === null ? `«${item.title}» убран с картинки. Предмет остался у тебя.` : `«${item.title}» теперь в лагере.`)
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
        <p className="max-w-prose text-sm text-mist-300">Это общий лагерь семьи. Дела помогают открыть открытку месяца, а предметы из призов можно разместить на картинке. По аватарке видно, чей предмет.</p>
      </div>
      <div ref={board} className="camp-editor-board" aria-label="Картинка общего лагеря"
        onKeyDown={event => {
          if (event.key === 'Escape' && placing && !busy) setPlacing(null)
        }}>
        <RouteArt hero showTitle={false} theme={theme} style={style}>
          <div className="camp-object-layer">
            {decorations.map(item => (
              <button type="button" className="camp-object-marker" key={item.item_id} style={spotPosition(item.slot)}
                aria-label={item.title + ' · ' + item.owner_name} aria-pressed={selectedId === item.item_id}
                disabled={Boolean(placing) || busy} onClick={() => {
                  setError('')
                  setNotice('')
                  setSelectedId(selectedId === item.item_id ? null : item.item_id)
                }}>
                <MarkerContents item={item} />
              </button>
            ))}
            {placing && freeSpots.map(slot => (
              <button type="button" className="camp-object-spot" key={slot} style={spotPosition(slot)}
                data-camp-spot aria-label={'Свободное место ' + slot} disabled={busy}
                onClick={() => void save(placing, slot)}>+</button>
            ))}
          </div>
        </RouteArt>
      </div>

      <div className="camp-editor-controls">
        {placing && (
          <div className="camp-editor-selection">
            <CampDecorArt code={placing.code} />
            <p className="min-w-0 flex-1 text-sm" role="status">{selectable
              ? `Куда поставить «${placing.title}»? Нажми на свободное место с плюсом.`
              : 'Все места заняты. Можно убрать один из своих предметов.'}</p>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setPlacing(null)}>Отмена</Button>
          </div>
        )}
        {selected && !placing && (
          <div className="camp-editor-selection flex-wrap">
            <Avatar src={selected.avatar_url} emoji={selected.emoji} color={selected.color} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="break-words font-semibold">{selected.title}</p>
              <p className="text-xs text-mist-300">{selected.owner_name}</p>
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

        <div className="camp-editor-shelf">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-lg font-semibold">Мои предметы</h2>
            <Link to="/rewards?camp=1" className="inline-flex min-h-11 items-center text-sm text-accent hover:underline">Призы для лагеря</Link>
          </div>
          {freeFlag && <Button type="button" variant="soft" disabled={busy || Boolean(placing)} onClick={() => void getFlag(freeFlag)}>
            Поставить бесплатный флажок
          </Button>}
          {owned.length > 0 && <ul className="camp-editor-items">
            {owned.map(item => {
              const onScene = decorations.some(entry => entry.item_id === item.item_id)
              return <li key={item.item_id}>
                <button type="button" className="camp-editor-item" disabled={busy || Boolean(placing)}
                  onClick={() => start(item)} aria-label={(onScene ? 'Передвинуть ' : 'Поставить ') + item.title}>
                  <CampDecorArt code={item.code} />
                  <span className="min-w-0">
                    <strong className="block break-words text-sm">{item.title}</strong>
                    <span className="text-xs text-mist-300">{onScene ? 'На картинке' : 'Можно поставить'}</span>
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
