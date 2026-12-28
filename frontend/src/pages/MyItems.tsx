import { useState } from 'react'
import { api, errMsg, imageSrc } from '../api'
import { useCategories } from '../categories'
import { Badge, Empty, ErrorBox, Loading, Msg } from '../components/Feedback'
import { PencilIcon, TrashIcon } from '../components/Icons'
import { PushPanel } from '../components/PushPanel'
import { useI18n } from '../i18n'
import { loginHref } from '../router'
import { useMyItems } from '../seller'
import { useSession } from '../session'
import type { AdminRequest, Item } from '../types'
import { fmtPrice, useAction } from '../util'
import { ItemForm } from './admin/Inventory'
import { ReplyForm } from './StaffRequests'

const STATE = { pending: ['warn', 'myItems.waiting'], approved: ['ok', 'myItems.live'], declined: ['sold', 'myItems.declined'] } as const

/** A user without a warehouse: their items, and the questions people ask about them. */
export default function MyItems() {
  const { t } = useI18n()
  const cat = useCategories()
  const { user } = useSession()
  const { data, error, reload } = useMyItems()
  const [editing, setEditing] = useState<Item | 'new' | null>(null)
  const [confirmId, setConfirmId] = useState('')
  const [replying, setReplying] = useState('')
  const act = useAction()

  if (!user) return <p><a href={loginHref('/my-items')}>{t('nav.signIn')}</a></p>
  if (error && !data) return <ErrorBox message={errMsg(error)} onRetry={reload} />
  if (!data) return <Loading />

  if (editing) {
    return (
      <ItemForm wid="" base="/me/items" photos={data.max_photos} item={editing === 'new' ? null : editing}
        onCancel={() => setEditing(null)} onDone={() => { setEditing(null); reload() }} />
    )
  }

  const toggle = (it: Item) => act.run(async () => {
    await api.patch(`/me/items/${it.id}/status`, { status: it.status === 'sold' ? 'available' : 'sold' })
    reload()
  })
  const remove = (id: string) => act.run(async () => {
    await api.del(`/me/items/${id}`)
    setConfirmId('')
    reload()
  })
  const answered = (r: AdminRequest) => { setReplying(''); if (r) reload() }

  return (
    <>
      <div className="section-head tab-head tab-head-split">
        <h1>{t('myItems.title')}</h1>
        {data.open && <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>{t('inventory.add')}</button>}
      </div>
      <p className="muted small">{t('myItems.hint')}</p>
      <PushPanel hint={t('myItems.pushHint')} />
      <Msg error={act.error} />
      {data.items.length === 0 && <Empty>{t('inventory.none')}</Empty>}
      <ul className="inv-list">
        {data.items.map(it => {
          const [tone, label] = STATE[it.approval]
          const thumb = it.photo_urls[0] ? <img src={imageSrc(it.photo_urls[0])} alt="" loading="lazy" /> : <span className="thumb-empty" aria-hidden="true" />
          return (
            <li key={it.id} className="inv-row inv-wrap">
              {it.approval === 'approved' ? <a href={`#/item/${it.id}`} className="inv-thumb" aria-label={it.name}>{thumb}</a> : <span className="inv-thumb">{thumb}</span>}
              <div className="inv-main">
                <strong>{it.name}</strong>
                <span className="muted small">{it.category !== 'unspecified' && <>{cat.name(it.category)} · </>}<bdi>{fmtPrice(it.price, it.currency)}</bdi></span>
                <span><Badge tone={tone}>{t(label)}</Badge></span>
                {it.approval === 'declined' && it.decline_reason && <span className="small prewrap" dir="auto">{it.decline_reason}</span>}
              </div>
              {confirmId === it.id ? (
                <div className="inv-confirm">
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(it.id)} disabled={act.busy}>{t('common.yesDelete')}</button>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={act.busy}>{t('common.keep')}</button>
                </div>
              ) : (
                <div className="inv-actions">
                  <button type="button" className={`inv-status ${it.status === 'sold' ? 'is-sold' : 'is-ok'}`} onClick={() => toggle(it)} disabled={act.busy}
                    title={it.status === 'sold' ? t('inventory.markAvailable') : t('inventory.markSold')}>
                    {it.status === 'sold' ? t('item.sold') : t('item.available')}
                  </button>
                  <button type="button" className="icon-btn" onClick={() => setEditing(it)} aria-label={`${t('common.edit')}: ${it.name}`} title={t('common.edit')}><PencilIcon /></button>
                  <button type="button" className="icon-btn" onClick={() => setConfirmId(it.id)} aria-label={`${t('common.delete')}: ${it.name}`} title={t('common.delete')}><TrashIcon /></button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {data.questions.length > 0 && (
        <>
          <h2>{t('myItems.questions')}</h2>
          <div className="req-list">
            {data.questions.map(r => (
              <article key={r.id} className="req">
                <p className="muted small"><bdi>{r.visitor_name}</bdi>{r.item && <> · <bdi>{r.item.name}</bdi></>}</p>
                <p className="req-text req-bubble prewrap" dir="auto">{r.description}</p>
                {r.replies.map(rp => <div key={rp.warehouse_slug} className="req-reply"><p className="prewrap" dir="auto">{rp.message}</p></div>)}
                {replying === r.id ? (
                  <ReplyForm req={r} url={`/me/items/questions/${r.id}/reply`} onSaved={answered} onCancel={() => setReplying('')} />
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setReplying(r.id)}>{t(r.replies.length ? 'adminReq.update' : 'myItems.answer')}</button>
                )}
              </article>
            ))}
          </div>
        </>
      )}
    </>
  )
}
