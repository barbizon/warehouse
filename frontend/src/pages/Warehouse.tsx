import { api, imageSrc } from '../api'
import { EventCard } from '../components/EventCard'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { WarehouseNav } from '../components/WarehouseNav'
import type { Announcement, Item, Warehouse, WarehouseEvent } from '../types'
import { fmtDate, useAsync } from '../util'

type Data = { w: Warehouse; events: WarehouseEvent[]; items: Item[]; news: Announcement[] }

export default function WarehousePage({ slug }: { slug: string }) {
  const { data, error, loading, reload } = useAsync<Data>(async () => {
    const [w, events, items, news] = await Promise.all([
      api.get<Warehouse>(`/warehouses/${slug}`),
      api.get<WarehouseEvent[]>(`/warehouses/${slug}/events`),
      api.get<Item[]>(`/warehouses/${slug}/items?status=available`),
      api.get<Announcement[]>(`/warehouses/${slug}/announcements`),
    ])
    return { w, events, items, news }
  }, [slug])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || 'Warehouse not found.'} onRetry={reload} />
  const { w, events, items, news } = data

  return (
    <>
      <header className="page-head">
        <p className="eyebrow"><a href="#/">All warehouses</a></p>
        <h1>{w.name}</h1>
        {w.tagline && <p className="tagline">{w.tagline}</p>}
        {w.address && <p className="muted">{w.address}</p>}
        {w.description && <p className="prewrap lede">{w.description}</p>}
      </header>
      <WarehouseNav slug={slug} current="home" />

      <section aria-labelledby="ev-h">
        <h2 id="ev-h">Upcoming openings</h2>
        {events.length === 0 && <Empty>No openings scheduled at the moment.</Empty>}
        <div className="stack">
          {events.map(e => <EventCard key={e.id} event={e} />)}
        </div>
      </section>

      <section aria-labelledby="col-h">
        <div className="section-head">
          <h2 id="col-h">From the collection</h2>
          <a href={`#/w/${slug}/collection`}>See everything →</a>
        </div>
        {items.length === 0 && <Empty>Nothing on the shelves right now.</Empty>}
        <div className="grid grid-items">
          {items.slice(0, 6).map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      </section>

      <section aria-labelledby="news-h">
        <div className="section-head">
          <h2 id="news-h">Latest news</h2>
          <a href={`#/w/${slug}/news`}>All news →</a>
        </div>
        {news.length === 0 && <Empty>No announcements yet.</Empty>}
        <div className="stack">
          {news.slice(0, 3).map(n => (
            <article key={n.id} className="card news">
              {n.image_url && <img className="event-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
              <div>
                <p className="eyebrow">{fmtDate(n.published_at)}</p>
                <h3>{n.title}</h3>
                <p className="prewrap">{n.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      <RequestForm warehouseSlug={slug} title="Looking for something?" placeholder="A set of six matching chairs, an old enamel pot, a mirror about this size…" />
    </>
  )
}
