import { useId } from 'react'
import type { RewardIllustration } from '../lib/types'

const art: Record<RewardIllustration, { label: string; path: string; large?: boolean }> = {
  chest: { label: 'Сундук', path: 'M4 11h16v8H4zM10 11h4v4h-4z' },
  film: { label: 'Фильм', path: 'M4 6h16v11H4zM9 21h6m-3-4v4m-2-12 5 2.5-5 2.5z' },
  gamepad: { label: 'Игра', path: 'M8 7h8a4 4 0 0 1 4 3l1 5a3 3 0 0 1-5 3l-2-2h-4l-2 2a3 3 0 0 1-5-3l1-5a4 4 0 0 1 4-3zm0 3v4m-2-2h4m6-1h.01m2 2h.01' },
  plate: { label: 'Тарелка', path: 'M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-3 0a4 4 0 1 0-8 0 4 4 0 0 0 8 0zM2 5v5m0 0v9M22 5v14' },
  book: { label: 'Книга', path: 'M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zm0 0v14m3-15v6l2-1 2 1V5' },
  ticket: { label: 'Билет', path: 'M4 6h16v4a2 2 0 1 0 0 4v4H4v-4a2 2 0 1 0 0-4zm10 2v1m0 2v2m0 2v1' },
  board: { label: 'Настольная игра', path: 'M4 4h16v16H4zM4 9h16M9 4v16m6-11v11m0-6h5M6.5 6.5h.01m5 5h.01m6 6h.01' },
  day_off: { label: 'День, когда делаю что хочу', path: 'M8 16h32v24H8zM14 11v9m20-9v9M8 24h32m-20 7 3 3 6-6M23 4v4m-8-1 2 3m15-3-2 3', large: true },
  pc_evening: { label: 'ПК на весь вечер', path: 'M5 18h26v17H5zM12 41h12m-6-6v6M37 4a10 10 0 1 0 7 15A12 12 0 0 1 37 4zM35 28h6l3 10-4 2-3-4-3 4-4-2 2-10z', large: true },
  task_waiver: { label: 'Освобождение от задачи', path: 'M7 7h22v32H7zM13 18h10m-10 7h8m3-7 11-4 9 4v9c0 7-4 12-9 15-6-3-11-8-11-15zM30 27l4 4 5-6', large: true },
  helping: { label: 'Заказ за меня или помощь', path: 'M4 26l7-7 8 3 5-4 6 3 7-3 7 8-11 11-6 2-5-4-4 3-5-4zm10-3 9 8 5-4 8 5M24 4v9m-5-5h10M9 29l4 4m19 0 4 3', large: true },
  meal: { label: 'Блюдо по желанию', path: 'M7 34h34M11 31a13 13 0 0 1 26 0H11zm13-14v-3m-3 0h6M5 38h38', large: true },
  treat: { label: 'Вкусняшка на выходные', path: 'M34 10a8 8 0 0 0 8 8c1 12-8 23-20 23a16 16 0 1 1 0-32h3a6 6 0 0 0 9 1zM14 22h.01m10 8h.01m8-6h.01m-15 10h.01', large: true },
  school_day: { label: 'День без школы только для Лёши', path: 'M17 13V9a7 7 0 0 1 14 0v4M8 38V22a9 9 0 0 1 9-9h14a9 9 0 0 1 9 9v16zM14 27h20v7H14zm5-7h10', large: true },
  barbecue: { label: 'Шашлык Day', path: 'M7 38l34-28m-27 18 6 7 7-6-6-7zm10-8 6 7 7-6-6-7zm14-8 5-4M12 9c-5 4 4 6 0 11m9-15c-6 4 4 7 0 11', large: true },
  restaurant: { label: 'Ресторан или кафе', path: 'M39 24a15 15 0 1 1-30 0 15 15 0 0 1 30 0zm-7 0a8 8 0 1 0-16 0 8 8 0 0 0 16 0zM4 9v14m0 0v16M44 9v30', large: true },
  toy: { label: 'Игрушка или подарок', path: 'M6 17h36v9H6zM10 26h28v15H10zm14-9v24m-1-24c-13-1-13-13-7-12 4 0 6 7 7 12zm2 0c13-1 13-13 7-12-4 0-6 7-7 12z', large: true },
  spa: { label: 'Спа-салон на день', path: 'M24 5c5 6 7 9 7 13a7 7 0 1 1-14 0c0-4 2-7 7-13zM6 24c9 0 15 5 18 13-9 1-17-2-18-13zm36 0c-9 0-15 5-18 13 9 1 17-2 18-13zM14 42h20', large: true },
  adult_drink: { label: 'Выбор напитка для взрослых', path: 'M12 7h24l-3 14a9 9 0 0 1-18 0zM14 17h20M24 29v12m-9 0h18M39 11h7m-3-3v6', large: true },
  kazan: { label: 'Поездка в Казань', path: 'M25 35h16V19H25zm-3-16 11-9 11 9M29 10V6h8v4M11 32a5 5 0 1 0-5-5c0 4 5 9 5 9s5-5 5-9a5 5 0 0 0-5-5m3 18c7 7 13 1 17 0m6 0h5', large: true },
  water_park: { label: 'Аквапарк и парк развлечений', path: 'M42 18a12 12 0 1 1-24 0 12 12 0 0 1 24 0zM30 6v24M18 18h24M22 10l16 16m0-16L22 26m8-8-6 20m6-20 6 20M4 32q4-4 8 0t8 0m-16 8q4-4 8 0t8 0 8 0 8 0 8 0', large: true },
}

export function RewardArtwork({ illustration = 'chest', reveal = false }: { illustration?: RewardIllustration; reveal?: boolean }) {
  const image = art[illustration] ?? art.chest
  return (
    <span className="reward-illustration inline-flex size-12 shrink-0 items-center justify-center rounded-xl border border-indigo-300/25 bg-[#182c48] text-amber-200"
      data-reveal={reveal || undefined}>
      <svg aria-hidden="true" viewBox={image.large ? '0 0 48 48' : '0 0 24 24'} className="reward-art-mark size-7" fill="none" stroke="currentColor" strokeWidth={image.large ? 2.8 : 1.55} strokeLinecap="round" strokeLinejoin="round">
        <path d={image.path} />
        {image === art.chest && <>
          <path className="reward-chest-lid" d="M4 11V9a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2z" />
          <path className="reward-chest-stars" d="M10 5V2m-1.5 1.5h3M16 7V4m-1.5 1.5h3" stroke="#fff4b5" />
        </>}
      </svg>
    </span>
  )
}

export function RewardArtworkPicker({
  value, onChange, periodIcons = false,
}: { value: RewardIllustration; onChange: (value: RewardIllustration) => void; periodIcons?: boolean }) {
  const group = useId()
  return (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-medium">Иллюстрация приза</legend>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(Object.keys(art) as RewardIllustration[]).filter((key) => periodIcons || !art[key].large).map((key) => (
          <label key={key} className="relative flex min-w-0 cursor-pointer flex-col items-center gap-1 rounded-lg border border-white/15 p-1.5 text-center text-xs has-checked:border-accent has-checked:bg-accent-soft has-focus-visible:outline-2 has-focus-visible:outline-accent">
            <input type="radio" name={group} checked={value === key} onChange={() => onChange(key)} className="sr-only" />
            <RewardArtwork illustration={key} />
            <span>{art[key].label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
