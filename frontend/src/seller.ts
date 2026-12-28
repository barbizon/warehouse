// What a user without a warehouse can do about posting items.
import { useEffect, useState } from 'react'
import { api } from './api'
import { useSession } from './session'
import type { AdminRequest, Item } from './types'

export type MyItemsData = { open: boolean; max_photos: number; items: Item[]; questions: AdminRequest[] }

/** Tells the open screens that the user's items changed. */
export const ITEMS_CHANGED = 'warehouse:items-changed'

export function useMyItems(path = '') {
  const visitor = useSession().user?.role === 'visitor'
  const [data, setData] = useState<MyItemsData | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    const bump = () => setVersion(v => v + 1)
    window.addEventListener(ITEMS_CHANGED, bump)
    return () => window.removeEventListener(ITEMS_CHANGED, bump)
  }, [])
  useEffect(() => {
    if (!visitor) return setData(null)
    let live = true
    api.get<MyItemsData>('/me/items').then(d => { if (live) { setData(d); setError(null) } }, e => { if (live) setError(e) })
    return () => { live = false }
  }, [visitor, path, version])
  return { data, error, reload: () => setVersion(v => v + 1) }
}
