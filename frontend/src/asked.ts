import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api'
import { useSession } from './session'
import type { VisitorRequest } from './types'

// Items and sales the signed-in visitor has asked about, to mark them in lists and on their pages.
let ids = new Set<string>()
let loadedFor = ''
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export function markAsked(id: string) {
  ids = new Set(ids).add(id)
  emit()
}

export function useAsked(): Set<string> {
  const { user } = useSession()
  const visitor = user?.role === 'visitor' ? user.id : ''
  useEffect(() => {
    if (!visitor) {
      if (loadedFor) {
        ids = new Set()
        loadedFor = ''
        emit()
      }
      return
    }
    if (loadedFor === visitor) return
    loadedFor = visitor
    api.get<VisitorRequest[]>('/me/requests').then(
      list => {
        ids = new Set(list.flatMap(r => [r.item?.id, r.sale?.id]).filter((x): x is string => !!x))
        emit()
      },
      () => { loadedFor = '' },
    )
  }, [visitor])
  return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => ids)
}
