// Which "ask for more" dialog is open. The API client opens it when the server refuses an owner's action
// for a limit; screens open it from their own buttons. `version` changes after a request is sent.
import { useSyncExternalStore } from 'react'
import type { LimitKey } from './types'

type State = { ask: { wid: string; limit: LimitKey } | null; version: number }

let state: State = { ask: null, version: 0 }
const listeners = new Set<() => void>()
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch }
  listeners.forEach(f => f())
}
const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => { listeners.delete(f) }
}

export const askForMore = (wid: string, limit: LimitKey) => set({ ask: { wid, limit } })
export const closeAsk = () => set({ ask: null })
export const requestSent = () => set({ version: state.version + 1 })
export const useAskState = () => useSyncExternalStore(subscribe, () => state)

const REFUSALS: Record<string, LimitKey> = {
  'you reached the limit of items for sale': 'max_active_items',
  "you reached this month's limit of new items": 'items_per_month',
  'you reached the limit of active sales': 'max_active_sales',
  "you reached this month's limit of new sales": 'sales_per_month',
  'too many photos for one item or sale': 'photos_per_post',
  'sales are not included for your warehouse': 'sales',
  'items are not included for your warehouse': 'items',
  'your trial period has ended': 'trial',
}

/** Only owners get these refusals, so no role check is needed. */
export function onRefused(path: string, message: string) {
  const wid = path.match(/^\/admin\/warehouses\/([^/]+)\//)?.[1]
  const limit = REFUSALS[message]
  if (wid && limit) askForMore(wid, limit)
}
