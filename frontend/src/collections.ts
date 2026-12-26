import { useEffect, useState } from 'react'
import { api } from './api'
import type { Collection } from './types'

// The active subsites, loaded once, and the one the visitor is browsing (kept for the tab's life).
let list: Collection[] = []
let loaded = false
let current = sessionStorage.getItem('warehouse.collection') || ''
const listeners = new Set<() => void>()
const emit = () => { applyTheme(); listeners.forEach(f => f()) }

export async function reloadCollections() {
  list = await api.get<Collection[]>('/collections')
  loaded = true
  emit()
}

export function setCurrentCollection(slug: string) {
  if (slug === current) return
  current = slug
  if (slug) sessionStorage.setItem('warehouse.collection', slug)
  else sessionStorage.removeItem('warehouse.collection')
  emit()
}

function useTick() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick(n => n + 1)
    listeners.add(f)
    if (!loaded) reloadCollections().catch(() => {})
    return () => { listeners.delete(f) }
  }, [])
}

export function useCollections() {
  useTick()
  return { list, loaded }
}

/** The subsite being browsed, or null on the main site. */
export function useCurrentCollection() {
  useTick()
  return list.find(c => c.slug === current && c.active) ?? null
}

/** The category's page, when it has one on the site. */
export const collectionFor = (category: string) => list.find(c => c.slug === category && c.active) ?? null

/** `&cats=slug` for API calls inside a category page, empty on the main site. */
export const catsQuery = (c: Collection | null) => (c ? `&cats=${c.slug}` : '')

// Colour helpers: the subsite colour, a pale tint of it and a darker shade for text.
function mix(hex: string, with_: number, amount: number) {
  const n = parseInt(hex.slice(1), 16)
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v + (with_ - v) * amount))
  return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('')
}

function applyTheme() {
  const c = list.find(x => x.slug === current && x.active)
  const root = document.documentElement.style
  if (!c) {
    root.removeProperty('--accent'); root.removeProperty('--accent-soft'); root.removeProperty('--accent-ink')
    return
  }
  root.setProperty('--accent', c.color)
  root.setProperty('--accent-soft', mix(c.color, 255, 0.86))
  root.setProperty('--accent-ink', mix(c.color, 0, 0.25))
}
