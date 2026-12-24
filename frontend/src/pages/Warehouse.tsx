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
        <p className="eyebrow"><a href="#/">{t('wh.all')}</a></p>
        <h1>{w.name}</h1>
        {w.trusted && <TrustedBadge />}
        {w.tagline && <p className="tagline"><bdi>{w.tagline}</bdi></p>}
        {w.address && <p className="muted"><bdi>{w.address}</bdi></p>}
        <OpenStatus hours={hours} />
        <HoursTable hours={hours} />
        {w.description && <p className="prewrap lede" dir="auto">{w.description}</p>}
        <RateSeller slug={w.slug} own={user?.warehouse_id === w.id} />
      </header>

      <section aria-labelledby="ev-h">
        <h2 id="ev-h">{t('home.openings')}</h2>
        {events.length === 0 && <Empty>{t('wh.noOpenings')}</Empty>}
        <div className="stack">
          {events.map(e => <EventCard key={e.id} event={e} />)}
        </div>
      </section>

      <section aria-labelledby="col-h">
        <div className="section-head">
          <h2 id="col-h">{t('wh.fromCollection')}</h2>
          <a href={`#/w/${slug}/collection`}>{t('wh.seeAll')} <span className="flip" aria-hidden="true">→</span></a>
        </div>
        {items.length === 0 && <Empty>{t('wh.emptyShelves')}</Empty>}
        <div className="grid grid-items">
          {items.slice(0, 6).map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      </section>

      <section aria-labelledby="news-h">
        <div className="section-head">
          <h2 id="news-h">{t('wh.latestNews')}</h2>
          <a href={`#/w/${slug}/news`}>{t('wh.allNews')} <span className="flip" aria-hidden="true">→</span></a>
        </div>
        {news.length === 0 && <Empty>{t('wh.noNews')}</Empty>}
        <div className="stack">
          {news.slice(0, 3).map(n => (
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

      <RequestForm title={t('wh.lookingTitle')} placeholder={t('wh.lookingPlaceholder')} />
    </>
  )
}
