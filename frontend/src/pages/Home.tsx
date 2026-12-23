import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import type { Warehouse, WarehouseEvent } from '../types'
import { useAsync } from '../util'

export default function Home() {
  const wh = useAsync(() => api.get<Warehouse[]>('/warehouses'), [])
  const ev = useAsync(() => api.get<WarehouseEvent[]>('/events/upcoming'), [])

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Second-hand warehouses</p>
        <h1>Objects with <em>a past</em></h1>
        <p className="lede">Furniture, plates, cups and household things rescued from old buildings. Browse the collections, come to an opening, or ask for something specific.</p>
      </section>

      <section aria-labelledby="wh-h">
        <h2 id="wh-h">Our warehouses</h2>
        {wh.loading && !wh.data && <Loading />}
        {wh.error && <ErrorBox message={wh.error} onRetry={wh.reload} />}
        {wh.data && wh.data.length === 0 && <Empty>No warehouses are open yet. Check back soon.</Empty>}
        <div className="grid grid-wh">
          {wh.data?.map(w => (
            <a key={w.id} className="card wh-card" href={`#/w/${w.slug}`}>
              <h3>{w.name}</h3>
              {w.tagline && <p className="tagline">{w.tagline}</p>}
              {w.address && <p className="muted small">{w.address}</p>}
              <span className="more">Visit →</span>
            </a>
          ))}
        </div>
      </section>

      <section aria-labelledby="ev-h">
        <h2 id="ev-h">Upcoming openings</h2>
        {ev.loading && !ev.data && <Loading />}
        {ev.error && <ErrorBox message={ev.error} onRetry={ev.reload} />}
        {ev.data && ev.data.length === 0 && <Empty>No openings are scheduled right now.</Empty>}
        <div className="stack">
          {ev.data?.map(e => <EventCard key={e.id} event={e} showWarehouse />)}
        </div>
      </section>
    </>
  )
}
