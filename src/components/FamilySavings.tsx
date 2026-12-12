import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { rpc } from '../lib/api'
import { ProgressBar } from './ui'

type Savings = {
  balance: number
  goal: null | { id: string; title: string; saved: number; target: number; revision: number; mine: number }
  history: { title: string; saved: number; state: 'spent' | 'cancelled'; closed_at: string }[]
}

export function useSavings(id: string) {
  return useQuery({
    queryKey: ['family-savings', id],
    queryFn: () => rpc<Savings>('family_savings'),
    refetchInterval: 30000,
  })
}

export function FamilySavings({ id }: { id: string }) {
  const goal = useSavings(id).data?.goal
  return <Link to="/goals" className="block space-y-2 rounded-2xl border border-teal-300/25 bg-teal-400/10 p-4">
    <strong className="block text-teal-100">Общая копилка и итоги недели →</strong>
    {goal && <>
      <p className="break-words text-sm">{goal.title} · монеты · {goal.saved} из {goal.target}</p>
      <ProgressBar value={goal.saved} max={goal.target} />
    </>}
  </Link>
}
