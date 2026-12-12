import { usePreferenceChange, usePreferences } from '../lib/preferences'
import { useState } from 'react'
import { ROUTE_THEMES, type RouteTheme } from '../lib/routeThemes'
import { Button } from './ui'

const stories = {
  winter: {
    title: 'Письмо северному ветру', pieces: ['Снежинка', 'Ёлка', 'Луна'], signs: ['❄','🌲','☾'],
    lines: ['У сосны Искра нашла конверт изо льда. На нём три знака.','В письме спрятана карта озера. Проложи путь по прочному льду.','На том берегу спит северный ветер. Позови его песней.'],
    ending: 'Ветер развернул над лагерем ленты сияния. Это его ответ на письмо!'
  },
  forest: {
    title: 'Маяк для светлячков', pieces: ['Лист', 'Капля', 'Звезда'], signs: ['🍃','💧','✦'],
    lines: ['В тумане потерялись светлячки. Собери отражатель из росинок.','На тропе вырос папоротник. Найди проход к старому дубу.','На верхней ветке стоит фонарь. Зажги его для малышей.'],
    ending: 'Огоньки слетелись к маяку и выложили в воздухе силуэт лисёнка!'
  },
  space: {
    title: 'Сигнал с кометы', pieces: ['Планета', 'Звезда', 'Луна'], signs: ['🪐','✦','☾'],
    lines: ['Антенна поймала тихий сигнал. Помоги Искре его расшифровать.','За астероидами дрейфует маленький зонд. Укажи ему путь.','Зонд готов к стыковке. Передай ему код станции.'],
    ending: 'Из люка вылетела карта звёзд. На ней появилось созвездие Лисёнка!'
  }
}
const chapters = [
  { target: 3, code: [0,2,1] },
  { target: 12, code: [1,0,2,0] },
  { target: 24, code: [2,1,2,0,1] }
]

export function FoxJourney({ theme, done, saveKey, memberId, month }: { memberId:string; month:string; theme: RouteTheme; done: number; saveKey: string }) {
  const story = stories[theme]
  const prefs = usePreferences(memberId)
  const save = usePreferenceChange(memberId)
  const key = month+':'+theme
  const [stored, setStars] = useState<number>(() => {
    try { return Number(localStorage.getItem(saveKey)) & 7 } catch { return 0 }
  })
  const remote = prefs.data?.stars?.[key] ?? 0
  const stars = stored | remote
  const sync = (bits:number) => save.mutate({field:'stars:'+key,value:String(bits)})
  const [selected, select] = useState<number>()
  const [step, setStep] = useState(0)
  const [miss, setMiss] = useState(false)
  const [temporary, setTemporary] = useState(false)
  const index = selected ?? chapters.findIndex((_, i) => !(stars & (1 << i)))
  const current = index < 0 ? 2 : index
  const { target, code } = chapters[current]
  const won = step === code.length
  const open = done >= target || Boolean(stars & (1 << current))
  function start(i: number) {
    select(i)
    setStep(0)
    setMiss(false)
  }
  function tap(piece: number) {
    select(current)
    setMiss(piece !== code[step])
    if (piece !== code[step]) return
    setStep(step + 1)
    if (step + 1 === code.length) {
      select(current)
      let next = stars | (1 << current)
      try {
        next |= Number(localStorage.getItem(saveKey)) & 7
        localStorage.setItem(saveKey, String(next))
      } catch { setTemporary(true) }
      setStars(next)
      sync(next)
    }
  }
  return <details className="fox-story">
    <summary style={{ backgroundImage: 'linear-gradient(90deg,#0b172bfa,#10263eaa 74%,transparent),url(' + ROUTE_THEMES[theme].image + ')' }}>
      <small>Приключение месяца · ★ {[1,2,4].filter(bit => stars & bit).length}/3</small>
      <strong>{story.title}</strong>
    </summary>
    <div className="space-y-3 p-3 text-sm">
      <p>Ежедневные дела семьи вовремя · {done}. Главы открываются за 3, 12 и 24 дела.</p>
      <div className="fox-keys">
        {chapters.map(({target},i) => <button key={i} aria-pressed={i===current} onClick={() => start(i)}>
          {stars & (1 << i) ? '★ ' : ''}Глава {i+1}{done < target && !(stars & (1 << i)) && ' 🔒'}
        </button>)}
      </div>
      {!open ? <p role="status">До открытия осталось дел — {target - done}.</p> : won ? <>
        <p role="status" className="text-amber-200">{stars === 7 ? story.ending : '★ Глава пройдена! Искра нашла ещё один след.'}</p>
        <Button variant="soft" onClick={() => start(stars === 7 ? current : chapters.findIndex((_,i) => !(stars & (1 << i))))}>
          {stars === 7 ? 'Сыграть ещё раз' : 'К следующей главе'}
        </Button>
      </> : <>
        <p>{story.lines[current]}</p>
        <p>Повтори узор слева направо. Нажимай кнопки под ним.</p>
        <div className="fox-pattern" aria-hidden="true">
          {code.map((piece,i) => <span key={i} data-step={i < step ? 'done' : i === step ? 'next' : ''}>{story.signs[piece]}</span>)}
        </div>
        <div className="fox-keys">
          {story.pieces.map((name,i) => <button key={name} onClick={() => tap(i)}><span aria-hidden="true">{story.signs[i]}</span>{name}</button>)}
        </div>
        <p role="status">{miss ? 'Попробуй ещё раз. ' : ''}Шаг {step+1} из {code.length} · {story.pieces[code[step]]}</p>
      </>}
      {stars === 7 && !won && <p className="text-amber-200">{story.ending}</p>}
      {stored!==0 && (stored & remote)!==stored && !save.isPending && <Button variant="soft" onClick={()=>sync(stars)}>Сохранить звёзды в профиле</Button>}
      {(save.isError || temporary && (stored & remote)!==stored) && <p role="alert">Звёзды пока не синхронизированы.</p>}
      <p className="text-xs text-mist-300">Звёзды сохраняются в профиле на текущий месяц. Игра не расходует угощения и монеты.</p>
    </div>
  </details>
}
