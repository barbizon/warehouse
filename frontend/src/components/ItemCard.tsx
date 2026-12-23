import { imageSrc } from '../api'
import type { Item } from '../types'
import { fmtPrice } from '../util'

export function ItemCard({ item }: { item: Item }) {
  const sold = item.status === 'sold'
  return (
    <a className={sold ? 'item is-sold' : 'item'} href={`#/item/${item.id}`}>
      <div className="item-photo">
        {item.photo_urls[0] ? <img src={imageSrc(item.photo_urls[0])} alt="" loading="lazy" /> : <span className="item-noimg">No photo</span>}
        {sold && <span className="sold-tag">Sold</span>}
      </div>
      <div className="item-info">
        <h3>{item.name}</h3>
        <p className="muted small">{item.category}</p>
        <p className="price">{sold ? <span className="sr-only">Sold. </span> : null}{fmtPrice(item.price, item.currency)}</p>
      </div>
    </a>
  )
}
