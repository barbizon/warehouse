import { useEffect, useRef, useState } from 'react'
import { api, imageSrc } from '../api'
import { WarehouseLogo } from '../components/WarehouseLogo'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { Nothing } from '../components/Nothing'
import { getLocale, useI18n } from '../i18n'
import type { Collection, Item, Warehouse, WarehouseEvent } from '../types'
import { catsQuery, useCollections } from '../collections'
import { useCategories } from '../categories'
import { useAsync } from '../util'
import { hoursStatus } from '../hours'
import type { OpenRange } from '../hours'
import { RatingSummary, TrustedBadge } from '../components/Trust'

const PAGE = 12

type OpenWarehouse = { id: string; slug: string; name: string; address: string; trusted: boolean; logo_url: string; rating_avg: number; rating_count: number; hours: OpenRange[]; photos: string[] }

// One page with what a visitor comes for: a way to ask, the next sale, and what is for sale.
export default function Home({ collection = null }: { collection?: Collection | null }) {
  const { t } = useI18n()
  const cq = catsQuery(collection)
  const cols = useCollections()
  const cat = useCategories()
  const [allSales, setAllSales] = useState(false)
  const [allOpen, setAllOpen] = useState(false)
  const data = useAsync(async () => {
    const [warehouses, events, items, hours] = await Promise.all([
      api.get<Warehouse[]>(`/warehouses?${cq}`),
      api.get<WarehouseEvent[]>(`/events/upcoming?${cq}`),
      api.get<Item[]>(`/items?limit=${PAGE}&offset=0${cq}`),
      api.get<OpenWarehouse[]>(`/hours?${cq}`),
    ])
    // Nothing for sale yet: show what was sold, so the page still has something to look at.
    const sold = items.length === 0 ? await api.get<Item[]>(`/items?status=sold&limit=${PAGE}&offset=0${cq}`) : []
    return { warehouses, events, items, hours, sold }
  }, [])

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const { warehouses, events: allEvents, items, hours, sold } = data.data
  const openNow = hours.filter(w => hoursStatus(w.hours).open)
  // A sale under way shows with the open warehouses; the sales list keeps only those still to come.
  const now = Date.now()
  const isLive = (e: WarehouseEvent) => !!e.starts_at && !!e.ends_at && new Date(e.starts_at).getTime() <= now && new Date(e.ends_at).getTime() > now
  const liveSales = allEvents.filter(isLive)
  const events = allEvents.filter(e => !isLive(e))
  // "14:00" when the sale ends today, "26.12, 14:00" when it ends on a later day.
  const timeOf = (iso: string) => {
    const d = new Date(iso)
    const time = d.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(getLocale(), { day: 'numeric', month: 'numeric' })}, ${time}`
  }


  const nothing = openNow.length + liveSales.length + events.length + items.length + sold.length === 0
  const others = cols.list.filter(c => c.active && c.id !== collection?.id)

  return (
    <>
      {collection?.tagline && <p className="col-line"><bdi>{collection.tagline}</bdi></p>}
      {!collection && cols.list.some(c => c.active) && (
        <nav className="col-strip" aria-label={t('col.strip')}>
          {cols.list.filter(c => c.active).map(c => (
            <a key={c.id} href={`#/c/${c.slug}`} className="col-chip" style={{ ['--col' as string]: c.color }}>
              <span className="col-dot" aria-hidden="true" /><bdi>{cat.label(c)}</bdi>
            </a>
          ))}
        </nav>
      )}
      {(openNow.length > 0 || liveSales.length > 0) && (
        <section aria-label={t('hours.openNow')} className="home-sec">
          <div className="home-head">
            <h2 className="home-label is-open">{t('hours.openNow')}</h2>
            {openNow.length + liveSales.length > 2 && (
              <button type="button" className="more-link is-open" aria-expanded={allOpen} onClick={() => setAllOpen(v => !v)}>
                {allOpen ? t('home.collapse') : t('home.showAll', { count: openNow.length + liveSales.length })}
                <svg className={allOpen ? 'is-up' : ''} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            )}
          </div>
          <div className="open-stack">
          {(allOpen ? openNow : openNow.slice(0, 2)).map(w => (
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
          {(allOpen ? liveSales : liveSales.slice(0, Math.max(0, 2 - openNow.length))).map(e => (
            <a key={e.id} className="open-card is-sale" href={`#/sale/${e.id}`}>
              {e.photo_urls[0]
                ? <span className="wh-logo has-img" aria-hidden="true"><img src={imageSrc(e.photo_urls[0])} alt="" loading="lazy" /></span>
                : <WarehouseLogo />}
              <span className="open-card-text">
                <strong className="open-card-name"><bdi>{e.title}</bdi></strong>
                <span className="open-card-addr"><bdi>{e.warehouse_name}</bdi></span>
                <span className="open-card-foot">
                  <span className="open-st is-sale-now">{t('home.saleNow', { time: timeOf(e.ends_at!) })}</span>
                  {e.warehouse_rating_count > 0 && <RatingSummary avg={e.warehouse_rating_avg} count={e.warehouse_rating_count} />}
                </span>
              </span>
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
            {(allSales ? events : events.slice(0, 2)).map(e => <EventCard key={e.id} event={e} showWarehouse tile />)}
          </div>
        </section>
      )}

      {items.length > 0 && (
        <section aria-labelledby="items-h" className="home-sec">
          <h2 id="items-h" className="home-label is-items">{t('home.fresh')}</h2>
          <MoreItems first={items} cq={cq} />
        </section>
      )}
      {items.length === 0 && sold.length > 0 && (
        <section aria-labelledby="sold-h" className="home-sec">
          <h2 id="sold-h" className="home-label is-sold">{t('sold.recent')}</h2>
          <MoreItems first={sold} status="sold" cq={cq} />
        </section>
      )}
      {nothing && (
        <Nothing title={t('empty.title')} text={collection ? t('empty.category', { name: cat.label(collection) }) : t('empty.site')}>
          {collection && (
            <>
              <nav className="col-strip" aria-label={t('col.strip')}>
                {others.map(c => (
                  <a key={c.id} href={`#/c/${c.slug}`} className="col-chip" style={{ ['--col' as string]: c.color }}>
                    <span className="col-dot" aria-hidden="true" /><bdi>{cat.label(c)}</bdi>
                  </a>
                ))}
              </nav>
              <a className="btn" href="#/">{t('empty.all')}</a>
            </>
          )}
        </Nothing>
      )}
    </>
  )
}

// The item grid, loading the next page as the visitor scrolls near its end.
function MoreItems({ first, status = 'available', cq }: { first: Item[]; status?: 'available' | 'sold'; cq: string }) {
  const [items, setItems] = useState(first)
  const [done, setDone] = useState(first.length < PAGE)
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (done || !end.current) return
    const watch = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting || busy) return
      setBusy(true)
      api.get<Item[]>(`/items?status=${status}&limit=${PAGE}&offset=${items.length}${cq}`).then(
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
  }, [items.length, done, busy, status, cq])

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
