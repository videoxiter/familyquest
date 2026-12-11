export const ROUTE_THEMES = {
  winter: { title: 'Зимний лагерь', image: './art/winter-camp.webp' },
  forest: { title: 'Лесная тропа', image: './art/forest-route.webp' },
  space: { title: 'Космическая станция', image: './art/space-route.webp' },
} as const

export type RouteTheme = keyof typeof ROUTE_THEMES

export type RouteBallot = {
  current_theme: RouteTheme
  month_start: string
  my_vote: RouteTheme | null
  options: { theme: RouteTheme; votes: number }[]
}

export type RoutePostcard = {
  period: 'week' | 'month'
  start: string
  end: string
  theme: RouteTheme
  done: number
  planned: number
  members: { name: string; tasks: number; days: number }[]
}
