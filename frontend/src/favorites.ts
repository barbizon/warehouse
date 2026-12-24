import { useSyncExternalStore } from 'react'
import { api } from './api'

// Favourite items, kept on this device: works without signing in.
const KEY = 'warehouse.favorites'
const subs = new Set<() => void>()

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

let ids = read()
window.addEventListener('storage', e => {
  if (e.key === KEY) {
    ids = read()
    changed()
  }
})

// A random id for this browser, so the server counts each heart once.
function deviceId(): string {
  let id = localStorage.getItem('warehouse.device')
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem('warehouse.device', id)
  }
  return id
}

// Latest heart counts from the server, after a tap on this device.
const counts = new Map<string, number>()
let version = 0

function changed() {
  version++
  subs.forEach(f => f())
}

export async function toggleFavorite(id: string) {
  const on = !ids.includes(id)
  ids = on ? [id, ...ids] : ids.filter(x => x !== id)
  try { localStorage.setItem(KEY, JSON.stringify(ids)) } catch { /* private mode: keep it for this visit */ }
  changed()
  try {
    const path = `/items/${id}/favorite`
    const opts = { headers: { 'X-Device-Id': deviceId() } }
    const r = on ? await api.put<{ fav_count: number }>(path, undefined, opts) : await api.del<{ fav_count: number }>(path, undefined, opts)
    counts.set(id, r.fav_count)
    changed()
  } catch { /* the heart stays on this device; the count catches up on the next tap */ }
}

/** The heart count to show: the one from the last tap here, or the one the item came with. */
export function useFavCount(id: string, fromItem: number): number {
  useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => version)
  return counts.get(id) ?? fromItem
}

export function useFavorites(): string[] {
  return useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb) } }, () => ids)
}
