import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { api } from './api'
import { clearSession, getSession, setSession, subscribe } from './auth-store'
import type { AuthResult, User } from './types'

type Ctx = {
  user: User | null
  ready: boolean
  signIn: (r: AuthResult) => void
  signOut: () => void
  /** Replace the signed-in user's details, e.g. after a new profile photo. */
  updateUser: (u: User) => void
}

const SessionContext = createContext<Ctx | null>(null)

export function SessionProvider({ children }: { children: ReactNode }) {
  const session = useSyncExternalStore(subscribe, getSession)
  const [ready, setReady] = useState(!getSession())

  // Validate a stored session once on load.
  useEffect(() => {
    const s = getSession()
    if (!s) return
    let alive = true
    api.get<User>('/auth/me').then(
      u => {
        if (!alive) return
        const cur = getSession()
        if (cur) setSession({ token: cur.token, user: u })
        setReady(true)
      },
      () => {
        // a 401 already cleared the session; on network errors keep the cached one
        if (alive) setReady(true)
      },
    )
    return () => {
      alive = false
    }
  }, [])

  const signIn = useCallback((r: AuthResult) => setSession({ token: r.token, user: r.user }), [])
  const signOut = useCallback(() => clearSession(), [])
  const updateUser = useCallback((u: User) => {
    const cur = getSession()
    if (cur) setSession({ token: cur.token, user: u })
  }, [])

  const value = useMemo<Ctx>(
    () => ({ user: session?.user ?? null, ready, signIn, signOut, updateUser }),
    [session, ready, signIn, signOut, updateUser],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const c = useContext(SessionContext)
  if (!c) throw new Error('useSession outside SessionProvider')
  return c
}

export const isStaff = (u: User | null) => !!u && (u.role === 'owner' || u.role === 'superadmin')
