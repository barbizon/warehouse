import { api } from '../../api'
import { ErrorBox, Loading } from '../../components/Feedback'
import type { Warehouse, WarehouseStats } from '../../types'
import { useAsync } from '../../util'

type Props = { wid: string; onNavigate: (t: 'openings' | 'inventory' | 'requests') => void }

export default function Overview({ wid, onNavigate }: Props) {
  const { data, error, loading, reload } = useAsync(() => api.get<Warehouse & { stats: WarehouseStats }>(`/admin/warehouses/${wid}`), [wid])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || 'Not found.'} onRetry={reload} />
  const s = data.stats
  const cards = [
    { label: 'Upcoming openings', n: s.upcoming_events, to: 'openings' },
    { label: 'Available items', n: s.available_items, to: 'inventory' },
    { label: 'Sold items', n: s.sold_items, to: 'inventory' },
    { label: 'Pending requests', n: s.pending_requests, to: 'requests' },
  ] as const
  return (
    <>
      <h2>{data.name}{!data.active && ' (inactive)'}</h2>
      <div className="stats">
        {cards.map(c => (
          <button key={c.label} type="button" className="stat" onClick={() => onNavigate(c.to)}>
            <span className="stat-n">{c.n}</span>
            <span className="stat-l">{c.label}</span>
          </button>
        ))}
      </div>
      <p><a href={`#/w/${data.slug}`}>View public page →</a></p>
    </>
  )
}
