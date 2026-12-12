import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  achievementsFor,
  achievementGiftBoard,
  adminQueue,
  adminPersonalHelp,
  adminRewards,
  adminTasksOn,
  familyFeed,
  familyTaskAssignees,
  getEconomySchedule,
  getHelpBoard,
  ledgerFor,
  levels,
  loginMembers,
  mayCancelTasks,
  myProfile,
  myPlannedTasks,
  myTogetherTasks,
  myToday,
  periodPrizeProposals,
  rewardsBundle,
  rpc,
  taskCancellations,
} from './api'
import type { Camp } from './types'
import type { RouteBallot, RoutePostcard, RouteTheme } from './routeThemes'
import type { LevelStyle, LevelStyleSelection, StyleKind } from './levelStyle'

export function useProfile(enabled = true) {
  return useQuery({
    queryKey: ['profile'],
    queryFn: myProfile,
    enabled,
    staleTime: 10_000,
  })
}

export function useLoginMembers() {
  return useQuery({
    queryKey: ['login-members'],
    queryFn: loginMembers,
    staleTime: 60_000,
  })
}

export function useToday() {
  return useQuery({ queryKey: ['today'], queryFn: () => myToday(null), refetchInterval: 20_000 })
}

export function usePlannedTasks() {
  return useQuery({ queryKey: ['planned-personal-tasks'], queryFn: myPlannedTasks })
}

export function useTogetherTasks() {
  return useQuery({ queryKey: ['together-tasks'], queryFn: myTogetherTasks, refetchInterval: 20_000 })
}

export function useTaskAssignees(enabled: boolean) {
  return useQuery({ queryKey: ['task-assignees'], queryFn: familyTaskAssignees, enabled })
}

export function useAdminPersonalHelp(enabled: boolean) {
  return useQuery({ queryKey: ['admin-personal-help'], queryFn: adminPersonalHelp, enabled, refetchInterval: 25_000 })
}

export function useCompanion() {
  return useQuery({
    queryKey: ['camp-companion'],
    queryFn: () => rpc<{ fed: number; food: number; received: number; sent: number[] }>('camp_companion'),
    refetchInterval: 30000,
  })
}

export function useFeed() {
  return useQuery({ queryKey: ['feed'], queryFn: () => familyFeed(40), refetchInterval: 30000 })
}

export function useAdminQueue(enabled: boolean) {
  return useQuery({ queryKey: ['admin-queue'], queryFn: adminQueue, enabled })
}

export function useCancelPermission(enabled: boolean) {
  return useQuery({ queryKey: ['cancel-permission'], queryFn: mayCancelTasks, enabled })
}

export function useAdminTasksOn(date: string | null, enabled: boolean) {
  return useQuery({ queryKey: ['admin-tasks', date], queryFn: () => adminTasksOn(date), enabled })
}

export function useCancellationHistory(enabled: boolean) {
  return useQuery({ queryKey: ['cancellation-history'], queryFn: taskCancellations, enabled })
}

export function useRewards() {
  return useQuery({ queryKey: ['rewards'], queryFn: rewardsBundle })
}

export function useCamp(memberId: string) {
  return useQuery({
    queryKey: ['camp', memberId],
    queryFn: () => rpc<Camp>('my_monthly_camp'),
    refetchInterval: 30_000,
  })
}

export function useRouteBallot(memberId: string) {
  return useQuery({
    queryKey: ['route-ballot', memberId],
    queryFn: () => rpc<RouteBallot>('my_camp_ballot'),
    refetchInterval: 30_000,
  })
}

export function useRouteVote(memberId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ month, theme }: { month: string; theme: RouteTheme }) =>
      rpc<RouteBallot>('vote_family_camp', { p_month: month, p_theme: theme }),
    onSuccess: ballot => client.setQueryData(['route-ballot', memberId], ballot),
    onSettled: async () => { await client.invalidateQueries({ queryKey: ['route-ballot', memberId] }) },
  })
}

export function useRouteAlbum(memberId: string) {
  return useQuery({
    queryKey: ['route-album', memberId],
    queryFn: () => rpc<RoutePostcard[]>('my_camp_album'),
  })
}

export function useAdminRewards() {
  return useQuery({ queryKey: ['admin-rewards'], queryFn: adminRewards })
}

export function useAchievementGifts() {
  return useQuery({ queryKey: ['achievement-gifts'], queryFn: achievementGiftBoard })
}

export function usePeriodPrizeProposals() {
  return useQuery({ queryKey: ['period-prize-proposals'], queryFn: periodPrizeProposals })
}

export function useEconomySchedule() {
  return useQuery({ queryKey: ['economy-schedule'], queryFn: getEconomySchedule })
}

export function useHelpBoard() {
  return useQuery({ queryKey: ['help-board'], queryFn: getHelpBoard, refetchInterval: 25_000 })
}

export function useLevels() {
  return useQuery({ queryKey: ['levels'], queryFn: levels, staleTime: Infinity })
}

export function useLevelStyle(memberId: string) {
  return useQuery({ queryKey: ['level-style', memberId], queryFn: () => rpc<LevelStyle>('my_level_style') })
}

export function useSaveLevelStyle(memberId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ kind, code }: { kind: StyleKind; code: string | null }) =>
      rpc<LevelStyleSelection>('set_my_level_style', { p_kind: kind, p_code: code }),
    onSuccess: selected => {
      client.setQueryData<LevelStyle>(['level-style', memberId], old => old ? { ...old, selected } : undefined)
      void client.invalidateQueries({ queryKey: ['family-level-styles'] })
    },
    onError: () => { void client.invalidateQueries({ queryKey: ['level-style', memberId] }) },
  })
}

export function useFamilyLevelStyles(memberId: string) {
  return useQuery({
    queryKey: ['family-level-styles', memberId],
    queryFn: () => rpc<Record<string, LevelStyleSelection>>('family_level_styles'),
    refetchInterval: 30_000,
  })
}

export function useAchievements(memberId: string | null) {
  return useQuery({
    queryKey: ['achievements', memberId],
    queryFn: () => achievementsFor(memberId as string),
    enabled: Boolean(memberId),
  })
}

export function useLedger(memberId: string | null) {
  return useQuery({
    queryKey: ['ledger', memberId],
    queryFn: () => ledgerFor(memberId as string),
    enabled: Boolean(memberId),
  })
}

/** Действие, после которого обновляем всё: приложение маленькое, кэш дешевле сбросить. */
export function useAction<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void queryClient.invalidateQueries()
    },
  })
}
