import { imageSrc } from '../api'
import { useAsked } from '../asked'
import { FavButton } from './FavButton'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { fmtPrice } from '../util'
import { RatingSummary } from './Trust'

export function ItemCard({ item }: { item: Item }) {
  const { t } = useI18n()
  const sold = item.status === 'sold'
  const asked = useAsked().get(item.id)
  return (
    <div className="item-cell">
    <a className={sold ? 'item is-sold' : 'item'} href={`#/item/${item.id}`}>
      <div className="item-photo">
        {item.photo_urls[0] ? <img src={imageSrc(item.photo_urls[0])} alt="" loading="lazy" /> : <span className="item-noimg">{t('item.noPhoto')}</span>}
        {sold && <span className="sold-tag">{t('item.sold')}</span>}
        {asked && <span className={`asked-tag is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>}
      </div>
      <div className="item-info">
        <h3>{item.name}</h3>
        <p className="price">{sold ? <span className="sr-only">{t('item.soldSr')} </span> : null}<bdi>{fmtPrice(item.price, item.currency)}</bdi>
          <RatingSummary avg={item.warehouse_rating_avg} count={item.warehouse_rating_count} />
        </p>
      </div>
    </a>
    <FavButton id={item.id} name={item.name} count={item.fav_count} />
    </div>
  )
}
