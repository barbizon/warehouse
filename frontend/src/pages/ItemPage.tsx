import { api } from '../api'
import { ErrorBox, Loading, Badge } from '../components/Feedback'
import { Gallery } from '../components/Gallery'
import { categoryKey } from '../categories'
import { useI18n } from '../i18n'
import { RequestForm } from '../components/RequestForm'
import type { Item } from '../types'
import { fmtDate, fmtPrice, useAsync } from '../util'

export default function ItemPage({ id }: { id: string }) {
  const { t, rich } = useI18n()
  const { data: item, error, loading, reload } = useAsync(() => api.get<Item>(`/items/${id}`), [id])

  if (loading && !item) return <Loading />
  if (error || !item) return <ErrorBox message={error || t('itemPage.notFound')} onRetry={reload} />
  const sold = item.status === 'sold'

  return (
    <>
      <p className="eyebrow">
        <a href={`#/w/${item.warehouse_slug}/collection`}><span className="flip" aria-hidden="true">←</span> {t('itemPage.back', { warehouse: item.warehouse_name })}</a>
      </p>
      <div className="item-detail">
        <Gallery urls={item.photo_urls} alt={item.name} />
        <div>
          <h1>{item.name}</h1>
          <p className="detail-price"><bdi>{fmtPrice(item.price, item.currency)}</bdi></p>
          <p>
            {sold ? <Badge tone="sold">{item.sold_at ? t('item.soldOn', { date: fmtDate(item.sold_at) }) : t('item.sold')}</Badge> : <Badge tone="ok">{t('item.available')}</Badge>}
            {item.category && <> <Badge tone="muted">{t(categoryKey(item.category))}</Badge></>}
          </p>
          {item.description && <p className="prewrap" dir="auto">{item.description}</p>}
          <p className="muted small">
            {rich('itemPage.at', [c => <a href={`#/w/${item.warehouse_slug}`}><bdi>{c}</bdi></a>], { warehouse: item.warehouse_name })}
          </p>
        </div>
      </div>
      <RequestForm
        warehouseSlug={item.warehouse_slug}
        itemId={item.id}
        title={t('itemPage.askTitle')}
        placeholder={sold ? t('itemPage.askPlaceholderSold') : t('itemPage.askPlaceholder')}
      />
    </>
  )
}
