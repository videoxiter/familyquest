import { frameStyle, LevelEmblem } from './LevelEmblem'
import { Card } from './ui'
import { LevelStyleArt } from './LevelStyle'
import { STYLE_KINDS, type LevelStyleReward } from '../lib/levelStyle'
import type { LevelRow } from '../lib/types'

export function FrameProgress({ catalog, xp, frame }: { catalog: LevelRow[]; xp: number; frame?: string }) {
  const current = [...catalog].reverse().find((level) => level.xp_threshold <= xp)
  const next = catalog.find((level) => level.xp_threshold > xp)
  const progress = xp - (current?.xp_threshold ?? 0)
  const span = next ? next.xp_threshold - (current?.xp_threshold ?? 0) : 1

  return (
    <Card className={'space-y-2 ' + frameStyle(current?.idx ?? 1)} data-profile-frame={frame}>
      <div className="flex items-center gap-3">
        <LevelEmblem level={current?.idx ?? 1} />
        <div>
          <p className="font-semibold">{current?.idx ?? 1} уровень · {current?.name ?? 'Новичок'}</p>
          <p className="text-sm text-mist-300">{xp.toLocaleString('ru-RU')} опыта</p>
        </div>
      </div>
      {next ? <>
        <progress className="block h-2 w-full accent-teal-400" aria-label="Опыт до следующего уровня" value={Math.max(0, progress)} max={span} />
        <p className="text-sm text-mist-300">До «{next.name}» осталось {(next.xp_threshold - xp).toLocaleString('ru-RU')} опыта.</p>
      </> : <p className="text-sm text-mist-300">Достигнут высший уровень.</p>}
    </Card>
  )
}

export function LevelList({ catalog, xp, rewards }: { catalog: LevelRow[]; xp: number; rewards: LevelStyleReward[] }) {
  return (
    <ol className="space-y-2">
      {catalog.map((level, index) => (
        <li key={level.idx}>
          <Card className="flex flex-wrap items-center gap-3">
            <LevelEmblem level={level.idx} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{level.idx}. {level.name}</p>
              <p className="text-xs text-mist-300">Знак уровня</p>
            </div>
            <div className="shrink-0 text-right text-xs text-mist-300">
              <p>{level.xp_threshold.toLocaleString('ru-RU')} опыта всего</p>
              {index > 0 && <p>+{(level.xp_threshold - catalog[index - 1].xp_threshold).toLocaleString('ru-RU')} от пред. уровня</p>}
              <p className={xp >= level.xp_threshold ? 'text-accent' : ''}>{xp >= level.xp_threshold ? 'Открыт' : 'Впереди'}</p>
            </div>
            {rewards.filter(item => item.level === level.idx).map(reward => (
              <div key={reward.code} className="flex w-full items-center gap-3 rounded-xl bg-ink-950/60 p-2.5">
                <LevelStyleArt reward={reward} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-mist-300">{STYLE_KINDS[reward.kind].title}</p>
                  <p className="break-words text-sm font-medium">{reward.title}</p>
                </div>
                <span className="shrink-0 text-xs text-accent">
                  {xp >= reward.xp_required ? 'Доступно' : `Ещё ${(reward.xp_required - xp).toLocaleString('ru-RU')} опыта`}
                </span>
              </div>
            ))}
          </Card>
        </li>
      ))}
    </ol>
  )
}
