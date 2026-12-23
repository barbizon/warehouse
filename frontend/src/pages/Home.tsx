import { useState } from 'react'
import { api } from '../api'
import { EventCard } from '../components/EventCard'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { RequestForm } from '../components/RequestForm'
import { useI18n } from '../i18n'
import type { Item, Warehouse, WarehouseEvent } from '../types'
import { useAsync } from '../util'

const HOME_ITEMS = 12

// One page with what a visitor comes for: the next sale, what is for sale, and a way to ask.
export default function Home() {
  const { t } = useI18n()
  const data = useAsync(async () => {
    const [warehouses, events, items] = await Promise.all([
      api.get<Warehouse[]>('/warehouses'),
      api.get<WarehouseEvent[]>('/events/upcoming'),
      api.get<Item[]>('/items'),
    ])
    return { warehouses, events, items }
  }, [])
  const [askSlug, setAskSlug] = useState('')

  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const { warehouses, events, items } = data.data

  const single = warehouses.length === 1 ? warehouses[0] : null
  const slug = askSlug || warehouses[0]?.slug || ''

  return (
    <>
      {events.length > 0 && (
        <section aria-labelledby="sale-h">
          <h2 id="sale-h">{t('home.nextSale', { count: events.length })}</h2>
          <div className="stack">
            {events.slice(0, 3).map(e => <EventCard key={e.id} event={e} showWarehouse={!single} compact />)}
          </div>
        </section>
      )}

      <section aria-labelledby="items-h">
        <div className="section-head">
          <h2 id="items-h">{t('home.fresh')}</h2>
          {single && items.length > 0 && <a className="more" href={`#/w/${single.slug}/collection`}>{t('home.allItems')}</a>}
        </div>
        <div className="grid grid-items">
          {items.length === 0 && <p className="empty">{t('home.noItems')}</p>}
          {items.slice(0, HOME_ITEMS).map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      </section>

      {slug && (
        <section aria-labelledby="ask-h" className="ask">
          <h2 id="ask-h">{t('home.ask')}</h2>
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
