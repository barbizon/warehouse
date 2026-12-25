import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { useI18n } from '../i18n'
import type { Item, Warehouse, WarehouseEvent } from '../types'
import { useAsync } from '../util'
import { hoursStatus } from '../hours'
import type { OpenRange } from '../hours'
import { RatingSummary, TrustedBadge } from '../components/Trust'

const PAGE = 12

type OpenWarehouse = { id: string; slug: string; name: string; address: string; trusted: boolean; rating_avg: number; rating_count: number; hours: OpenRange[] }

// One page with what a visitor comes for: a way to ask, the next sale, and what is for sale.
export default function Home() {
  const { t } = useI18n()
  const data = useAsync(async () => {
    const [warehouses, events, items, hours] = await Promise.all([
      api.get<Warehouse[]>('/warehouses'),
      api.get<WarehouseEvent[]>('/events/upcoming'),
      api.get<Item[]>(`/items?limit=${PAGE}&offset=0`),
      api.get<OpenWarehouse[]>('/hours'),
    ])
    return { warehouses, events, items, hours }
  }, [])

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const { warehouses, events, items, hours } = data.data
  const openNow = hours.filter(w => hoursStatus(w.hours).open)

  const single = warehouses.length === 1 ? warehouses[0] : null

  return (
    <>
      {openNow.length > 0 && (
        <section aria-label={t('hours.openNow')} className="home-sec">
          <h2 className="home-label is-open">{t('hours.openNow')}</h2>
          <div className="grid grid-items">
          {openNow.map(w => (
            <a key={w.id} className="open-tile" href={`#/w/${w.slug}`}>
              <span className="open-tile-top">
                <span className="open-tile-ic" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg></span>
                <span className="open-st is-open">{t('hours.until', { time: untilOf(w.hours) })}</span>
              </span>
              <strong className="open-tile-name"><bdi>{w.name}</bdi>{w.trusted && <> <TrustedBadge /></>}</strong>
              {w.address && <span className="open-tile-addr"><bdi>{w.address}</bdi></span>}
              {w.rating_count > 0 && <RatingSummary avg={w.rating_avg} count={w.rating_count} />}
            </a>
          ))}
          </div>
        </section>
      )}
      {events.length > 0 && (
        <section aria-label={t('home.nextSale', { count: events.length })} className="home-sec">
          <h2 className="home-label is-sale">{t('home.salesLabel')}</h2>
          <div className="grid grid-items">
            {events.slice(0, 4).map(e => <EventCard key={e.id} event={e} showWarehouse={!single} tile />)}
          </div>
        </section>
      )}

      <section aria-labelledby="items-h" className="home-sec">
        <h2 id="items-h" className="home-label is-items">{t('home.fresh')}</h2>
        {items.length === 0 && <p className="empty">{t('home.noItems')}</p>}
        <MoreItems first={items} />
      </section>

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

function untilOf(hours: OpenRange[]): string {
  const s = hoursStatus(hours)
  return s.open ? s.until : ''
}
