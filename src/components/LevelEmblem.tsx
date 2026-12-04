const symbols = [
  '🌱', '🧭', '🎒', '🏕️', '🔥', '🪢', '🏡', '🏰', '🌪️', '✨',
  '🕯️', '🛡️', '🥾', '🗺️', '🪶', '⛺', '🐾', '🪧', '❄️', '🔦',
  '🌟', '⚓', '🌅', '⛰️', '🏆',
]

export function frameStyle(level: number) {
  if (level >= 25) return 'border-amber-300/80 shadow-[0_0_18px_#fbbf2433]'
  if (level >= 20) return 'border-slate-200/70'
  if (level >= 15) return 'border-sky-400/70'
  if (level >= 10) return 'border-emerald-400/70'
  if (level >= 5) return 'border-orange-400/70'
  return 'border-white/10'
}

export function LevelEmblem({ level }: { level: number }) {
  return (
    <span aria-hidden="true" className="level-emblem relative grid size-12 shrink-0 place-items-center">
      <svg className="absolute inset-0 size-full" viewBox="0 0 48 48" fill="none">
        <path d="M24 2 43 10v15c0 9-11 17-19 21C16 42 5 34 5 25V10L24 2Z" fill="#152739" stroke={level >= 20 ? '#e5bb69' : '#75b6c3'} strokeWidth="1.5" />
        <path d="M10 13 24 7l14 6M10 30l14 11 14-11" stroke="#93b0c5" strokeOpacity=".5" strokeLinecap="round" />
        <path className="level-emblem-glint" d="m31 11 4 2m-8-4 1 .5" stroke="#fef0b4" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
      <span className="relative text-lg leading-none">{symbols[level - 1] ?? '🏅'}</span>
    </span>
  )
}
