import { useState } from 'react'
import type { ReactNode } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Item, PlanRequest, StoreApplication, Trial } from '../../types'
import { fmtDate, fmtPrice, useAction, useAsync } from '../../util'
import { WarehouseLimitsEditor } from './LimitsEditor'
import { PLAN_NAME } from './PlansTab'
import { TrialForm } from './Trial'

/** Decline with an optional reason; the tick decides whether the person who asked is told it. */
export function DeclineForm({ url, onDone, onCancel }: { url: string; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [reason, setReason] = useState('')
  const [send, setSend] = useState(false)
  const act = useAction()
  const decline = () => act.run(async () => {
    await api.post(url, { reason: reason.trim(), send_reason: send })
    onDone()
  })
  return (
    <div className="form">
      <Field label={t('decline.reason')}><textarea rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} autoFocus /></Field>
      <label className="check"><input type="checkbox" checked={send} onChange={e => setSend(e.target.checked)} /> {t('decline.send')}</label>
      <div className="form-actions">
        <button type="button" className="btn btn-sm btn-danger" disabled={act.busy} onClick={decline}>{t('storeReq.decline')}</button>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </div>
  )
}

function RequestRow({ app, onDone }: { app: StoreApplication; onDone: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const approve = () => act.run(async () => {
    await api.post(`/platform/store-applications/${app.id}/approve`, { name: app.store_name })
    onDone()
  })
  const [declining, setDeclining] = useState(false)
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
        {declining ? (
          <DeclineForm url={`/platform/store-applications/${app.id}/decline`} onDone={onDone} onCancel={() => setDeclining(false)} />
        ) : (
          <div className="form-actions">
            <button type="button" className="btn btn-sm" disabled={act.busy} onClick={approve}>{t('storeReq.approve')}</button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => setDeclining(true)}>{t('storeReq.decline')}</button>
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </li>
  )
}

function Asked({ req }: { req: PlanRequest }) {
  const { t } = useI18n()
  return (
    <>
      {req.kind === 'plan' && req.plan && req.months ? (
        <>{t('planReq.plan', { plan: t(PLAN_NAME[req.plan]) })} · {t(`period.${req.months}`)} · <bdi dir="ltr">₪{req.price}</bdi></>
      ) : req.kind === 'custom' ? t('quota.custom') : t('planReq.quota')}
      {req.kind !== 'plan' && req.limit_key && <> · {t(`limits.${req.limit_key}`)}</>}
    </>
  )
}

// An owner asking for more trial time is answered by moving the date.
function RequestTrial({ wid, onSaved }: { wid: string; onSaved: () => void }) {
  const { data } = useAsync(() => api.get<Trial[]>('/platform/trials'), [])
  const trial = data?.find(x => x.warehouse_id === wid)
  return trial ? <TrialForm trial={trial} onSaved={onSaved} /> : null
}

/** An owner asking for more quota, a plan or a custom plan. A plan is approved as is; the others are answered by saving limits. */
function PlanRequestRow({ req, onDone }: { req: PlanRequest; onDone: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const [limits, setLimits] = useState(false)
  const [declining, setDeclining] = useState(false)
  const approve = () => act.run(async () => {
    await api.post(`/platform/plan-requests/${req.id}/approve`)
    onDone()
  })
  return (
    <li className="inv-row inv-wrap store-req-row">
      <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{req.warehouse_name.trim().charAt(0).toUpperCase()}</span>
      <div className="inv-main">
        <strong>{req.warehouse_name}</strong>
        <span className="small"><Asked req={req} /></span>
        <span className="muted small">{fmtDate(req.created_at)}</span>
      </div>
      <div className="inv-more store-req">
        {req.note && <p className="prewrap small" dir="auto">{req.note}</p>}
        {req.limit_key === 'trial' && !declining && <RequestTrial wid={req.warehouse_id} onSaved={onDone} />}
        {declining ? (
          <DeclineForm url={`/platform/plan-requests/${req.id}/decline`} onDone={onDone} onCancel={() => setDeclining(false)} />
        ) : limits ? (
          // Saving the limits closes the request on the server.
          <WarehouseLimitsEditor wid={req.warehouse_id} onDone={() => { setLimits(false); onDone() }} />
        ) : (
          <div className="form-actions">
            {req.kind === 'plan'
              ? <button type="button" className="btn btn-sm" disabled={act.busy} onClick={approve}>{t('planReq.approve')}</button>
              : !(req.kind === 'quota' && req.limit_key === 'trial') && <button type="button" className="btn btn-sm" disabled={act.busy} onClick={() => setLimits(true)}>{t('planReq.setLimits')}</button>}
            <button type="button" className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => setDeclining(true)}>{t('storeReq.decline')}</button>
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </li>
  )
}

/** A user's item waiting to be shown on the site. */
function ItemRow({ item, onDone }: { item: Item; onDone: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const [declining, setDeclining] = useState(false)
  const approve = () => act.run(async () => {
    await api.post(`/platform/pending-items/${item.id}/approve`)
    onDone()
  })
  return (
    <li className="inv-row inv-wrap store-req-row">
      <span className="inv-thumb">{item.photo_urls[0] ? <img src={imageSrc(item.photo_urls[0])} alt="" /> : <span className="thumb-empty" aria-hidden="true" />}</span>
      <div className="inv-main">
        <strong>{item.name}</strong>
        <span className="small">{t('pending.item')} · <bdi>{item.warehouse_name}</bdi> · <bdi>{fmtPrice(item.price, item.currency)}</bdi></span>
        <span className="muted small">{fmtDate(item.created_at)}</span>
      </div>
      <div className="inv-more store-req">
        {item.description && <p className="prewrap small" dir="auto">{item.description}</p>}
        {item.photo_urls.length > 1 && (
          <div className="pending-photos">{item.photo_urls.map(u => <a key={u} href={imageSrc(u)} target="_blank" rel="noreferrer"><img src={imageSrc(u)} alt="" /></a>)}</div>
        )}
        {declining ? (
          <DeclineForm url={`/platform/pending-items/${item.id}/decline`} onDone={onDone} onCancel={() => setDeclining(false)} />
        ) : (
          <div className="form-actions">
            <button type="button" className="btn btn-sm" disabled={act.busy} onClick={approve}>{t('planReq.approve')}</button>
            <button type="button" className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => setDeclining(true)}>{t('storeReq.decline')}</button>
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </li>
  )
}

/** One answered request: what was asked, the answer, when, and why if it was declined. */
function HistoryRow({ name, what, status, at, note, reason, sent }: {
  name: string; what: ReactNode; status: string; at: string; note: string; reason: string; sent: boolean
}) {
  const { t } = useI18n()
  return (
    <li className="inv-row inv-wrap store-req-row">
      <span className="inv-thumb inv-ic inv-initial" aria-hidden="true">{name.trim().charAt(0).toUpperCase()}</span>
      <div className="inv-main">
        <strong>{name}</strong>
        <span className="small">{what}</span>
        <span className="muted small"><b className={status === 'approved' ? 'req-ok' : 'req-no'}>{t(status === 'approved' ? 'history.approved' : 'history.declined')}</b> · {fmtDate(at)}</span>
      </div>
      {(note || reason) && (
        <div className="inv-more store-req">
          {note && <p className="prewrap small muted" dir="auto">{note}</p>}
          {reason && <p className="prewrap small" dir="auto"><b>{t(sent ? 'history.reasonSent' : 'history.reason')}:</b> {reason}</p>}
        </div>
      )}
    </li>
  )
}

function History() {
  const { t } = useI18n()
  const apps = useAsync(() => api.get<StoreApplication[]>('/platform/store-applications?decided=1'), [])
  const plans = useAsync(() => api.get<PlanRequest[]>('/platform/plan-requests?decided=1'), [])
  const error = apps.error || plans.error
  if ((apps.loading && !apps.data) || (plans.loading && !plans.data)) return <Loading inline />
  if (error || !apps.data || !plans.data) return <ErrorBox message={error} onRetry={() => { apps.reload(); plans.reload() }} />
  const rows = [
    ...apps.data.map(a => ({ id: a.id, at: a.decided_at ?? a.created_at, row: { name: a.store_name, what: <>{t('history.newWarehouse')} · {a.visitor_name}</>, status: a.status, note: a.note, reason: a.decline_reason, sent: a.reason_sent } })),
    ...plans.data.map(r => ({ id: r.id, at: r.decided_at ?? r.created_at, row: { name: r.warehouse_name, what: <Asked req={r} />, status: r.status, note: r.note, reason: r.decline_reason, sent: r.reason_sent } })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  if (rows.length === 0) return <Empty>{t('history.none')}</Empty>
  return <ul className="inv-list">{rows.map(x => <HistoryRow key={x.id} at={x.at} {...x.row} />)}</ul>
}

/** Visitors asking to open a warehouse (approve creates it and makes them its owner), and owners asking for more. */
export function StoreRequests({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const [history, setHistory] = useState(false)
  return (
    <>
      <div className="chips req-views" role="group">
        {[false, true].map(h => (
          <button key={String(h)} type="button" className={history === h ? 'chip is-active' : 'chip'} aria-pressed={history === h} onClick={() => setHistory(h)}>
            {t(h ? 'history.tab' : 'history.waiting')}
          </button>
        ))}
      </div>
      {history ? <History /> : <Waiting onChanged={onChanged} />}
    </>
  )
}

function Waiting({ onChanged }: { onChanged: () => void }) {
  const { t } = useI18n()
  const apps = useAsync(() => api.get<StoreApplication[]>('/platform/store-applications'), [])
  const plans = useAsync(() => api.get<PlanRequest[]>('/platform/plan-requests'), [])
  const items = useAsync(() => api.get<Item[]>('/platform/pending-items'), [])
  const error = apps.error || plans.error || items.error
  const reload = () => { apps.reload(); plans.reload(); items.reload() }
  if ((apps.loading && !apps.data) || (plans.loading && !plans.data) || (items.loading && !items.data)) return <Loading inline />
  if (error || !apps.data || !plans.data || !items.data) return <ErrorBox message={error} onRetry={reload} />
  if (apps.data.length + plans.data.length + items.data.length === 0) return <Empty>{t('storeReq.none')}</Empty>
  const done = () => { reload(); onChanged() }
  return (
    <ul className="inv-list">
      {apps.data.map(a => <RequestRow key={a.id} app={a} onDone={done} />)}
      {plans.data.map(r => <PlanRequestRow key={r.id} req={r} onDone={done} />)}
      {items.data.map(i => <ItemRow key={i.id} item={i} onDone={done} />)}
    </ul>
  )
}
