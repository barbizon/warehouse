import { api } from '../api'
import { ErrorBox, Loading, Badge } from '../components/Feedback'
import { Gallery } from '../components/Gallery'
import { categoryKey } from '../categories'
import { collectionFor, useCollections } from '../collections'
import { useI18n } from '../i18n'
import { RequestForm } from '../components/RequestForm'
import { WarehouseBox } from '../components/WarehouseBox'
import { FavButton } from '../components/FavButton'
import { useAsked } from '../asked'
import type { Item } from '../types'
import { fmtDate, fmtPrice, useAsync } from '../util'
import { SiteCoupon } from '../components/SiteCoupon'
import { JustPostedShare, ShareButtons } from '../components/ShareButton'
import { shareText } from '../util'

export default function ItemPage({ id }: { id: string }) {
  const { t } = useI18n()
  const asked = useAsked()
  const { data: item, error, loading, reload } = useAsync(() => api.get<Item>(`/items/${id}`), [id])
  useCollections()
  const catCol = item ? collectionFor(item.category) : null

  if (loading && !item) return <Loading />
  if (error || !item) return <ErrorBox message={error || t('itemPage.notFound')} onRetry={reload} />
  const sold = item.status === 'sold'

  return (
    <>
      <div className="item-detail">
        <div className={sold ? 'detail-photo is-sold' : 'detail-photo'}>
          <Gallery urls={item.photo_urls} alt={item.name}>
            <FavButton id={item.id} name={item.name} count={item.fav_count} />
            {item.price != null && (!sold || item.show_sold_price) && <span className="price-badge"><bdi>{fmtPrice(item.price, item.currency)}</bdi></span>}
            {sold && <span className="detail-sold-stamp" aria-hidden="true">{t('item.sold')}</span>}
            <span className="photo-badges">
              {sold ? <Badge tone="sold">{item.sold_at ? t('item.soldOn', { date: fmtDate(item.sold_at) }) : t('item.sold')}</Badge> : <Badge tone="ok">{t('item.available')}</Badge>}
              {item.category && item.category !== 'unspecified' && (catCol
                ? <a className="badge-link" href={`#/c/${catCol.slug}`}><Badge tone="muted">{t(categoryKey(item.category))}</Badge></a>
                : <Badge tone="muted">{t(categoryKey(item.category))}</Badge>)}
              {asked.get(item.id) && <Badge tone={asked.get(item.id) === 'replied' ? 'ok' : 'warn'}>{t(asked.get(item.id) === 'replied' ? 'asked.replied' : 'asked.waiting')}</Badge>}
            </span>
          </Gallery>
        </div>
        <div>
          <JustPostedShare kind="item" id={item.id} title={item.name} text={shareText(item.name, item.price != null && !sold ? fmtPrice(item.price, item.currency) : '', item.description)} />
          <h1>{item.name}</h1>
          {item.description && <p className="prewrap" dir="auto">{item.description}</p>}
          <ShareButtons kind="item" id={item.id} title={item.name} text={shareText(item.name, item.price != null && !sold ? fmtPrice(item.price, item.currency) : '', item.description)} />
          {!sold && item.site_discount > 0 && <SiteCoupon item={item} />}
          <WarehouseBox slug={item.warehouse_slug} name={item.warehouse_name} />
        </div>
      </div>
      {item.questions_allowed && <RequestForm
        itemId={item.id}
        warehouseId={item.warehouse_id}
        title={t('itemPage.askTitle')}
        placeholder={sold ? t('itemPage.askPlaceholderSold') : t('itemPage.askPlaceholder')}
      />}
    </>
  )
}
