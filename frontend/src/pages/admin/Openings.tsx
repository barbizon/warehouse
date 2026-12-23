import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Badge, Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { ImageField } from '../../components/ImageFields'
import type { Attendee, EventStatus, WarehouseEvent } from '../../types'
import { fmtDateTime, fmtRange, fromLocalInput, toLocalInput, useAction, useAsync } from '../../util'

const TONE = { draft: 'muted', published: 'ok', cancelled: 'warn' } as const

function EventForm({ wid, event, onDone, onCancel }: { wid: string; event: WarehouseEvent | null; onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState(event?.title ?? '')
  const [description, setDescription] = useState(event?.description ?? '')
  const [image, setImage] = useState(event?.image_url ?? '')
  const [starts, setStarts] = useState(toLocalInput(event?.starts_at))
  const [ends, setEnds] = useState(toLocalInput(event?.ends_at))
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'draft')
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail('Title is required.')
    if (!starts) return act.fail('Start date and time is required.')
    if (ends && new Date(ends) < new Date(starts)) return act.fail('The end must be after the start.')
    return act.run(async () => {
      const body = {
        title: title.trim(),
        description: description.trim(),
        image_url: image,
        starts_at: fromLocalInput(starts),
        ends_at: ends ? fromLocalInput(ends) : null,
        status,
      }
      if (event) await api.put<WarehouseEvent>(`/admin/warehouses/${wid}/events/${event.id}`, body)
      else await api.post<WarehouseEvent>(`/admin/warehouses/${wid}/events`, body)
      onDone()
    })
  }

  return (
    <form className="form panel" onSubmit={submit} noValidate>
      <h3>{event ? 'Edit opening' : 'New opening'}</h3>
      <Field label="Title"><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label="Description"><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <div className="two">
        <Field label="Starts"><input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></Field>
        <Field label="Ends (optional)"><input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
      </div>
      <Field label="Status">
        <select value={status} onChange={e => setStatus(e.target.value as EventStatus)}>
          <option value="draft">Draft (hidden)</option>
          <option value="published">Published</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </Field>
      <ImageField label="Image" value={image} onChange={setImage} />
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? 'Saving…' : 'Save opening'}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>Cancel</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

function Attendance({ wid, event }: { wid: string; event: WarehouseEvent }) {
  const { data, error, loading, reload } = useAsync(() => api.get<Attendee[]>(`/admin/warehouses/${wid}/events/${event.id}/attendance`), [wid, event.id])
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  const coming = data.filter(a => a.status === 'coming').length
  return (
    <div className="attendance">
      <p className="small"><strong>{coming}</strong> coming · <strong>{data.length - coming}</strong> can't come · {data.length} {data.length === 1 ? 'reply' : 'replies'}</p>
      {data.length === 0 ? (
        <p className="muted small">No replies yet.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Status</th><th>Updated</th></tr></thead>
            <tbody>
              {data.map(a => (
                <tr key={a.visitor_email}>
                  <td>{a.visitor_name}</td>
                  <td><a href={`mailto:${a.visitor_email}`}>{a.visitor_email}</a></td>
                  <td>{a.status === 'coming' ? <Badge tone="ok">Coming</Badge> : <Badge tone="muted">Can't come</Badge>}</td>
                  <td>{fmtDateTime(a.updated_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function Openings({ wid }: { wid: string }) {
  const { data, error, loading, reload } = useAsync(() => api.get<WarehouseEvent[]>(`/admin/warehouses/${wid}/events`), [wid])
  const [editing, setEditing] = useState<WarehouseEvent | 'new' | null>(null)
  const [openAtt, setOpenAtt] = useState('')
  const [confirmId, setConfirmId] = useState('')
  const del = useAction()

  const remove = (id: string) =>
    del.run(async () => {
      await api.del(`/admin/warehouses/${wid}/events/${id}`)
      setConfirmId('')
      reload()
    })

  if (editing) {
    return (
      <EventForm
        wid={wid}
        event={editing === 'new' ? null : editing}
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
        <h2>Openings</h2>
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>+ New opening</button>
      </div>
      <Msg error={del.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>No openings yet.</Empty>}
      <div className="stack">
        {data?.map(ev => (
          <article key={ev.id} className="card row-card">
            {ev.image_url && <img className="thumb-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" />}
            <div className="grow">
              <p className="eyebrow">{fmtRange(ev.starts_at, ev.ends_at)} · <Badge tone={TONE[ev.status]}>{ev.status}</Badge></p>
              <h3>{ev.title}</h3>
              <p className="muted small">{ev.coming_count} coming · {ev.not_coming_count} can't come</p>
              <div className="row">
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(ev)}>Edit</button>
                <button type="button" className="btn btn-sm btn-ghost" aria-expanded={openAtt === ev.id} onClick={() => setOpenAtt(openAtt === ev.id ? '' : ev.id)}>
                  {openAtt === ev.id ? 'Hide attendance' : 'Attendance'}
                </button>
                {confirmId === ev.id ? (
                  <>
                    <span className="small">Delete this opening?</span>
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(ev.id)} disabled={del.busy}>{del.busy ? 'Deleting…' : 'Yes, delete'}</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>Keep</button>
                  </>
                ) : (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId(ev.id)}>Delete</button>
                )}
              </div>
              {openAtt === ev.id && <Attendance wid={wid} event={ev} />}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
