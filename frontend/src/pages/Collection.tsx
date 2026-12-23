import { useState } from 'react'
import { api } from '../api'
import { Empty, ErrorBox, Loading } from '../components/Feedback'
import { categoryKey, sortCategories } from '../categories'
import { useI18n } from '../i18n'
import { ItemCard } from '../components/ItemCard'
import { WarehouseNav } from '../components/WarehouseNav'
import type { Item, Warehouse } from '../types'
import { useAsync } from '../util'

const STATUSES = [
  { key: 'available', label: 'item.available' },
  { key: 'sold', label: 'item.sold' },
  { key: 'all', label: 'common.all' },
] as const

export default function Collection({ slug }: { slug: string }) {
  const { t } = useI18n()
  const [status, setStatus] = useState<(typeof STATUSES)[number]['key']>('available')
  const [category, setCategory] = useState('')

  const meta = useAsync(async () => {
    const [w, cats] = await Promise.all([api.get<Warehouse>(`/warehouses/${slug}`), api.get<string[]>(`/warehouses/${slug}/categories`)])
    return { w, cats: sortCategories(cats) }
  }, [slug])
  const items = useAsync(() => {
    const q = new URLSearchParams({ status })
    if (category) q.set('category', category)
    return api.get<Item[]>(`/warehouses/${slug}/items?${q}`)
  }, [slug, status, category])

  if (meta.loading && !meta.data) return <Loading />
  if (meta.error || !meta.data) return <ErrorBox message={meta.error || t('wh.notFound')} onRetry={meta.reload} />
  const { w, cats } = meta.data

  return (
    <>
      <header className="page-head">
        <p className="eyebrow"><a href={`#/w/${slug}`}>{w.name}</a></p>
        <h1>{t('col.title')}</h1>
      </header>
      <WarehouseNav slug={slug} current="collection" />

      <div className="filters">
        <div className="seg" role="group" aria-label={t('col.availability')}>
          {STATUSES.map(s => (
            <button key={s.key} type="button" className={status === s.key ? 'is-active' : ''} aria-pressed={status === s.key} onClick={() => setStatus(s.key)}>
              {t(s.label)}
            </button>
          ))}
        </div>
        {cats.length > 0 && (
          <div className="chips" role="group" aria-label={t('col.category')}>
            <button type="button" className={category === '' ? 'chip is-active' : 'chip'} aria-pressed={category === ''} onClick={() => setCategory('')}>{t('col.allCategories')}</button>
            {cats.map(c => (
              <button key={c} type="button" className={category === c ? 'chip is-active' : 'chip'} aria-pressed={category === c} onClick={() => setCategory(c)}>{t(categoryKey(c))}</button>
            ))}
          </div>
        )}
      </div>

      {items.loading && !items.data && <Loading />}
      {items.error && <ErrorBox message={items.error} onRetry={items.reload} />}
      {items.data && items.data.length === 0 && <Empty>{t('col.none')}</Empty>}
      <div className="grid grid-items" aria-busy={items.loading}>
        {items.data?.map(i => <ItemCard key={i.id} item={i} />)}
      </div>
    </>
  )
}
