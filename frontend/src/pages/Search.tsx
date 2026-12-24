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

/** The search bar shown on the home page and on the results page. */
export function SearchBar({ initial = '' }: { initial?: string }) {
  const { t } = useI18n()
  const [q, setQ] = useState(initial)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (q.trim().length >= 2) navigate(`/search?q=${encodeURIComponent(q.trim())}`)
  }
  return (
    <form className="ask-bar search-bar" role="search" onSubmit={submit}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></svg>
      <input type="search" value={q} placeholder={t('search.placeholder')} aria-label={t('search.label')} onChange={e => setQ(e.target.value)} />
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

  return (
    <>
      <section className="ask-top"><SearchBar key={q} initial={q} /></section>
      {loading && !data && <Loading inline />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <>
          {data.events.length > 0 && (
            <section aria-labelledby="sr-sales">
              <h2 id="sr-sales">{t('search.sales')}</h2>
              <div className="stack">{data.events.map(e => <EventCard key={e.id} event={e} showWarehouse compact />)}</div>
            </section>
          )}
          {data.items.length > 0 && (
            <section aria-labelledby="sr-items">
              <h2 id="sr-items">{t('home.fresh')}</h2>
              <div className="grid grid-items">{data.items.map(i => <ItemCard key={i.id} item={i} />)}</div>
            </section>
          )}
          {data.items.length + data.events.length === 0 && <p className="search-none">{t('search.none', { q })}</p>}
          {!isStaff(user) && (
            <section className="ask-warehouses" aria-labelledby="sr-ask">
              <h2 id="sr-ask">{data.items.length + data.events.length === 0 ? t('search.askNone') : t('search.askMore')}</h2>
              <p className="muted small">{t('search.askLede')}</p>
              <RequestForm key={q} title="" placeholder={t('home.askPlaceholder')} initial={q} />
            </section>
          )}
        </>
      )}
    </>
  )
}
