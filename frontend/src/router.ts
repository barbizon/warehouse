import { useEffect, useSyncExternalStore } from 'react'

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

const snapshot = () => window.location.hash

/** Current hash route: `#/w/x?next=/y` -> { path: '/w/x', query: URLSearchParams }. */
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, snapshot)
  const raw = hash.replace(/^#/, '') || '/'
  const [path, qs = ''] = raw.split('?')
  return { path: path || '/', query: new URLSearchParams(qs), full: raw }
}

export function navigate(path: string) {
  window.location.hash = path
}

export function currentPath() {
  return window.location.hash.replace(/^#/, '') || '/'
}

// A `next` value is only trusted when it is an in-app route.
export function safeNext(next: string | null, fallback = '/') {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : fallback
}

export function loginHref(next: string, staff = false) {
  return `#/${staff ? 'staff' : 'login'}?next=${encodeURIComponent(next)}`
}

export function useScrollTop(key: string) {
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [key])
}
