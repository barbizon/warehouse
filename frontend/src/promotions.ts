import { useEffect, useState } from 'react'
import { api } from './api'
import type { Promotion } from './types'

// One shared list of promotions for the main admin, so every promote button and the tab stay in step.
let list: Promotion[] = []
let loaded = false
const listeners = new Set<() => void>()

export async function reloadPromotions() {
  list = await api.get<Promotion[]>('/platform/promotions')
  loaded = true
  listeners.forEach(f => f())
}

export function usePromotions() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick(n => n + 1)
    listeners.add(f)
    if (!loaded) reloadPromotions().catch(() => {})
    return () => { listeners.delete(f) }
  }, [])
  return list
}

/** Running now or still to come. */
export const isLive = (p: Promotion) => new Date(p.ends_at).getTime() > Date.now()
export const promoState = (p: Promotion): 'active' | 'scheduled' | 'ended' => {
  const now = Date.now()
  if (new Date(p.ends_at).getTime() <= now) return 'ended'
  return new Date(p.starts_at).getTime() <= now ? 'active' : 'scheduled'
}
