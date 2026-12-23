import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { ImageField } from '../../components/ImageFields'
import { useI18n } from '../../i18n'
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

  return (
    <>
      <div className="section-head">
        <h2>{t('adminNews.title')}</h2>
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>{t('adminNews.add')}</button>
      </div>
      <Msg error={del.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('adminNews.none')}</Empty>}
      <div className="stack">
        {data?.map(n => (
          <article key={n.id} className="card row-card">
            {n.image_url && <img className="thumb-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
            <div className="grow">
              <p className="eyebrow">{fmtDate(n.published_at)}</p>
              <h3>{n.title}</h3>
              <p className="muted small clamp" dir="auto">{n.body}</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(n)}>{t('common.edit')}</button>
                {confirmId === n.id ? (
                  <>
                    <span className="small">{t('adminNews.confirmDelete')}</span>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(n.id)} disabled={del.busy}>{del.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>{t('common.keep')}</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(n.id)}>{t('common.delete')}</button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
