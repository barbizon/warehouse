import { api } from '../api'
import { ErrorBox, Loading } from '../components/Feedback'
import { ItemCard } from '../components/ItemCard'
import { useI18n } from '../i18n'
import type { Item, Warehouse } from '../types'
import { useAsync } from '../util'

/** Everything a warehouse has already sold. */
export default function WarehouseSold({ slug }: { slug: string }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(async () => {
    const [w, items] = await Promise.all([api.get<Warehouse>(`/warehouses/${slug}`), api.get<Item[]>(`/warehouses/${slug}/items?status=sold`)])
    return { w, items }
  }, [slug])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('wh.notFound')} onRetry={reload} />
  return (
    <>
      <p className="back-link"><a href={`#/w/${slug}`}><span className="flip" aria-hidden="true">←</span> <bdi>{data.w.name}</bdi></a></p>
      <div className="title-row"><h1>{t('sold.title')}</h1><p className="tab-desc">{t('sold.desc', { count: data.items.length })}</p></div>
      {data.items.length === 0 ? <p className="empty">{t('sold.none')}</p> : (
        <div className="grid grid-items">
          {data.items.map(i => <ItemCard key={i.id} item={i} />)}
        </div>
      )}
    </>
  )
}
