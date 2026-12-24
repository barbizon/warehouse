import { api } from '../../api'
import { Empty, ErrorBox, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { StoreApplication } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'

function RequestRow({ app, onDone }: { app: StoreApplication; onDone: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const approve = () => act.run(async () => {
    await api.post(`/platform/store-applications/${app.id}/approve`, { name: app.store_name })
    onDone()
  })
  const decline = () => act.run(async () => {
    await api.post(`/platform/store-applications/${app.id}/decline`)
    onDone()
  })
  return (
    <li className="inv-row inv-wrap store-req-row">
      <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{app.visitor_name.trim().charAt(0).toUpperCase()}</span>
      <div className="inv-main">
        <strong>{app.store_name}</strong>
        <span className="muted small">{app.visitor_name} · <bdi dir="ltr">{app.visitor_email}</bdi></span>
        <span className="muted small">{fmtDate(app.created_at)}</span>
      </div>
      <div className="inv-more store-req">
        {app.note && <p className="prewrap small" dir="auto">{app.note}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-sm" disabled={act.busy} onClick={approve}>{t('storeReq.approve')}</button>
          <button type="button" className="btn btn-sm btn-ghost" disabled={act.busy} onClick={decline}>{t('storeReq.decline')}</button>
        </div>
        <Msg error={act.error} />
      </div>
    </li>
  )
}

/** Visitors asking to open a warehouse: approve creates it, with the name and words they sent, and makes them its owner. */
export function StoreRequests({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<StoreApplication[]>('/platform/store-applications'), [])
  if (loading && !data) return <Loading inline />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  if (data.length === 0) return <Empty>{t('storeReq.none')}</Empty>
  return (
    <ul className="inv-list">
      {data.map(a => <RequestRow key={a.id} app={a} onDone={() => { reload(); onChanged() }} />)}
    </ul>
  )
}
