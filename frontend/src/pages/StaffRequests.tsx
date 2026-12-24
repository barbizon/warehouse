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

function ReplyForm({ req, onSaved, onCancel }: { req: AdminRequest; onSaved: (r: AdminRequest) => void; onCancel: () => void }) {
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
      onSaved(await api.put<AdminRequest>(`/admin/requests/${req.id}/reply`, body))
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
        <p>{user ? <span className="muted">{t('admin.staffOnly')}</span> : rich('admin.staffRequired', [c => <a href={loginHref('/admin/requests')}>{c}</a>])}</p>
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
  const [replying, setReplying] = useState('')
  const act = useAction()

  const replace = (r: AdminRequest) => mutate(list => list.map(x => (x.id === r.id ? r : x)))
  const setStatus = (r: AdminRequest, status: RequestStatus) =>
    act.run(async () => {
      replace(await api.patch<AdminRequest>(`/admin/requests/${r.id}/status`, { status }))
    })

  const shown = (data ?? []).filter(r => filter === 'all' || r.status === filter)

  return (
    <>
      <header className="page-head req-head">
        <h1>{t(embedded ? 'requests.title' : 'staffReq.title')}</h1>
        <div className="seg" role="group" aria-label={t('adminReq.filter')}>
        {(['all', 'pending', 'answered', 'closed'] as const).map(f => (
          <button key={f} type="button" className={filter === f ? 'is-active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(STATUS_LABEL[f])}
          </button>
        ))}
        </div>
      </header>
      {owner && <PushPanel hint={t('staffReq.pushHint')} />}
      {mine && <><h2 className="req-sub">{t('requests.mine')}</h2>{mine}<h2 className="req-sub">{t('requests.toAnswer')}</h2></>}
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>{t('adminReq.none')}</Empty>}
      <div className="req-list">
        {shown.map(r => (
          <article key={r.id} className="req">
            <div className="req-top">
              <span className="req-who"><strong>{r.visitor_name}</strong>{r.visitor_email && <a className="muted" href={`mailto:${r.visitor_email}`}><bdi dir="ltr">{r.visitor_email}</bdi></a>}</span>
              <span className="req-end">
                  {(!owner || r.item || r.sale) && (r.status === 'closed' ? (
                  <button type="button" className="link-btn" onClick={() => setStatus(r, r.replies.length ? 'answered' : 'pending')} disabled={act.busy}>{t('adminReq.reopen')}</button>
                ) : (
                  <button type="button" className="link-btn" onClick={() => setStatus(r, 'closed')} disabled={act.busy}>{t('adminReq.close')}</button>
                ))}
                <Badge tone={TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
              </span>
            </div>
            <p className="req-meta muted small">
              {r.item ? <a href={`#/item/${r.item.id}`}><bdi>{r.item.name}</bdi></a>
                : r.sale ? <a href={`#/sale/${r.sale.id}`}><bdi>{r.sale.name}</bdi></a> : t('staffReq.general')} · {fmtDate(r.created_at)}
            </p>
            <p className="req-text prewrap" dir="auto">{r.description}</p>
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
              owner && r.status !== 'closed' && (
                <div className="req-actions">
                  <button type="button" className="btn btn-sm" onClick={() => setReplying(r.id)}>{r.replies.length ? t('adminReq.editReply') : t('adminReq.reply')}</button>
                </div>
              )
            )}
          </article>
        ))}
      </div>
    </>
  )
}
