export const MAX_TASK_MINUTES = 480

export function coinsForMinutes(minutes: number) {
  return Math.max(1, Math.round(minutes * 4 / 30))
}

export type TaskOrder = 'default' | 'shortest' | 'longest'

export function orderByDuration<T extends { duration_minutes?: number | null }>(tasks: T[], order: TaskOrder): T[] {
  if (order === 'default') return tasks
  return [...tasks].sort((a, b) => {
    if (a.duration_minutes == null) return b.duration_minutes == null ? 0 : 1
    if (b.duration_minutes == null) return -1
    return order === 'shortest' ? a.duration_minutes - b.duration_minutes : b.duration_minutes - a.duration_minutes
  })
}
