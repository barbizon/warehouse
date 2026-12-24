import { api, imageSrc } from '../api'
import { EventCard } from '../components/EventCard'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { useI18n } from '../i18n'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { RateSeller, TrustedBadge } from '../components/Trust'
import { useSession } from '../session'
import { HoursTable, OpenStatus } from '../components/OpenStatus'
import type { OpenRange } from '../hours'
import type { Announcement, Item, Warehouse, WarehouseEvent } from '../types'
import { fmtDate, useAsync } from '../util'

type Data = { w: Warehouse; events: WarehouseEvent[]; items: Item[]; news: Announcement[]; hours: OpenRange[] }

export default function WarehousePage({ slug }: { slug: string }) {
  const { t } = useI18n()
  const { user } = useSession()
  const { data, error, loading, reload } = useAsync<Data>(async () => {
    const [w, events, items, news, hours] = await Promise.all([
      api.get<Warehouse>(`/warehouses/${slug}`),
      api.get<WarehouseEvent[]>(`/warehouses/${slug}/events`),
      api.get<Item[]>(`/warehouses/${slug}/items?status=available`),
      api.get<Announcement[]>(`/warehouses/${slug}/announcements`),
      api.get<OpenRange[]>(`/warehouses/${slug}/hours`),
    ])
    return { w, events, items, news, hours }
  }, [slug])

  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('wh.notFound')} onRetry={reload} />
  const { w, events, items, news, hours } = data

  return (
    <>
      <header className="page-head">
        <h1>{w.name}</h1>
        {w.trusted && <TrustedBadge />}
        {w.tagline && <p className="tagline"><bdi>{w.tagline}</bdi></p>}
        {w.address && <p className="muted"><bdi>{w.address}</bdi></p>}
        <OpenStatus hours={hours} />
        <HoursTable hours={hours} />
        {w.description && <p className="prewrap lede" dir="auto">{w.description}</p>}
        <RateSeller slug={w.slug} own={user?.warehouse_id === w.id} />
      </header>

      {events.length > 0 && (
        <section className="home-sec" aria-labelledby="ev-h">
          <h2 id="ev-h" className="home-label is-sale">{t('home.salesLabel')}</h2>
          <div className="stack">
            {events.map(e => <EventCard key={e.id} event={e} compact />)}
          </div>
        </section>
      )}

      <section className="home-sec" aria-labelledby="col-h">
        <h2 id="col-h" className="home-label is-items">{t('home.fresh')}</h2>
        {items.length === 0 && <Empty>{t('wh.emptyShelves')}</Empty>}
        <div className="grid grid-items">
          {items.map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      </section>

      {news.length > 0 && (
        <section className="home-sec" aria-labelledby="news-h">
          <h2 id="news-h" className="home-label is-news">{t('wh.latestNews')}</h2>
          <div className="stack">
            {news.map(n => (
              <article key={n.id} className="card news">
                {n.image_url && <img className="event-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
                <div>
                  <p className="eyebrow">{fmtDate(n.published_at)}</p>
                  <h3>{n.title}</h3>
                  <p className="prewrap" dir="auto">{n.body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <RequestForm title={t('wh.lookingTitle')} placeholder={t('wh.lookingPlaceholder')} />
    </>
  )
}
