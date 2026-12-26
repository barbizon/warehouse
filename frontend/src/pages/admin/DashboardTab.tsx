import { api } from '../../api'
import { ErrorBox, Loading } from '../../components/Feedback'
import { WarehouseLogo } from '../../components/WarehouseLogo'
import { getLocale, useI18n } from '../../i18n'
import { useAsync } from '../../util'

type Row = {
  id: string; slug: string; name: string; logo_url: string; active: boolean; plan: string
  items_available: number; items_sold: number; sales: number; open_requests: number
  last_post_at: string | null; created_at: string
}

// No new item or sale for this long: the warehouse counts as inactive.
const QUIET_DAYS = 30
const DAY = 86_400_000

/** Main admin: every warehouse, what it posted and when it last did; quiet and disabled ones stand out. */
export default function DashboardTab() {
  const { t } = useI18n()
  const data = useAsync(() => api.get<Row[]>('/platform/dashboard'), [])
  if (data.loading && !data.data) return <Loading />
  if (data.error || !data.data) return <ErrorBox message={data.error} onRetry={data.reload} />
  const rows = data.data
  const now = Date.now()
  const daysAgo = (iso: string | null) => (iso ? Math.floor((now - new Date(iso).getTime()) / DAY) : null)
  const state = (r: Row) => (!r.active ? 'off' : (daysAgo(r.last_post_at) ?? Infinity) >= QUIET_DAYS ? 'quiet' : 'live')
  const live = rows.filter(r => state(r) === 'live').length
  const totals = [
    { n: rows.length, label: t('dash.warehouses') },
    { n: live, label: t('dash.posting', { days: QUIET_DAYS }) },
    { n: rows.reduce((s, r) => s + r.items_available, 0), label: t('dash.forSale') },
    { n: rows.reduce((s, r) => s + r.items_sold, 0), label: t('dash.sold') },
  ]
  const when = (iso: string | null) => {
    const d = daysAgo(iso)
    if (d === null) return t('dash.never')
    if (d === 0) return t('dash.today')
    if (d === 1) return t('dash.yesterday')
    return t('dash.daysAgo', { count: d })
  }
  return (
    <section>
      <div className="stats">
        {totals.map(c => (
          <div key={c.label} className="stat">
            <span className="stat-n">{c.n}</span>
            <span className="stat-l">{c.label}</span>
          </div>
        ))}
      </div>
      <ul className="dash-list">
        {rows.map(r => {
          const st = state(r)
          return (
            <li key={r.id} className={`dash-row is-${st}`}>
              <WarehouseLogo url={r.logo_url} />
              <div className="dash-main">
                <a href={`#/w/${r.slug}`} className="dash-name"><bdi>{r.name}</bdi></a>
                <span className="dash-nums">
                  {t('dash.rowItems', { count: r.items_available })} · {t('dash.rowSold', { count: r.items_sold })} · {t('dash.rowSales', { count: r.sales })}
                  {r.open_requests > 0 && <> · {t('dash.rowRequests', { count: r.open_requests })}</>}
                </span>
              </div>
              <div className="dash-side">
                <span className={`dash-state is-${st}`}>{t(`dash.state.${st}`)}</span>
                <span className="dash-last" title={r.last_post_at ? new Date(r.last_post_at).toLocaleString(getLocale()) : undefined}>
                  {t('dash.lastPost')}: {when(r.last_post_at)}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
