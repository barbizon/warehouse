import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { ImageField } from '../../components/ImageFields'
import { useI18n } from '../../i18n'
import { useFeatures } from './LimitsEditor'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import type { Announcement } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'

function NewsForm({ wid, news, onDone, onCancel }: { wid: string; news: Announcement | null; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [title, setTitle] = useState(news?.title ?? '')
  const [body, setBody] = useState(news?.body ?? '')
  const [image, setImage] = useState(news?.image_url ?? '')
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail(t('openings.titleRequired'))
    if (!body.trim()) return act.fail(t('adminNews.textRequired'))
    return act.run(async () => {
      const payload = { title: title.trim(), body: body.trim(), image_url: image }
      if (news) await api.put<Announcement>(`/admin/warehouses/${wid}/announcements/${news.id}`, payload)
      else await api.post<Announcement>(`/admin/warehouses/${wid}/announcements`, payload)
      onDone()
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <h3>{news ? t('adminNews.edit') : t('adminNews.new')}</h3>
      <Field label={t('common.title')}><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label={t('adminNews.text')}><textarea rows={6} value={body} onChange={e => setBody(e.target.value)} /></Field>
      <ImageField label={t('image.label')} value={image} onChange={setImage} />
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('adminNews.save')}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function NewsTab({ wid }: { wid: string }) {
  const { t } = useI18n()
  const features = useFeatures(wid)
  const { data, error, loading, reload } = useAsync(() => api.get<Announcement[]>(`/admin/warehouses/${wid}/announcements`), [wid])
  const [editing, setEditing] = useState<Announcement | 'new' | null>(null)
  const [confirmId, setConfirmId] = useState('')
  const del = useAction()

  const remove = (id: string) =>
    del.run(async () => {
      await api.del(`/admin/warehouses/${wid}/announcements/${id}`)
      setConfirmId('')
      reload()
    })

  if (editing) {
    return (
      <NewsForm
        wid={wid}
        news={editing === 'new' ? null : editing}
        onCancel={() => setEditing(null)}
        onDone={() => {
          setEditing(null)
          reload()
        }}
      />
    )
  }

  if (features && !features.news) return <p className="msg plans-note">{t('plans.noNews')}</p>
  return (
    <>
      <div className="section-head tab-head">
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>{t('adminNews.add')}</button>
      </div>
      <Msg error={del.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('adminNews.none')}</Empty>}
      <ul className="inv-list">
        {data?.map(n => (
          <li key={n.id} className="inv-row">
            <span className="inv-thumb">
              {n.image_url ? <img src={imageSrc(n.image_url)} alt="" loading="lazy" /> : <span className="thumb-empty" aria-hidden="true" />}
            </span>
            <div className="inv-main">
              <strong>{n.title}</strong>
              <span className="muted small inv-clip" dir="auto">{fmtDate(n.published_at)} · {n.body}</span>
            </div>
            {confirmId === n.id ? (
              <div className="inv-confirm">
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(n.id)} disabled={del.busy}>{del.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>{t('common.keep')}</button>
              </div>
            ) : (
              <div className="inv-actions">
                <button type="button" className="icon-btn" onClick={() => setEditing(n)} aria-label={`${t('common.edit')}: ${n.title}`} title={t('common.edit')}><PencilIcon /></button>
                <button type="button" className="icon-btn" onClick={() => setConfirmId(n.id)} aria-label={`${t('common.delete')}: ${n.title}`} title={t('common.delete')}><TrashIcon /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
