import { useQuery } from '@tanstack/react-query'
import { rpc } from './api'
import type { RouteTheme } from './routeThemes'

export type CampDecorCode = 'pennant' | 'lantern' | 'chest' | 'tent' | 'fire' | 'beacon'

export type CampDecorItem = {
  code: CampDecorCode
  title: string
  price_coins: number
  xp_required: number
  item_id: string | null
}

export type CampDecorPlacement = {
  item_id: string
  code: CampDecorCode
  title: string
  slot: number
  owner_id: string
  owner_name: string
  avatar_url: string | null
  emoji: string
  color: string
}

type CampDecor = { catalog: CampDecorItem[]; placements: CampDecorPlacement[] }

export function useCampDecor(memberId: string, theme: RouteTheme) {
  return useQuery({
    queryKey: ['camp-decor', memberId, theme],
    queryFn: () => rpc<CampDecor>('my_camp_decor', { p_theme: theme }),
    refetchInterval: 15_000,
  })
}

export const claimCampDecor = (code: CampDecorCode) => rpc<string>('claim_camp_decor', { p_code: code })

export const placeCampDecor = ({ itemId, theme, slot }: { itemId: string; theme: RouteTheme; slot: number | null }) =>
  rpc<null>('place_camp_decor', { p_item: itemId, p_theme: theme, p_slot: slot })
