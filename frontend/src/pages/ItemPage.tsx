import { api } from '../api'
import { ErrorBox, Loading, Badge } from '../components/Feedback'
import { Gallery } from '../components/Gallery'
import { RequestForm } from '../components/RequestForm'
import type { Item } from '../types'
import { fmtDate, fmtPrice, useAsync } from '../util'

export default function ItemPage({ id }: { id: string }) {
  const { data: item, error, loading, reload } = useAsync(() => api.get<Item>(`/items/${id}`), [id])

  if (loading && !item) return <Loading />
  if (error || !item) return <ErrorBox message={error || 'Item not found.'} onRetry={reload} />
  const sold = item.status === 'sold'

  return (
    <>
      <p className="eyebrow">
        <a href={`#/w/${item.warehouse_slug}/collection`}>← {item.warehouse_name} collection</a>
      </p>
      <div className="item-detail">
        <Gallery urls={item.photo_urls} alt={item.name} />
        <div>
          <h1>{item.name}</h1>
          <p className="detail-price">{fmtPrice(item.price, item.currency)}</p>
          <p>
            {sold ? <Badge tone="sold">Sold{item.sold_at ? ` · ${fmtDate(item.sold_at)}` : ''}</Badge> : <Badge tone="ok">Available</Badge>}
            {item.category && <> <Badge tone="muted">{item.category}</Badge></>}
          </p>
          {item.description && <p className="prewrap">{item.description}</p>}
          <p className="muted small">
            At <a href={`#/w/${item.warehouse_slug}`}>{item.warehouse_name}</a>
          </p>
        </div>
      </div>
      <RequestForm
        warehouseSlug={item.warehouse_slug}
        itemId={item.id}
        title="Ask about this item"
        placeholder={sold ? 'This one is sold — ask if something similar is coming…' : 'Is it still here? Can you hold it for me? What are the measurements?'}
      />
    </>
  )
}
