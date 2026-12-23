import type { User } from './types'

// Session = token + user, persisted in localStorage. Kept outside React so the API client
// can read the token and clear the session on a 401 without a provider.
const KEY = 'warehouse.session'

type Session = { token: string; user: User } | null

function read(): Session {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Session
    return s && typeof s.token === 'string' && s.user ? s : null
  } catch {
    return null
  }
}

let current: Session = read()
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach(l => l())
}

export function getSession(): Session {
  return current
}

export function getToken(): string {
  return current?.token ?? ''
}

export function setSession(s: Session) {
  current = s
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s))
    else localStorage.removeItem(KEY)
  } catch {
    // storage unavailable (private mode): keep the in-memory session only
  }
  emit()
}

export function clearSession() {
  if (current) setSession(null)
}

export function subscribe(l: () => void) {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
