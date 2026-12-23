import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import type { Warehouse, WarehouseEvent } from '../types'
import { useAsync } from '../util'

export default function Home() {
  const { t, rich } = useI18n()
  const wh = useAsync(() => api.get<Warehouse[]>('/warehouses'), [])
  const ev = useAsync(() => api.get<WarehouseEvent[]>('/events/upcoming'), [])

  return (
    <>
      <section className="hero">
        <p className="eyebrow">{t('home.eyebrow')}</p>
        <h1>{rich('home.title', [c => <em>{c}</em>])}</h1>
        <p className="lede">{t('home.lede')}</p>
      </section>

      <section aria-labelledby="wh-h">
        <h2 id="wh-h">{t('home.warehouses')}</h2>
        {wh.loading && !wh.data && <Loading />}
        {wh.error && <ErrorBox message={wh.error} onRetry={wh.reload} />}
        {wh.data && wh.data.length === 0 && <Empty>{t('home.noWarehouses')}</Empty>}
        <div className="grid grid-wh">
          {wh.data?.map(w => (
            <a key={w.id} className="card wh-card" href={`#/w/${w.slug}`}>
              <h3>{w.name}</h3>
              {w.tagline && <p className="tagline"><bdi>{w.tagline}</bdi></p>}
              {w.address && <p className="muted small"><bdi>{w.address}</bdi></p>}
              <span className="more">{t('home.visit')} <span className="flip" aria-hidden="true">→</span></span>
            </a>
          ))}
        </div>
      </section>

      <section aria-labelledby="ev-h">
        <h2 id="ev-h">{t('home.openings')}</h2>
        {ev.loading && !ev.data && <Loading />}
        {ev.error && <ErrorBox message={ev.error} onRetry={ev.reload} />}
        {ev.data && ev.data.length === 0 && <Empty>{t('home.noOpenings')}</Empty>}
        <div className="stack">
          {ev.data?.map(e => <EventCard key={e.id} event={e} showWarehouse />)}
        </div>
      </section>
    </>
  )
}
