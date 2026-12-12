import { useState } from 'react'
import { Card } from './ui'

const modes = { clear: 'Ясный день', fox: 'Вместе с Искрой', forest: 'Живая тропа' }
type Mode = keyof typeof modes

export function readMode(id: string): Mode {
  try {
    const saved = localStorage.getItem('fq:home:' + id)
    if (saved === 'forest' || saved === 'fox') return saved
  } catch { return 'clear' }
  return 'clear'
}

export function Appearance({ memberId }: { memberId: string }) {
  const [mode, setMode] = useState(() => readMode(memberId))
  const [error, setError] = useState(false)
  return <Card className="space-y-3">
    <h2 className="font-semibold">Главная страница</h2>
    <p className="text-sm text-mist-300">Оформление экрана «Сегодня» для твоего профиля на этом устройстве.</p>
    {(Object.keys(modes) as Mode[]).map(value => <label className="flex min-h-11 items-center gap-3" key={value}>
      <input type="radio" name="home" checked={mode === value} onChange={() => {
        try {
          localStorage.setItem('fq:home:' + memberId, value)
          setMode(value)
          setError(false)
        } catch { setError(true) }
      }} />
      <span>{modes[value]}<small className="block text-mist-300">
        {value === 'clear' ? 'Сначала задания, затем подробности лагеря' : value === 'fox' ? 'Крупные кнопки и лисёнок рядом' : 'Панорама лагеря и маршрут семьи'}
      </small></span>
    </label>)}
    {error && <p role="alert">Браузер запретил сохранить оформление.</p>}
  </Card>
}
