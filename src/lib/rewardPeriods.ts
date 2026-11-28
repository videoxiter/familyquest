import type { RewardPeriod } from './types'

export const REWARD_PERIODS: { key: RewardPeriod; label: string; price: number }[] = [
  { key: 'week', label: 'Неделя', price: 65 },
  { key: 'month', label: 'Месяц', price: 180 },
  { key: 'quarter', label: 'Квартал', price: 430 },
  { key: 'year', label: 'Год', price: 950 },
]
