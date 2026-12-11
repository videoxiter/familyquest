import { campMonthName, type CampDecor } from '../lib/campDecor'
import { ProgressBar } from './ui'

export function CampDecorProgress({ progress }: { progress: CampDecor }) {
  const withinStep = progress.earned_xp % progress.xp_step
  const tillNext = progress.xp_step - withinStep
  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-ink-950/25 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-sm font-semibold">{campMonthName(progress.month_start)}</p>
        <p className="text-sm text-accent">{progress.earned_xp.toLocaleString('ru-RU')} опыта за месяц</p>
      </div>
      <div role="progressbar" aria-label="Опыт до следующей награды лагеря"
        aria-valuenow={withinStep} aria-valuemax={progress.xp_step}>
        <ProgressBar value={withinStep} max={progress.xp_step} />
      </div>
      <p className="text-xs text-mist-300">Ещё {tillNext} опыта до следующего этапа. Предмет открывается за каждые {progress.xp_step} опыта.</p>
    </div>
  )
}
