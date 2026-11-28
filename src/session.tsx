import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from './lib/supabase'

type SessionContextValue = {
  session: Session | null
  loading: boolean
}

const SessionContext = createContext<SessionContextValue>({ session: null, loading: true })

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const previousUser = useRef<string | null | undefined>(undefined)
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true

    function acceptSession(nextSession: Session | null) {
      if (!alive) return
      const nextUser = nextSession?.user.id ?? null
      if (previousUser.current !== undefined && previousUser.current !== nextUser) {
        queryClient.clear()
      }
      previousUser.current = nextUser
      setSession(nextSession)
      setLoading(false)
    }

    void supabase.auth.getSession().then(({ data }) => {
      acceptSession(data.session)
    })

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      acceptSession(nextSession)
    })

    return () => {
      alive = false
      data.subscription.unsubscribe()
    }
  }, [queryClient])

  const value = useMemo(() => ({ session, loading }), [session, loading])

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionContextValue {
  return useContext(SessionContext)
}
