import { api } from '../../api'
import { ErrorBox, Loading } from '../../components/Feedback'
import { getLocale, useI18n } from '../../i18n'
import type { MonthSales, Warehouse, WarehouseStats } from '../../types'
import { fmtPrice } from '../../util'
import { useAsync } from '../../util'
import { UsageLines } from './LimitsEditor'
import { TrustedBadge } from '../../components/Trust'

type Props = { wid: string; onNavigate: (t: 'openings' | 'inventory' | 'requests') => void }

export default function Overview({ wid, onNavigate }: Props) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Warehouse & { stats: WarehouseStats; monthly_sales: MonthSales[] }>(`/admin/warehouses/${wid}`), [wid])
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
      {data.trusted && <p><TrustedBadge /></p>}
      <div className="stats">
        {cards.map(c => (
          <button key={c.label} type="button" className="stat" onClick={() => onNavigate(c.to)}>
            <span className="stat-n">{c.n}</span>
            <span className="stat-l">{c.label}</span>
          </button>
        ))}
      </div>
      {data.monthly_sales.length > 0 && <MonthlySales months={data.monthly_sales} />}
      <UsageLines wid={wid} />
      <p><a href={`#/w/${data.slug}`}>{t('overview.viewPublic')} <span className="flip" aria-hidden="true">→</span></a></p>
    </>
  )
}

/** Sold items per month: a bar for the total, with count and sum. */
function MonthlySales({ months }: { months: MonthSales[] }) {
  const { t } = useI18n()
  const max = Math.max(...months.map(m => m.total), 1)
  return (
    <section className="month-sales" aria-label={t('overview.monthly')}>
      <h2 className="month-sales-title">{t('overview.monthly')}</h2>
      <ul>
        {months.map(m => {
          const [y, mo] = m.month.split('-').map(Number)
          const label = new Date(y, mo - 1, 1).toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })
          return (
            <li key={m.month}>
              <span className="ms-month">{label}</span>
              <span className="ms-bar"><span style={{ width: `${Math.max(4, (m.total / max) * 100)}%` }} /></span>
              <span className="ms-count">{t('overview.itemsSold', { count: m.count })}</span>
              <strong className="ms-total"><bdi>{fmtPrice(m.total, 'ILS')}</bdi></strong>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
