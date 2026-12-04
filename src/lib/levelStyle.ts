export const STYLE_KINDS = {
  camp: { title: 'Оформление лагеря', fallback: 'Общий вид лагеря' },
  flag: { title: 'Флажок', fallback: 'Без флажка' },
  frame: { title: 'Рамка профиля', fallback: 'Рамка по уровню' },
} as const

export type StyleKind = keyof typeof STYLE_KINDS
export type LevelStyleReward = {
  code: string
  kind: StyleKind
  title: string
  level: number
  xp_required: number
}
export type LevelStyleSelection = Partial<Record<StyleKind, string>>
export type LevelStyle = { catalog: LevelStyleReward[]; selected: LevelStyleSelection }

export const FLAG_MARKS: Record<string, string> = {
  flag_first: '✦',
  flag_pine: '♠',
  flag_compass: '✥',
  flag_captain: '☼',
}
