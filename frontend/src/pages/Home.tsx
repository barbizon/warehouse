import { useState } from 'react'
import { api, imageSrc } from '../api'
import { categoryKey, sortCategories } from '../categories'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { useI18n } from '../i18n'
import type { Announcement, Item, Warehouse, WarehouseEvent } from '../types'
import { fmtDate, useAsync } from '../util'

const HOME_ITEMS = 12

// One page with everything a visitor comes for: the next sale, what is for sale, a way to ask, and news.
export default function Home() {
  const { t, rich } = useI18n()
  const data = useAsync(async () => {
    const [warehouses, events, items, sold, news] = await Promise.all([
      api.get<Warehouse[]>('/warehouses'),
      api.get<WarehouseEvent[]>('/events/upcoming'),
      api.get<Item[]>('/items'),
      api.get<Item[]>('/items?status=sold'),
      api.get<Announcement[]>('/announcements'),
    ])
    return { warehouses, events, items, sold: sold.slice(0, 4), news: news.slice(0, 3) }
  }, [])
  const [category, setCategory] = useState('')
  const [askSlug, setAskSlug] = useState('')

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const { warehouses, events, items, sold, news } = data.data

  const single = warehouses.length === 1 ? warehouses[0] : null
  const cats = sortCategories(Array.from(new Set(items.map(i => i.category))))
  const shown = items.filter(i => !category || i.category === category)
  const slug = askSlug || warehouses[0]?.slug || ''

  return (
    <>
      <header className="intro">
        <h1>{rich('home.title', [c => <em>{c}</em>])}</h1>
        <p className="lede">{single?.tagline || t('home.lede')}</p>
      </header>

      {events.length > 0 && (
        <section aria-labelledby="sale-h">
          <h2 id="sale-h">{t('home.nextSale', { count: events.length })}</h2>
          <div className="stack">
            {events.slice(0, 3).map(e => <EventCard key={e.id} event={e} showWarehouse={!single} />)}
          </div>
        </section>
      )}

      <section aria-labelledby="items-h">
        <div className="section-head">
          <h2 id="items-h">{t('home.fresh')}</h2>
          {single && items.length > HOME_ITEMS && <a className="more" href={`#/w/${single.slug}/collection`}>{t('home.allItems')}</a>}
        </div>
        {cats.length > 1 && (
          <div className="chips" role="group" aria-label={t('col.category')}>
            <button type="button" className={category === '' ? 'chip is-active' : 'chip'} aria-pressed={category === ''} onClick={() => setCategory('')}>{t('col.allCategories')}</button>
            {cats.map(c => (
              <button key={c} type="button" className={category === c ? 'chip is-active' : 'chip'} aria-pressed={category === c} onClick={() => setCategory(c)}>{t(categoryKey(c))}</button>
            ))}
          </div>
        )}
        {shown.length === 0 ? <p className="empty">{t('home.noItems')}</p> : (
          <div className="grid grid-items">
            {shown.slice(0, HOME_ITEMS).map(i => <ItemCard key={i.id} item={i} />)}
          </div>
        )}
      </section>

      {slug && (
        <section aria-labelledby="ask-h" className="ask">
          <h2 id="ask-h">{t('home.ask')}</h2>
          <p className="muted">{t('home.askLede')}</p>
          {warehouses.length > 1 && (
            <label className="field ask-pick">
              <span className="field-label">{t('home.askWarehouse')}</span>
              <select value={slug} onChange={e => setAskSlug(e.target.value)}>
                {warehouses.map(w => <option key={w.slug} value={w.slug}>{w.name}</option>)}
              </select>
            </label>
          )}
          <RequestForm warehouseSlug={slug} title="" placeholder={t('home.askPlaceholder')} bare />
        </section>
      )}

      {sold.length > 0 && (
        <section aria-labelledby="sold-h">
          <h2 id="sold-h">{t('home.snapped')}</h2>
          <div className="grid grid-items">
            {sold.map(i => <ItemCard key={i.id} item={i} />)}
          </div>
        </section>
      )}

      {news.length > 0 && (
        <section aria-labelledby="news-h">
          <div className="section-head">
            <h2 id="news-h">{t('home.news')}</h2>
            {single && <a className="more" href={`#/w/${single.slug}/news`}>{t('home.allNews')}</a>}
          </div>
          <div className="stack">
            {news.map(n => (
              <article key={n.id} className="card news">
                {n.image_url && <img className="event-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
                <div>
                  <p className="eyebrow">{fmtDate(n.published_at)}</p>
                  <h3>{n.title}</h3>
                  <p className="prewrap clamp" dir="auto">{n.body}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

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
