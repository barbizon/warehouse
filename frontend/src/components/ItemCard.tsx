import { imageSrc } from '../api'
import { categoryKey } from '../categories'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { fmtPrice } from '../util'

const NEW_FOR_MS = 7 * 24 * 3600 * 1000

export function ItemCard({ item }: { item: Item }) {
  const { t } = useI18n()
  const sold = item.status === 'sold'
  const isNew = !sold && Date.now() - new Date(item.created_at).getTime() < NEW_FOR_MS
  return (
    <a className={sold ? 'item is-sold' : 'item'} href={`#/item/${item.id}`}>
      <div className="item-photo">
        {item.photo_urls[0] ? <img src={imageSrc(item.photo_urls[0])} alt="" loading="lazy" /> : <span className="item-noimg">{t('item.noPhoto')}</span>}
        {sold && <span className="sold-tag">{t('item.sold')}</span>}
        {isNew && <span className="new-tag">{t('item.new')}</span>}
      </div>
      <div className="item-info">
        <h3>{item.name}</h3>
        <p className="muted small">{t(categoryKey(item.category))}</p>
        <p className="price">{sold ? <span className="sr-only">{t('item.soldSr')} </span> : null}<bdi>{fmtPrice(item.price, item.currency)}</bdi></p>
      </div>
    </a>
  )
}
