import { api } from '../../api'
import { ErrorBox, Loading } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Warehouse, WarehouseStats } from '../../types'
import { useAsync } from '../../util'
import { UsageLines } from './LimitsEditor'
import { TrustedBadge } from '../../components/Trust'

type Props = { wid: string; onNavigate: (t: 'openings' | 'inventory' | 'requests') => void }

export default function Overview({ wid, onNavigate }: Props) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Warehouse & { stats: WarehouseStats }>(`/admin/warehouses/${wid}`), [wid])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error || t('common.notFound')} onRetry={reload} />
  const s = data.stats
  const cards = [
    { label: t('overview.openings'), n: s.upcoming_events, to: 'openings' },
    { label: t('overview.available'), n: s.available_items, to: 'inventory' },
    { label: t('overview.sold'), n: s.sold_items, to: 'inventory' },
    { label: t('overview.pending'), n: s.pending_requests, to: 'requests' },
  ] as const
  return (
    <>
      <h2>{data.name}{!data.active && ` ${t('common.inactive')}`}</h2>
      {data.trusted && <p><TrustedBadge /></p>}
      <div className="stats">
        {cards.map(c => (
          <button key={c.label} type="button" className="stat" onClick={() => onNavigate(c.to)}>
            <span className="stat-n">{c.n}</span>
            <span className="stat-l">{c.label}</span>
          </button>
        ))}
      </div>
      <UsageLines wid={wid} />
      <p><a href={`#/w/${data.slug}`}>{t('overview.viewPublic')} <span className="flip" aria-hidden="true">→</span></a></p>
    </>
  )
}
