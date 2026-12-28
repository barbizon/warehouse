import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api, imageSrc } from '../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../components/Feedback'
import { ImageField } from '../components/ImageFields'
import { PushPanel } from '../components/PushPanel'
import { useI18n } from '../i18n'
import { loginHref } from '../router'
import { isStaff, useSession } from '../session'
import type { AdminRequest, RequestStatus, User } from '../types'
import { fmtDate, fmtPrice, parsePrice, useAction, useAsync } from '../util'

/** Tells the header to re-count unseen requests. */
export const REQUESTS_SEEN = 'warehouse:requests-seen'

const TONE = { pending: 'warn', answered: 'ok', closed: 'muted' } as const
const STATUS_LABEL = { all: 'common.all', pending: 'adminReq.pending', answered: 'adminReq.answered', closed: 'adminReq.closed' } as const

export function ReplyForm({ req, onSaved, onCancel, url = `/admin/requests/${req.id}/reply` }: { req: AdminRequest; onSaved: (r: AdminRequest) => void; onCancel: () => void; url?: string }) {
  const { t } = useI18n()
  const mine = req.replies[0]
  const [message, setMessage] = useState(mine?.message ?? '')
  const [price, setPrice] = useState(mine?.price != null ? String(mine.price) : '')
  const [photo, setPhoto] = useState(mine?.photo_url ?? '')
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!message.trim()) return act.fail(t('adminReq.messageRequired'))
    const p = parsePrice(price)
    if (p.error) return act.fail(p.error)
    return act.run(async () => {
      const body: Record<string, unknown> = { message: message.trim(), price: p.value, photo_url: photo }
      if (p.value !== null && mine?.currency) body.currency = mine.currency
      onSaved(await api.put<AdminRequest>(url, body))
    })
  }

  return (
    <form className="form reply-form" onSubmit={submit} noValidate>
      <Field label={t('adminReq.replyLabel')}><textarea rows={4} value={message} onChange={e => setMessage(e.target.value)} /></Field>
      <Field label={t('adminReq.priceOptional')}><input dir="ltr" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
      <ImageField label={t('image.photoOptional')} value={photo} onChange={setPhoto} />
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? t('common.sending') : mine ? t('adminReq.update') : t('adminReq.send')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function StaffRequests({ embedded = false, mine = null }: { embedded?: boolean; mine?: ReactNode }) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  if (!user || !isStaff(user)) {
    return (
      <>
        <h1>{t('staffReq.title')}</h1>
        <p>{user ? <span className="muted">{t('admin.staffOnly')}</span> : rich('admin.staffRequired', [c => <a href={loginHref('/requests')}>{c}</a>])}</p>
      </>
    )
  }
  return <List user={user} embedded={embedded} mine={mine} />
}

// General requests and questions about this owner's items. Owners answer; the main admin sees every answer and closes requests.
function List({ user, embedded, mine }: { user: User; embedded: boolean; mine: ReactNode }) {
  const { t, rich } = useI18n()
  const owner = user.role === 'owner'
  const { data, error, loading, reload, mutate } = useAsync(() => api.get<AdminRequest[]>('/admin/requests'), [])
  useEffect(() => {
    api.post('/admin/requests/seen').then(() => window.dispatchEvent(new Event(REQUESTS_SEEN)), () => {})
  }, [])
  const [filter, setFilter] = useState<'all' | RequestStatus>('all')
  const [view, setView] = useState<'in' | 'mine'>('in')
  const [replying, setReplying] = useState('')
  const act = useAction()

  const replace = (r: AdminRequest) => mutate(list => list.map(x => (x.id === r.id ? r : x)))
  const setStatus = (r: AdminRequest, status: RequestStatus) =>
    act.run(async () => {
      replace(await api.patch<AdminRequest>(`/admin/requests/${r.id}/status`, { status }))
    })

  const shown = (data ?? []).filter(r => filter === 'all' || r.status === filter)
  const pendingCount = (data ?? []).filter(r => r.status === 'pending').length

  return (
    <>
      <header className="page-head req-head">
        <div className="title-row">
          <h1>{t(embedded ? 'requests.title' : 'staffReq.title')}</h1>
          <p className="tab-desc">{t('tabDesc.requests')}</p>
        </div>
      </header>
      {mine && (
        <div className="seg req-view" role="tablist">
          <button type="button" role="tab" className={view === 'in' ? 'is-active' : ''} aria-selected={view === 'in'} onClick={() => setView('in')}>
            {t('requests.toMe')}{pendingCount > 0 && <span className="seg-count">{pendingCount}</span>}
          </button>
          <button type="button" role="tab" className={view === 'mine' ? 'is-active' : ''} aria-selected={view === 'mine'} onClick={() => setView('mine')}>{t('requests.mine')}</button>
        </div>
      )}
      {view === 'mine' && mine}
      {view === 'in' && <>
      <div className="chips req-filter" role="group" aria-label={t('adminReq.filter')}>
        {(['pending', 'answered', 'closed'] as const).map(f => (
          <button key={f} type="button" className={filter === f ? 'chip is-active' : 'chip'} aria-pressed={filter === f} onClick={() => setFilter(filter === f ? 'all' : f)}>
            {t(STATUS_LABEL[f])}
          </button>
        ))}
      </div>
      {owner && <PushPanel hint={t('staffReq.pushHint')} />}
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>{t('adminReq.none')}</Empty>}
      <div className="req-list">
        {shown.map(r => (
          <article key={r.id} className="req">
            <div className="req-top">
              <span className="req-avatar" aria-hidden="true">{r.visitor_name.trim().charAt(0).toUpperCase()}</span>
              <span className="req-who">
                <strong><bdi>{r.visitor_name}</bdi></strong>
                <span className="muted small">
                  {r.item ? <a href={`#/item/${r.item.id}`}><bdi>{r.item.name}</bdi></a>
                    : r.sale ? <a href={`#/sale/${r.sale.id}`}><bdi>{r.sale.name}</bdi></a> : t('staffReq.general')}
                </span>
              </span>
              <span className="req-state">
                <Badge tone={TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
                <span className="muted small">{fmtDate(r.created_at)}</span>
              </span>
            </div>
            <p className="req-text req-bubble prewrap" dir="auto">{r.description}</p>
            {r.replies.map(rp => (
              <div key={rp.warehouse_slug} className="req-reply">
                <p className="req-meta muted small">
                  {owner ? t('adminReq.yourReply', { date: fmtDate(rp.updated_at) }) : t('requests.replyFrom', { name: rp.warehouse_name, date: fmtDate(rp.updated_at) })}
                  {rp.price !== null && <span className="price-chip"><bdi>{fmtPrice(rp.price, rp.currency)}</bdi></span>}
                </p>
                <p className="prewrap" dir="auto">{rp.message}</p>
                {rp.photo_url && <img className="reply-img" src={imageSrc(rp.photo_url)} alt={t('adminReq.replyPhotoAlt')} loading="lazy" />}
              </div>
            ))}
            {replying === r.id ? (
              <ReplyForm
                req={r}
                onCancel={() => setReplying('')}
                onSaved={u => {
                  replace(u)
                  setReplying('')
                }}
              />
            ) : (
              <div className="req-actions">
                {owner && r.status !== 'closed' && (
                  <button type="button" className="act-btn is-main" onClick={() => setReplying(r.id)}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 5 5v6" /></svg>
                    {r.replies.length ? t('adminReq.editReply') : t('adminReq.reply')}
                  </button>
                )}
                {r.visitor_email && (
                  <a className="act-btn" href={`mailto:${r.visitor_email}`} title={r.visitor_email}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
                    {t('adminReq.email')}
                  </a>
                )}
                {(!owner || r.item || r.sale) && (
                  <button type="button" className="act-btn" disabled={act.busy} onClick={() => setStatus(r, r.status === 'closed' ? (r.replies.length ? 'answered' : 'pending') : 'closed')}>
                    {r.status === 'closed'
                      ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
                      : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>}
                    {t(r.status === 'closed' ? 'adminReq.reopen' : 'adminReq.close')}
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
      </>}
    </>
  )
}
