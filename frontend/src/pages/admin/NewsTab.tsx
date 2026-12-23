import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { ImageField } from '../../components/ImageFields'
import type { Announcement } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'

function NewsForm({ wid, news, onDone, onCancel }: { wid: string; news: Announcement | null; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(news?.title ?? '')
  const [body, setBody] = useState(news?.body ?? '')
  const [image, setImage] = useState(news?.image_url ?? '')
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail('Title is required.')
    if (!body.trim()) return act.fail('Text is required.')
    return act.run(async () => {
      const payload = { title: title.trim(), body: body.trim(), image_url: image }
      if (news) await api.put<Announcement>(`/admin/warehouses/${wid}/announcements/${news.id}`, payload)
      else await api.post<Announcement>(`/admin/warehouses/${wid}/announcements`, payload)
      onDone()
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <h3>{news ? 'Edit announcement' : 'New announcement'}</h3>
      <Field label="Title"><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label="Text"><textarea rows={6} value={body} onChange={e => setBody(e.target.value)} /></Field>
      <ImageField label="Image" value={image} onChange={setImage} />
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save announcement'}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>Cancel</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

export default function NewsTab({ wid }: { wid: string }) {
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
        <h2>News</h2>
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>+ New announcement</button>
      </div>
      <Msg error={del.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>No announcements yet.</Empty>}
      <div className="stack">
        {data?.map(n => (
          <article key={n.id} className="card row-card">
            {n.image_url && <img className="thumb-img" src={imageSrc(n.image_url)} alt="" loading="lazy" />}
            <div className="grow">
              <p className="eyebrow">{fmtDate(n.published_at)}</p>
              <h3>{n.title}</h3>
              <p className="muted small clamp">{n.body}</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(n)}>Edit</button>
                {confirmId === n.id ? (
                  <>
                    <span className="small">Delete this announcement?</span>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(n.id)} disabled={del.busy}>{del.busy ? 'Deleting…' : 'Yes, delete'}</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(n.id)}>Delete</button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
