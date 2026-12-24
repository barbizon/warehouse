import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { useI18n } from '../i18n'
import { navigate, useRoute } from '../router'
import { isStaff, useSession } from '../session'
import type { Item, WarehouseEvent } from '../types'
import { useAsync } from '../util'

type Result = { items: Item[]; events: WarehouseEvent[] }

/** The search bar: at the top of the home page, and floating above the bottom menu. */
export function SearchBar({ initial = '', autoFocus = false, onDone }: { initial?: string; autoFocus?: boolean; onDone?: () => void }) {
  const { t } = useI18n()
  const [q, setQ] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (q.trim().length < 2) return
    navigate(`/search?q=${encodeURIComponent(q.trim())}`)
    onDone?.()
  }
  return (
    <form className="ask-bar search-bar" role="search" onSubmit={submit}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
      <input type="search" value={q} autoFocus={autoFocus} placeholder={t('search.placeholder')} aria-label={t('search.label')} onChange={e => setQ(e.target.value)} />
      <button className="btn btn-sm" type="submit" disabled={q.trim().length < 2}>{t('search.go')}</button>
    </form>
  )
}

// Results for items and sales; whatever is found, the visitor can pass the search on to the warehouses.
export default function Search() {
  const { query } = useRoute()
  const q = (query.get('q') ?? '').trim()
  const { t } = useI18n()
  const { user } = useSession()
  const { data, error, loading, reload } = useAsync(
    () => (q.length >= 2 ? api.get<Result>(`/search?q=${encodeURIComponent(q)}`) : Promise.resolve({ items: [], events: [] })),
    [q],
  )

  const found = data ? data.items.length + data.events.length : 0
  return (
    <>
      {loading && !data && <Loading inline />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <>
          <h1 className="search-head">{found === 0 ? t('search.none', { q }) : t('search.found', { q, count: found })}</h1>
          {data.events.length > 0 && (
            <div className="stack search-sales">{data.events.map(e => <EventCard key={e.id} event={e} showWarehouse compact />)}</div>
          )}
          {data.items.length > 0 && <div className="grid grid-items">{data.items.map(i => <ItemCard key={i.id} item={i} />)}</div>}
          {!isStaff(user) && (
            <section className="ask-warehouses" aria-labelledby="sr-ask">
              <h2 id="sr-ask">{found === 0 ? t('search.askNone') : t('search.askMore')}</h2>
              <RequestForm key={q} bare title="" placeholder={t('home.askPlaceholder')} initial={q} />
            </section>
          )}
        </>
      )}
    </>
  )
}
