import { useState } from 'react'
import { usePreferences, usePreferenceChange, tints, type Mode } from '../lib/preferences'
import { Card } from './ui'

const modes = { clear: 'Ясный день', fox: 'Вместе с Искрой', forest: 'Живая тропа' }


export function readMode(id: string): Mode {
  try {
    const saved = localStorage.getItem('fq:home:' + id)
    if (saved === 'forest' || saved === 'fox') return saved
  } catch { return 'clear' }
  return 'clear'
}

export function Appearance({ memberId }: { memberId: string }) {
  const prefs = usePreferences(memberId)
  const update = usePreferenceChange(memberId)
  const [optimistic, show] = useState<Mode>()
  const mode = optimistic ?? prefs.data?.home ?? readMode(memberId)
  const tint = prefs.data?.tint ?? 'blue'
  function changeHome(value: Mode) {
    show(value)
    update.mutate({field:'home',value},{onSettled:()=>show(undefined)})
  }
  return <Card className="space-y-3">
    <h2 className="font-semibold">Главная страница</h2>
    <p className="text-sm text-mist-300">Выбор сохраняется в профиле. Если хочешь оставить прежнее оформление на всех устройствах, нажми «Сохранить текущий вид», когда кнопка видна.</p>
    {(Object.keys(modes) as Mode[]).map(value => <label className="flex min-h-11 items-center gap-3" key={value}>
      <input type="radio" name="home" checked={mode===value} disabled={update.isPending || !prefs.data}
        onChange={()=>changeHome(value)} />
      <span>{modes[value]}<small className="block text-mist-300">
        {value === 'clear' ? 'Сначала задания, затем подробности лагеря' : value === 'fox' ? 'Крупные кнопки и лисёнок рядом' : 'Панорама лагеря и маршрут семьи'}
      </small></span>
    </label>)}
    {prefs.data && !prefs.data.home && <button className="min-h-11 text-accent" disabled={update.isPending} onClick={()=>update.mutate({field:'home',value:mode})}>Сохранить текущий вид</button>}
    <h3 className="font-semibold">Цвет кнопок и ссылок</h3>
    <div className="grid grid-cols-2 gap-2">
      {Object.entries(tints).map(([key,[label,color]])=><button key={key} aria-pressed={tint===key}
        className="flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-2 text-sm aria-pressed:border-accent"
        disabled={update.isPending || !prefs.data} onClick={()=>update.mutate({field:'tint',value:key})}>
        <span className="size-4 rounded-full" style={{backgroundColor:color}}/>{label}{tint===key?' ✓':''}
      </button>)}
    </div>
    {prefs.isError && <button onClick={()=>void prefs.refetch()}>Загрузить настройки ещё раз</button>}
    {update.isError && <p role="alert">Не удалось сохранить выбор. Попробуй ещё раз.</p>}
    <p role="status" className="text-sm text-mist-300">{update.isPending?'Сохраняем…':update.isSuccess?'Сохранено в профиле':''}</p>
  </Card>
}
