import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from './lib/supabase'
import { identify } from './lib/offline'

type SessionContextValue = {
  session: Session | {user:{id:string}} | null
  loading: boolean
}

const SessionContext = createContext<SessionContextValue>({ session: null, loading: true })

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const previousUser = useRef<string | null | undefined>(undefined)
  const [session, setSession] = useState<SessionContextValue['session']>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true

    function acceptSession(nextSession: SessionContextValue['session'],logout=false) {
      if (!alive) return
      try{
        if(logout)localStorage.removeItem('fq:offline-profile')
        if(nextSession)localStorage.setItem('fq:offline-profile',nextSession.user.id)
        const saved=localStorage.getItem('fq:offline-profile')
        if(!nextSession&&!navigator.onLine&&saved)nextSession={user:{id:saved}}
      }catch{ /* Без постоянной памяти нужен действующий сеанс. */ }
      const nextUser = nextSession?.user.id ?? null
      if (previousUser.current !== undefined && previousUser.current !== nextUser) {
        queryClient.clear()
      }
      previousUser.current = nextUser
      identify(nextUser??'',queryClient)
      setSession(nextSession)
      setLoading(false)
    }

    if(!navigator.onLine)acceptSession(null)
    void supabase.auth.getSession().then(({ data }) => {
      acceptSession(data.session)
    })

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      acceptSession(nextSession,_event==='SIGNED_OUT')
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
