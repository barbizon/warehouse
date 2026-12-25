import { useEffect, useRef, useState } from 'react'
import { api, imageSrc } from '../api'
import { WarehouseLogo } from '../components/WarehouseLogo'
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

type OpenWarehouse = { id: string; slug: string; name: string; address: string; trusted: boolean; logo_url: string; rating_avg: number; rating_count: number; hours: OpenRange[]; photos: string[] }

// One page with what a visitor comes for: a way to ask, the next sale, and what is for sale.
export default function Home() {
  const { t } = useI18n()
  const [allSales, setAllSales] = useState(false)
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
          <div className="tile-strip">
          {openNow.map(w => (
            <a key={w.id} className="open-card" href={`#/w/${w.slug}`}>
              <WarehouseLogo url={w.logo_url} />
              <span className="open-card-text">
                <strong className="open-card-name"><bdi>{w.name}</bdi>{w.trusted && <TrustedBadge />}</strong>
                {w.address && <span className="open-card-addr"><bdi>{w.address}</bdi></span>}
                <span className="open-card-foot">
                  <span className="open-st is-open">{t('hours.until', { time: untilOf(w.hours) })}</span>
                  {w.rating_count > 0 && <RatingSummary avg={w.rating_avg} count={w.rating_count} />}
                </span>
              </span>
              {w.photos.length > 0 && (
                <span className="open-card-pics" aria-hidden="true">
                  {w.photos.map(p => <img key={p} src={imageSrc(p)} alt="" loading="lazy" />)}
                </span>
              )}
            </a>
          ))}
          </div>
        </section>
      )}
      {events.length > 0 && (
        <section aria-label={t('home.nextSale', { count: events.length })} className="home-sec">
          <div className="home-head">
            <h2 className="home-label is-sale">{t('home.salesLabel')}</h2>
            {events.length > 2 && (
              <button type="button" className="more-link is-sale" aria-expanded={allSales} onClick={() => setAllSales(v => !v)}>
                {allSales ? t('home.collapse') : t('home.showAll', { count: events.length })}
                <svg className={allSales ? 'is-up' : ''} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
          </div>
          <div className="sale-grid">
            {(allSales ? events : events.slice(0, 2)).map(e => <EventCard key={e.id} event={e} showWarehouse={!single} tile />)}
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
