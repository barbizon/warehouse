import { imageSrc } from '../api'
import { categoryKey } from '../categories'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { fmtPrice } from '../util'

export function ItemCard({ item }: { item: Item }) {
  const { t } = useI18n()
  const sold = item.status === 'sold'
  return (
    <a className={sold ? 'item is-sold' : 'item'} href={`#/item/${item.id}`}>
      <div className="item-photo">
        {item.photo_urls[0] ? <img src={imageSrc(item.photo_urls[0])} alt="" loading="lazy" /> : <span className="item-noimg">{t('item.noPhoto')}</span>}
        {sold && <span className="sold-tag">{t('item.sold')}</span>}
      </div>
      <div className="item-info">
        <h3>{item.name}</h3>
        <p className="muted small">{t(categoryKey(item.category))}</p>
        <p className="price">{sold ? <span className="sr-only">{t('item.soldSr')} </span> : null}<bdi>{fmtPrice(item.price, item.currency)}</bdi></p>
      </div>
    </a>
  )
}
