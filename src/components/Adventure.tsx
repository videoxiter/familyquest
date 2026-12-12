import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { prettyError, rpc } from '../lib/api'
import { useAction, useCamp, useCompanion } from '../lib/queries'
import type { Profile } from '../lib/types'
import type { RouteTheme } from '../lib/routeThemes'
import { Button, Card } from './ui'
import '../adventure.css'

const stops = [5, 10, 15, 25, 35, 45]
const routes = {
  winter: ['Лесная тропинка','Замёрзшее озеро','Домик лесника','Снежная крепость','Северное сияние','Зимняя открытка'],
  forest: ['Опушка','Ручей','Лесной домик','Дубовая роща','Поляна светлячков','Лесная открытка'],
  space: ['Старт','Лунный кратер','Станция','Пояс астероидов','Туманность','Космическая открытка'],
}
const marks = {
  winter: ['🌲','❄️','🏠','🏰','🌌','💌'],
  forest: ['🌱','💧','🛖','🌳','✨','💌'],
  space: ['🚀','🌙','🛰️','☄️','🪐','💌'],
}

export function Trail({ done, theme }: { done: number; theme: RouteTheme }) {
  const [picked, pick] = useState<number>()
  const next = stops.findIndex(value => value > done)
  const index = picked ?? (next < 0 ? stops.length - 1 : next)
  return <div className="trail">
    <div className="trail-path">
      {stops.map((value,i) => <button key={value} aria-label={routes[theme][i] + ' · ' + value}
        aria-pressed={i === index} data-unlocked={done >= value} onClick={() => pick(i)}>
        <span aria-hidden="true">{marks[theme][i]}</span>{value}
      </button>)}
    </div>
    <p role="status">{routes[theme][index]} · {done >= stops[index] ? 'Открыто' : 'Осталось дел — ' + (stops[index] - done)}</p>
  </div>
}

export function Sky({ theme }: { theme: RouteTheme }) {
  const me = useOutletContext<Profile>()
  const month = useCamp(me.id).data?.month
  const unlocked = stops.filter(stop => stop <= (month?.done ?? 0)).length
  const [now, update] = useState(Date.now)
  useEffect(() => {
    const handle = window.setInterval(() => update(Date.now()), 60000)
    return () => clearInterval(handle)
  }, [])
  const hour = Number(new Intl.DateTimeFormat('ru-RU', { timeZone: me.family.timezone, hour: '2-digit', hourCycle: 'h23' }).format(now))
  const phase = hour < 6 || hour >= 22 ? 'night' : hour < 10 ? 'dawn' : hour < 17 ? 'day' : 'dusk'
  return <span aria-hidden="true" className="sky" data-phase={phase}>
    <span className="trail-lights">
      {stops.slice(0, unlocked).map((stop,i) => <i key={stop} style={{ animationDelay: i * -.7 + 's' }}>✦</i>)}
    </span>
    {theme === 'winter' && unlocked >= 5 && <i className="aurora" />}
    {theme === 'space' ? <i className="shuttle">🚀</i> : <i className="cloud" />}
  </span>
}

function Fox({ fed }: { fed: number }) {
  return <svg viewBox="0 0 160 134" className="fox" aria-hidden="true">
    <ellipse cx="81" cy="122" rx="68" ry="8" fill="#081529" opacity=".6"/>
    <g className="fox-tail">
      <path d="M75 111Q96 88 117 74T147 35Q164 69 147 99T75 118" fill="#ed722a"/>
      <path d="M120 72Q145 55 147 35Q158 56 154 78L141 70L138 80Z" fill="#fff1d2"/>
    </g>
    <path d="M40 118Q34 95 56 68H91Q120 97 108 118Z" fill="#d95d21"/>
    <path d="M55 80Q68 99 72 114Q86 97 91 80Z" fill="#fff0d6"/>
    <g className="fox-head">
      <path d="M26 48Q13 17 20 5Q39 8 54 25Q73 19 91 25Q107 8 124 5Q129 20 118 48L128 64Q112 90 72 92Q31 90 16 64Z" fill="#ff9139"/>
      <path d="M31 39L25 14L47 29M97 29L119 14L113 39" fill="#723348"/>
      <path d="M16 62Q48 55 72 74Q96 55 128 62Q105 93 72 93Q39 90 16 62" fill="#fff3d8"/>
      <g fill="#2c1b2b"><ellipse cx="48" cy="54" rx="5" ry="7"/><ellipse cx="96" cy="54" rx="5" ry="7"/>
        <path d="M64 70Q72 66 80 70Q76 80 72 79Q68 79 64 70"/></g>
      <g fill="white"><circle cx="49" cy="51" r="2"/><circle cx="97" cy="51" r="2"/></g>
    </g>
    {fed >= 3 && <path d="M39 85Q72 99 107 85L105 95Q75 108 39 95Z" fill="#49dcb2"/>}
    {fed >= 6 && <circle cx="72" cy="98" r="6" fill="#ffe285"/>}
    <path d="M43 120Q43 107 62 112L63 121M80 121L82 112Q101 107 101 120" fill="#36283a"/>
  </svg>
}

export function Companion() {
  const pet = useCompanion()
  const feed = useAction((fed: number) => rpc<null>('feed_companion', { p_expected: fed }))
  const [trick, play] = useState(0)
  const data = pet.data
  if (!data) return pet.isError ? <Button onClick={() => void pet.refetch()}>Загрузить лисёнка</Button> : null
  const { fed, food } = data
  return <Card className="camp-panel companion">
    <div className="flex items-center gap-3">
      <button className="fox-den" aria-label="Поиграть с лисёнком" onClick={() => play(trick + 1)}>
        {fed >= 10 && <span className="fox-house">🏡</span>}
        <span key={trick + '-' + fed} className={fed >= 6 ? 'fox-spin' : 'fox-jump'}><Fox fed={fed}/></span>
        {fed >= 1 && <span className="fox-ball">⚽</span>}
      </button>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="font-semibold">Лисёнок Искра</h2>
        <p className="text-sm text-mist-300" role="status">Угощений · {food} · Съедено · {fed}</p>
        <Button variant="soft" disabled={!food || feed.isPending} onClick={() => feed.mutate(fed)}>Покормить</Button>
      </div>
    </div>
    {data.received > 0 && <p key={data.received} className="thanks-heart text-sm text-rose-200">♥ Благодарностей в ленте · {data.received}</p>}
    <p className="mt-2 text-xs text-mist-300">Одно одобренное дело даёт семье одно угощение. Нажми на Искру, чтобы поиграть.</p>
    <p className="mt-1 text-xs text-amber-200">{fed < 1 ? 'Первое угощение откроет мяч.' : fed < 3 ? 'После 3 угощений появится шарф.' : fed < 6 ? 'После 6 угощений Искра научится кувыркаться.' : fed < 10 ? 'После 10 угощений появится домик.' : 'У Искры есть свой домик!'}</p>
    {feed.isError && <p role="alert">{prettyError(feed.error)}</p>}
  </Card>
}
