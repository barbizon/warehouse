import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { useI18n } from '../i18n'
import { isStaff, useSession } from '../session'
import type { Item, Warehouse, WarehouseEvent } from '../types'
import { useAsync } from '../util'

const PAGE = 12

// One page with what a visitor comes for: a way to ask, the next sale, and what is for sale.
export default function Home() {
  const { t } = useI18n()
  const { user } = useSession()
  const data = useAsync(async () => {
    const [warehouses, events, items] = await Promise.all([
      api.get<Warehouse[]>('/warehouses'),
      api.get<WarehouseEvent[]>('/events/upcoming'),
      api.get<Item[]>(`/items?limit=${PAGE}&offset=0`),
    ])
    return { warehouses, events, items }
  }, [])

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const { warehouses, events, items } = data.data

  const single = warehouses.length === 1 ? warehouses[0] : null

  return (
    <>
      {!isStaff(user) && (
        <section aria-label={t('home.ask')} className="ask-top">
          <RequestForm title="" placeholder={t('home.askBar')} bare />
        </section>
      )}

      {events.length > 0 && (
        <section aria-label={t('home.nextSale', { count: events.length })}>
          <div className="stack">
            {events.slice(0, 3).map(e => <EventCard key={e.id} event={e} showWarehouse={!single} compact />)}
          </div>
        </section>
      )}

      <section aria-labelledby="items-h">
        <div className="section-head">
          <h2 id="items-h">{t('home.fresh')}</h2>
        </div>
        {items.length === 0 && <p className="empty">{t('home.noItems')}</p>}
        <MoreItems first={items} />
      </section>

      {warehouses.length > 1 && (
        <section aria-labelledby="wh-h">
          <h2 id="wh-h">{t('home.warehouses')}</h2>
          <div className="chips">
            {warehouses.map(w => <a key={w.id} className="chip" href={`#/w/${w.slug}`}>{w.name}</a>)}
          </div>
        </section>
      )}
    </>
  )
}

// The item grid, loading the next page as the visitor scrolls near its end.
function MoreItems({ first }: { first: Item[] }) {
  const [items, setItems] = useState(first)
  const [done, setDone] = useState(first.length < PAGE)
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (done || !end.current) return
    const watch = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting || busy) return
      setBusy(true)
      api.get<Item[]>(`/items?limit=${PAGE}&offset=${items.length}`).then(
        next => {
          setItems(list => [...list, ...next.filter(n => !list.some(i => i.id === n.id))])
          if (next.length < PAGE) setDone(true)
          setBusy(false)
        },
        () => setBusy(false),
      )
    }, { rootMargin: '400px' })
    watch.observe(end.current)
    return () => watch.disconnect()
  }, [items.length, done, busy])

  if (items.length === 0) return null
  return (
    <>
      <div className="grid grid-items">
        {items.map(i => <ItemCard key={i.id} item={i} />)}
      </div>
      {!done && <div ref={end} className="more-loader">{busy && <Loading inline />}</div>}
    </>
  )
}
