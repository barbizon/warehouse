// Tiny i18n: two typed dictionaries, `{name}` interpolation, one/other plurals, and `<0>…</0>` slots
// for links/bold inside a sentence. The language lives in localStorage and on <html lang dir>.
import { createContext, Fragment, useCallback, useContext, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { en } from './locales/en'
import type { Dict, Entry, Key } from './locales/en'
import { he } from './locales/he'

export type Lang = 'en' | 'he'
export type { Key }
type Params = Record<string, string | number>
type Slot = (children: ReactNode) => ReactNode

const STORAGE_KEY = 'warehouse_lang'
const DICTS: Record<Lang, Dict> = { en, he }

function detect(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved === 'en' || saved === 'he') return saved
  } catch {
    // storage unavailable: fall through to the browser language
  }
  return navigator.language?.toLowerCase().startsWith('he') ? 'he' : 'en'
}

function apply(lang: Lang) {
  const root = document.documentElement
  root.lang = lang
  root.dir = lang === 'he' ? 'rtl' : 'ltr'
  document.title = DICTS[lang]['meta.title']
  document.querySelector('meta[name="description"]')?.setAttribute('content', DICTS[lang]['meta.description'] as string)
}

let current: Lang = detect()
apply(current)

export const getLang = () => current
/** BCP 47 locale used for dates, times and currency. */
export const getLocale = () => (current === 'he' ? 'he-IL' : 'en-GB')

function pick(entry: Entry, params?: Params): string {
  return typeof entry === 'string' ? entry : params?.count === 1 ? entry.one : entry.other
}
const interpolate = (s: string, params?: Params) =>
  params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s

/** Translate outside React (helpers, API client). Components should use `useI18n().t`. */
export function translate(key: Key, params?: Params): string {
  return interpolate(pick(DICTS[current][key], params), params)
}

function renderRich(key: Key, slots: Slot[], params?: Params): ReactNode {
  const template = pick(DICTS[current][key], params)
  const out: ReactNode[] = []
  const re = /<(\d+)>([\s\S]*?)<\/\1>/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(template))) {
    if (m.index > last) out.push(interpolate(template.slice(last, m.index), params))
    const inner = interpolate(m[2], params)
    const slot = slots[Number(m[1])]
    out.push(<Fragment key={m.index}>{slot ? slot(inner) : inner}</Fragment>)
    last = m.index + m[0].length
  }
  if (last < template.length) out.push(interpolate(template.slice(last), params))
  return out
}

type Ctx = {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: Key, params?: Params) => string
  /** Sentence with component slots: rich('k', [text => <a>{text}</a>]) fills `<0>…</0>`. */
  rich: (key: Key, slots: Slot[], params?: Params) => ReactNode
}

const I18nContext = createContext<Ctx | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current)

  const setLang = useCallback((l: Lang) => {
    current = l
    try {
      localStorage.setItem(STORAGE_KEY, l)
    } catch {
      // private mode: the choice just lasts for this visit
    }
    apply(l)
    setLangState(l)
  }, [])

  const value = useMemo<Ctx>(
    () => ({
      lang,
      setLang,
      t: translate,
      rich: renderRich,
    }),
    [lang, setLang],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const c = useContext(I18nContext)
  if (!c) throw new Error('useI18n outside LanguageProvider')
  return c
}
