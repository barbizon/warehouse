import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api'
import { useSession } from './session'
import type { VisitorRequest } from './types'

// Items and sales the signed-in visitor asked about, with whether an answer came, to mark them in lists and on their pages.
export type AskState = 'waiting' | 'replied'
let ids = new Map<string, AskState>()
let loadedFor = ''
const subs = new Set<() => void>()
const emit = () => subs.forEach(f => f())

export function markAsked(id: string) {
  if (ids.get(id) === 'replied') return
  ids = new Map(ids).set(id, 'waiting')
  emit()
}

export function useAsked(): Map<string, AskState> {
  const { user } = useSession()
  const visitor = user?.role === 'visitor' ? user.id : ''
  useEffect(() => {
    if (!visitor) {
      if (loadedFor) {
        ids = new Map()
        loadedFor = ''
        emit()
      }
      return
    }
    if (loadedFor === visitor) return
    loadedFor = visitor
    api.get<VisitorRequest[]>('/me/requests').then(
      list => {
        const next = new Map<string, AskState>()
        for (const r of list) {
          const id = r.item?.id ?? r.sale?.id
          if (!id) continue
          // Several questions on one item: any answer counts. A closed question with no answer is not marked.
          if (r.replies.length > 0) next.set(id, 'replied')
          else if (r.status !== 'closed' && !next.has(id)) next.set(id, 'waiting')
        }
        ids = next
        emit()
      },
      () => { loadedFor = '' },
    )
  }, [visitor])
  return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => ids)
}
