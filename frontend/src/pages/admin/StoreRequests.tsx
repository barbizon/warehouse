import { useState } from 'react'
import { api } from '../../api'
import { Empty, ErrorBox, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { PlanRequest, StoreApplication } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'
import { WarehouseLimitsEditor } from './LimitsEditor'
import { PLAN_NAME } from './PlansTab'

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

/** An owner asking for more quota, a plan or a custom plan. A plan is approved as is; the others are answered by saving limits. */
function PlanRequestRow({ req, onDone }: { req: PlanRequest; onDone: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const [limits, setLimits] = useState(false)
  const decide = (what: 'approve' | 'decline') => act.run(async () => {
    await api.post(`/platform/plan-requests/${req.id}/${what}`)
    onDone()
  })
  return (
    <li className="inv-row inv-wrap store-req-row">
      <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{req.warehouse_name.trim().charAt(0).toUpperCase()}</span>
      <div className="inv-main">
        <strong>{req.warehouse_name}</strong>
        <span className="small">
          {req.kind === 'plan' && req.plan && req.months ? (
            <>{t('planReq.plan', { plan: t(PLAN_NAME[req.plan]) })} · {t(`period.${req.months}`)} · {t('quota.perMonth', { price: req.price ?? 0 })}</>
          ) : req.kind === 'custom' ? t('quota.custom') : t('planReq.quota')}
          {req.kind !== 'plan' && req.limit_key && <> · {t(`limits.${req.limit_key}`)}</>}
        </span>
        <span className="muted small">{fmtDate(req.created_at)}</span>
      </div>
      <div className="inv-more store-req">
        {req.note && <p className="prewrap small" dir="auto">{req.note}</p>}
        {limits ? (
          // Saving the limits closes the request on the server.
          <WarehouseLimitsEditor wid={req.warehouse_id} onDone={() => { setLimits(false); onDone() }} />
        ) : (
          <div className="form-actions">
            {req.kind === 'plan'
              ? <button type="button" className="btn btn-sm" disabled={act.busy} onClick={() => decide('approve')}>{t('planReq.approve')}</button>
              : <button type="button" className="btn btn-sm" disabled={act.busy} onClick={() => setLimits(true)}>{t('planReq.setLimits')}</button>}
            <button type="button" className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => decide('decline')}>{t('storeReq.decline')}</button>
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </li>
  )
}

/** Visitors asking to open a warehouse (approve creates it and makes them its owner), and owners asking for more. */
export function StoreRequests({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const apps = useAsync(() => api.get<StoreApplication[]>('/platform/store-applications'), [])
  const plans = useAsync(() => api.get<PlanRequest[]>('/platform/plan-requests'), [])
  const error = apps.error || plans.error
  const reload = () => { apps.reload(); plans.reload() }
  if ((apps.loading && !apps.data) || (plans.loading && !plans.data)) return <Loading inline />
  if (error || !apps.data || !plans.data) return <ErrorBox message={error} onRetry={reload} />
  if (apps.data.length + plans.data.length === 0) return <Empty>{t('storeReq.none')}</Empty>
  const done = () => { reload(); onChanged() }
  return (
    <ul className="inv-list">
      {apps.data.map(a => <RequestRow key={a.id} app={a} onDone={done} />)}
      {plans.data.map(r => <PlanRequestRow key={r.id} req={r} onDone={done} />)}
    </ul>
  )
}
