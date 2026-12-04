import { ROUTE_THEMES, type RouteTheme } from './routeThemes'

export const RELEASE_NEWS: { id: string; title: string; illustration: string; scene?: RouteTheme } = {
  id: 'living-expedition',
  title: 'В Лагере горит костёр, из трубы идёт дым, а новые эффекты оживляют маршруты и призы.',
  illustration: ROUTE_THEMES.winter.image,
  scene: 'winter',
}
