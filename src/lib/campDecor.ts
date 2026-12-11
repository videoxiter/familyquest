import { useQuery } from '@tanstack/react-query'
import { rpc } from './api'
import type { RouteTheme } from './routeThemes'

export type CampDecorCode = 'pennant' | 'lantern' | 'chest' | 'tent' | 'fire' | 'beacon'

export type CampDecorItem = {
  code: CampDecorCode
  title: string
  milestone: number
  xp_required: number
  effect: string
}

export type OwnedCampDecor = {
  code: CampDecorCode
  title: string
  item_id: string
  earned_month: string | null
  earned_at_xp: number | null
  effect: string
}

export type CampDecorPlacement = {
  item_id: string
  code: CampDecorCode
  title: string
  x: number
  y: number
  active: boolean
  effect: string
  owner_id: string
  owner_name: string
  avatar_url: string | null
  emoji: string
  color: string
}

export type CampDecor = {
  month_start: string
  earned_xp: number
  xp_step: number
  catalog: CampDecorItem[]
  inventory: OwnedCampDecor[]
  placements: CampDecorPlacement[]
}

export function campMonthName(month: string) {
  return new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(month + 'T00:00:00Z'))
}

export function useCampDecor(memberId: string, theme: RouteTheme) {
  return useQuery({
    queryKey: ['camp-decor', memberId, theme],
    queryFn: () => rpc<CampDecor>('my_camp_decor', { p_theme: theme }),
    refetchInterval: 15_000,
  })
}

export const claimCampDecor = ({ month, milestone }: { month: string; milestone: number }) =>
  rpc<string>('claim_month_camp_decor', { p_month: month, p_milestone: milestone })

export type CampPosition = { x: number; y: number }

export const placeCampDecor = ({ itemId, theme, position }: {
  itemId: string; theme: RouteTheme; position: CampPosition | null
}) => rpc<null>('position_camp_decor', { p_item: itemId, p_theme: theme, p_x: position?.x ?? null, p_y: position?.y ?? null })
