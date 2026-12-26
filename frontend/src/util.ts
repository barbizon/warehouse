import { useCallback, useEffect, useRef, useState } from 'react'
import { errMsg } from './api'
import { getLocale, translate } from './i18n'

export function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** Two-line sale date: the day ("Fri, 25 Dec") and the hours ("09:00 – 14:00"; a later end day is written out). */
export function fmtSaleDay(start: string | null) {
  if (!start) return ''
  return new Date(start).toLocaleDateString(getLocale(), { weekday: 'short', day: 'numeric', month: 'short' })
}
export function fmtSaleHours(start: string | null, end: string | null) {
  if (!start) return ''
  const time = (d: Date) => d.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })
  const s = new Date(start)
  if (!end) return time(s)
  const e = new Date(end)
  return s.toDateString() === e.toDateString() ? `${time(s)} – ${time(e)}` : `${time(s)} – ${fmtDateTime(end)}`
}

export function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
}

export function fmtRange(start: string | null, end: string | null) {
  if (!start) return ''
  if (!end) return fmtDateTime(start)
  const s = new Date(start)
  const e = new Date(end)
  if (s.toDateString() === e.toDateString()) {
    return `${fmtDateTime(start)} – ${e.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })}`
  }
  return `${fmtDateTime(start)} – ${fmtDateTime(end)}`
}

export function fmtPrice(price: number | null | undefined, currency: string) {
  if (price === null || price === undefined) return translate('price.onRequest')
  try {
    return new Intl.NumberFormat(getLocale(), { style: 'currency', currency: currency || 'EUR', maximumFractionDigits: Number.isInteger(price) ? 0 : 2 }).format(price)
  } catch {
    return `${price.toFixed(2)} ${currency}`.trim()
  }
}

// ISO (UTC) -> value for <input type="datetime-local"> in the browser's local zone.
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function fromLocalInput(v: string) {
  return new Date(v).toISOString()
}

// Parse an optional price field. Returns null for blank, NaN-safe error via `error`.
export function parsePrice(v: string): { value: number | null; error: string } {
  const t = v.trim().replace(',', '.')
  if (t === '') return { value: null, error: '' }
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) return { value: null, error: translate('price.invalid') }
  return { value: Math.round(n * 100) / 100, error: '' }
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Load data with loading/error state; reload() refetches, mutate() edits the cached value. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const fnRef = useRef(fn)
  fnRef.current = fn

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    fnRef.current().then(
      d => {
        if (!alive) return
        setData(d)
        setLoading(false)
      },
      e => {
        if (!alive) return
        setError(errMsg(e))
        setLoading(false)
      },
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick])

  const reload = useCallback(() => setTick(t => t + 1), [])
  const mutate = useCallback((f: (d: T) => T) => setData(d => (d === undefined ? d : f(d))), [])
  return { data, error, loading, reload, mutate }
}

/** Submit state for one form: busy flag plus inline success/error message. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const run = useCallback(async (fn: () => Promise<string | void>) => {
    setBusy(true)
    setError('')
    setOk('')
    try {
      const msg = await fn()
      if (typeof msg === 'string') setOk(msg)
      return true
    } catch (e) {
      setError(errMsg(e))
      return false
    } finally {
      setBusy(false)
    }
  }, [])
  const fail = useCallback((m: string) => {
    setOk('')
    setError(m)
  }, [])
  const reset = useCallback(() => {
    setError('')
    setOk('')
  }, [])
  return { busy, error, ok, run, fail, reset }
}

/** Post text for sharing: title (and price), then the first two lines of the description. */
export function shareText(title: string, price: string, description: string) {
  const head = price ? `${title} · ${price}` : title
  const body = description.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 2).join('\n')
  return body ? `${head}\n${body}` : head
}
