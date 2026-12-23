import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { ImageField } from '../../components/ImageFields'
import { useI18n } from '../../i18n'
import type { AdminRequest, RequestStatus } from '../../types'
import { fmtDate, fmtPrice, parsePrice, useAction, useAsync } from '../../util'

const TONE = { pending: 'warn', answered: 'ok', closed: 'muted' } as const
const STATUS_LABEL = { all: 'common.all', pending: 'adminReq.pending', answered: 'adminReq.answered', closed: 'adminReq.closed' } as const

function ReplyForm({ wid, req, onSaved, onCancel }: { wid: string; req: AdminRequest; onSaved: (r: AdminRequest) => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [message, setMessage] = useState(req.reply?.message ?? '')
  const [price, setPrice] = useState(req.reply?.price != null ? String(req.reply.price) : '')
  const [photo, setPhoto] = useState(req.reply?.photo_url ?? '')
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!message.trim()) return act.fail(t('adminReq.messageRequired'))
    const p = parsePrice(price)
    if (p.error) return act.fail(p.error)
    return act.run(async () => {
      const body: Record<string, unknown> = { message: message.trim(), price: p.value, photo_url: photo }
      if (p.value !== null && req.reply?.currency) body.currency = req.reply.currency
      onSaved(await api.put<AdminRequest>(`/admin/warehouses/${wid}/requests/${req.id}/reply`, body))
    })
  }

  return (
    <form className="form reply-form" onSubmit={submit} noValidate>
      <Field label={t('adminReq.replyLabel')}><textarea rows={4} value={message} onChange={e => setMessage(e.target.value)} /></Field>
      <Field label={t('adminReq.priceOptional')}><input dir="ltr" inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
      <ImageField label={t('image.photoOptional')} value={photo} onChange={setPhoto} />
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{act.busy ? t('common.sending') : req.reply ? t('adminReq.update') : t('adminReq.send')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function RequestsTab({ wid }: { wid: string }) {
  const { t, rich } = useI18n()
  const { data, error, loading, reload, mutate } = useAsync(() => api.get<AdminRequest[]>(`/admin/warehouses/${wid}/requests`), [wid])
  const [filter, setFilter] = useState<'all' | RequestStatus>('all')
  const [replying, setReplying] = useState('')
  const act = useAction()

  const replace = (r: AdminRequest) => mutate(list => list.map(x => (x.id === r.id ? r : x)))
  const setStatus = (r: AdminRequest, status: RequestStatus) =>
    act.run(async () => {
      replace(await api.patch<AdminRequest>(`/admin/warehouses/${wid}/requests/${r.id}/status`, { status }))
    })

  const shown = (data ?? []).filter(r => filter === 'all' || r.status === filter)

  return (
    <>
      <h2>{t('adminReq.title')}</h2>
      <div className="seg" role="group" aria-label={t('adminReq.filter')}>
        {(['all', 'pending', 'answered', 'closed'] as const).map(f => (
          <button key={f} type="button" className={filter === f ? 'is-active' : ''} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {t(STATUS_LABEL[f])}
          </button>
        ))}
      </div>
      <Msg error={act.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && shown.length === 0 && <Empty>{t('adminReq.none')}</Empty>}
      <div className="stack">
        {shown.map(r => (
          <article key={r.id} className="card request">
            <p className="eyebrow">
              {fmtDate(r.created_at)} · <Badge tone={TONE[r.status]}>{t(STATUS_LABEL[r.status])}</Badge>
            </p>
            <p className="small">
              <strong>{r.visitor_name}</strong> · <a href={`mailto:${r.visitor_email}`}><bdi dir="ltr">{r.visitor_email}</bdi></a>
            </p>
            {r.item && <p className="small">{rich('requests.about', [c => <a href={`#/item/${r.item!.id}`}><bdi>{c}</bdi></a>], { name: r.item.name })}</p>}
            <p className="prewrap" dir="auto">{r.description}</p>
            {r.reply && (
              <div className="reply">
                <p className="eyebrow">{t('adminReq.yourReply', { date: fmtDate(r.reply.updated_at) })}</p>
                <p className="prewrap" dir="auto">{r.reply.message}</p>
                {r.reply.price !== null && <p className="price"><bdi>{fmtPrice(r.reply.price, r.reply.currency)}</bdi></p>}
                {r.reply.photo_url && <img className="reply-img" src={imageSrc(r.reply.photo_url)} alt={t('adminReq.replyPhotoAlt')} loading="lazy" />}
              </div>
            )}
            {replying === r.id ? (
              <ReplyForm
                wid={wid}
                req={r}
                onCancel={() => setReplying('')}
                onSaved={u => {
                  replace(u)
                  setReplying('')
                }}
              />
            ) : (
              <div className="row">
                <button type="button" className="btn btn-sm" onClick={() => setReplying(r.id)}>{r.reply ? t('adminReq.editReply') : t('adminReq.reply')}</button>
                {r.status === 'closed' ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(r, r.reply ? 'answered' : 'pending')} disabled={act.busy}>{t('adminReq.reopen')}</button>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setStatus(r, 'closed')} disabled={act.busy}>{t('adminReq.close')}</button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  )
}
