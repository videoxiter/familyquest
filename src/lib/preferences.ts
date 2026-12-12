import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { rpc } from './api'

export type Mode = 'clear' | 'forest' | 'fox'
export const tints = {
  blue: ['Небо','#6aa8ff','#1d3557'],
  mint: ['Мята','#65dfbf','#123f3c'],
  gold: ['Мёд','#ffd77f','#50341b'],
  lilac: ['Сирень','#ceb0ff','#3e2e60'],
} as const
type Preferences = {
  home: Mode | null
  tint: keyof typeof tints
  mail: number
  presets: string[]
  stars: Record<string,number>
}

export function usePreferences(id?: string, poll=false) {
  return useQuery({
    queryKey: ['preferences',id],
    enabled: Boolean(id),
    queryFn: () => rpc<Preferences>('my_preferences'),
    staleTime: 15000,
    refetchInterval: poll ? 30000 : false,
  })
}

export function usePreferenceChange(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({field,value}:{field:string;value:string}) =>
      rpc<void>('save_preference',{p_field:field,p_value:value}),
    onSuccess: async () => {
      await client.invalidateQueries({queryKey:['preferences',id]})
    },
  })
}
