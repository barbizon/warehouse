import { imageSrc } from '../api'
import { useAsked } from '../asked'
import { FavButton } from './FavButton'
import { useI18n } from '../i18n'
import type { Item } from '../types'
import { fmtPrice } from '../util'
import { RatingSummary } from './Trust'
import { DiscountSticker } from './DiscountSticker'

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
        {(!sold || (item.show_sold_price && item.price != null)) && <span className="card-price"><bdi>{fmtPrice(item.price, item.currency)}</bdi></span>}
        {item.warehouse_rating_count > 0 && <span className="card-rating"><RatingSummary avg={item.warehouse_rating_avg} count={item.warehouse_rating_count} /></span>}
        {asked && <span className={`asked-tag is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>}
      </div>
      <div className="item-info">
        <h3>{item.name}</h3>
        {item.description && <p className="item-desc">{item.description}</p>}
      </div>
    </a>
    <FavButton id={item.id} name={item.name} count={item.fav_count} />
    {!sold && item.site_discount > 0 && <DiscountSticker pct={item.site_discount} label={t('coupon.title', { pct: item.site_discount })} />}
    </div>
  )
}
