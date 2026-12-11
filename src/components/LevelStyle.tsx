import { prettyError } from '../lib/api'
import { FLAG_MARKS, STYLE_KINDS, type LevelStyle, type LevelStyleReward, type StyleKind } from '../lib/levelStyle'
import { useSaveLevelStyle } from '../lib/queries'
import type { Profile } from '../lib/types'
import { Card } from './ui'

export function ExpeditionFlag({ code }: { code?: string }) {
  if (!code || !FLAG_MARKS[code]) return null
  return <span className="expedition-flag" data-flag-style={code} aria-hidden="true"><span>{FLAG_MARKS[code]}</span></span>
}

export function LevelStyleArt({ reward }: { reward: Pick<LevelStyleReward, 'kind' | 'code'> }) {
  if (reward.kind === 'flag') return <ExpeditionFlag code={reward.code} />
  return <span className="level-style-sample" aria-hidden="true"
    data-profile-frame={reward.kind === 'frame' ? reward.code : undefined}
    data-camp-style={reward.kind === 'camp' ? reward.code : undefined}>
    {reward.kind === 'camp' ? <span className="camp-style-lights" /> : <span className="level-style-frame-mark">✦</span>}
  </span>
}

export function LevelWardrobe({ profile, style }: { profile: Profile; style: LevelStyle }) {
  const save = useSaveLevelStyle(profile.id)
  const unlocked = style.catalog.filter(reward => profile.xp_total >= reward.xp_required)
  const next = style.catalog.find(reward => profile.xp_total < reward.xp_required)
  return (
    <section aria-labelledby="wardrobe-title" className="space-y-3">
      <div>
        <h2 id="wardrobe-title" className="text-xl font-semibold">Моё оформление</h2>
        <p className="text-sm text-mist-300">Награды открываются по накопленному опыту.</p>
        <p className="text-sm text-mist-300">Открыто {unlocked.length} из {style.catalog.length}. Оформление можно менять бесплатно.</p>
        {next && <p className="mt-1 text-sm text-accent">Дальше · {next.title}. Осталось {(next.xp_required - profile.xp_total).toLocaleString('ru-RU')} опыта.</p>}
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(STYLE_KINDS) as StyleKind[]).map(kind => {
          const options = unlocked.filter(reward => reward.kind === kind)
          const selected = options.find(reward => reward.code === style.selected[kind])
          const nextOfKind = style.catalog.find(reward => reward.kind === kind && reward.xp_required > profile.xp_total)
          return (
            <Card className="camp-panel space-y-2" key={kind}>
              <label htmlFor={`style-${kind}`} className="flex items-center gap-2 font-semibold">
                {selected && <LevelStyleArt reward={selected} />}
                <span>{STYLE_KINDS[kind].title}</span>
              </label>
              <select id={`style-${kind}`} className="min-h-11 w-full rounded-lg border border-white/20 bg-ink-950 px-2 text-sm"
                value={(save.isPending && save.variables.kind === kind ? save.variables.code : selected?.code) ?? ''} disabled={save.isPending || options.length === 0}
                onChange={event => save.mutate({ kind, code: event.target.value || null })}>
                <option value="">{STYLE_KINDS[kind].fallback}</option>
                {options.map(reward => <option key={reward.code} value={reward.code}>{reward.title}</option>)}
              </select>
              {nextOfKind && <p className="text-xs text-mist-300">{nextOfKind.title} · порог {nextOfKind.xp_required.toLocaleString('ru-RU')} опыта</p>}
            </Card>
          )
        })}
      </div>
      <details className="rounded-xl border border-white/10 px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 font-medium">Все награды за опыт</summary>
        <ul className="space-y-2 pb-1">
          {style.catalog.map(reward => (
            <li key={reward.code} className="flex items-center gap-2 rounded-lg bg-ink-950/60 p-2 text-sm">
              <LevelStyleArt reward={reward} />
              <span className="min-w-0 flex-1">{reward.title}</span>
              <span className="shrink-0 text-xs text-mist-300">{reward.xp_required.toLocaleString('ru-RU')} опыта</span>
            </li>
          ))}
        </ul>
      </details>
      {save.isPending && <p role="status" className="text-sm text-accent">Сохраняем оформление…</p>}
      {save.isSuccess && <p role="status" className="text-sm text-accent">Оформление сохранено.</p>}
      {save.isError && <p role="alert" className="text-sm text-amber-200">{prettyError(save.error)}</p>}
    </section>
  )
}
