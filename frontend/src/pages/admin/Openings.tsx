import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PhotoListField } from '../../components/ImageFields'
import { MapPicker } from '../../components/MapPicker'
import type { Place } from '../../components/MapPicker'
import { useI18n } from '../../i18n'
import { PencilIcon, PeopleIcon, TrashIcon } from '../../components/Icons'
import type { Attendee, EventStatus, WarehouseEvent } from '../../types'
import { fmtDateTime, fmtRange, fromLocalInput, toLocalInput, useAction, useAsync } from '../../util'

const STATUS_LABEL = { draft: 'estatus.draft', published: 'estatus.published', cancelled: 'estatus.cancelled' } as const

function EventForm({ wid, event, onDone, onCancel }: { wid: string; event: WarehouseEvent | null; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [title, setTitle] = useState(event?.title ?? '')
  const [description, setDescription] = useState(event?.description ?? '')
  const [photos, setPhotos] = useState<string[]>(event?.photo_urls ?? [])
  const [questions, setQuestions] = useState(event?.questions_allowed ?? true)
  const [starts, setStarts] = useState(toLocalInput(event?.starts_at))
  const [ends, setEnds] = useState(toLocalInput(event?.ends_at))
  const [status, setStatus] = useState<EventStatus>(event?.status ?? 'draft')
  const [place, setPlace] = useState<Place>({ address: event?.address ?? '', lat: event?.lat ?? null, lng: event?.lng ?? null })
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail(t('openings.titleRequired'))
    if (!starts) return act.fail(t('openings.startRequired'))
    if (ends && new Date(ends) < new Date(starts)) return act.fail(t('openings.endBeforeStart'))
    return act.run(async () => {
      const body = {
        title: title.trim(),
        description: description.trim(),
        photo_urls: photos,
        questions_allowed: questions,
        address: place.address.trim(),
        lat: place.lat,
        lng: place.lng,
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
      <h3>{event ? t('openings.edit') : t('openings.new')}</h3>
      <Field label={t('common.title')}><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label={t('common.description')}><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <div className="two">
        <Field label={t('openings.starts')}><input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></Field>
        <Field label={t('openings.ends')}><input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
      </div>
      <Field label={t('common.status')}>
        <select value={status} onChange={e => setStatus(e.target.value as EventStatus)}>
          <option value="draft">{t('openings.draft')}</option>
          <option value="published">{t('openings.published')}</option>
          <option value="cancelled">{t('openings.cancelled')}</option>
        </select>
      </Field>
      <MapPicker value={place} onChange={setPlace} />
      <PhotoListField label={t('sale.photos')} value={photos} onChange={setPhotos} />
      <label className="check small"><input type="checkbox" checked={questions} onChange={e => setQuestions(e.target.checked)} /> {t('questions.allow')}</label>
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('openings.save')}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

function Attendance({ wid, event }: { wid: string; event: WarehouseEvent }) {
  const { t, rich } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Attendee[]>(`/admin/warehouses/${wid}/events/${event.id}/attendance`), [wid, event.id])
  if (loading && !data) return <Loading inline />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  const people = data.filter(a => a.status === 'coming')
  return (
    <div className="attendance">
      <p className="small"><strong>{t('event.coming', { count: people.length })}</strong></p>
      {people.length === 0 ? (
        <p className="muted small">{t('att.none')}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>{t('common.name')}</th><th>{t('common.email')}</th><th>{t('att.updated')}</th></tr></thead>
            <tbody>
              {people.map(a => (
                <tr key={a.visitor_email}>
                  <td>{a.visitor_name}</td>
                  <td><a href={`mailto:${a.visitor_email}`}><bdi dir="ltr">{a.visitor_email}</bdi></a></td>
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
  const { t } = useI18n()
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
      <div className="section-head tab-head">
        <button type="button" className="btn btn-sm" onClick={() => setEditing('new')}>{t('openings.add')}</button>
      </div>
      <Msg error={del.error} />
      {loading && !data && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.length === 0 && <Empty>{t('openings.none')}</Empty>}
      <ul className="inv-list">
        {data?.map(ev => (
          <li key={ev.id} className="inv-row inv-wrap">
            <span className="inv-thumb">
              {ev.image_url ? <img src={imageSrc(ev.image_url)} alt="" loading="lazy" /> : <span className="thumb-empty" aria-hidden="true" />}
            </span>
            <div className="inv-main">
              <strong>{ev.title}</strong>
              <span className="muted small inv-meta">
                <span className={`inv-status is-${ev.status}`}>{t(STATUS_LABEL[ev.status])}</span>
                <span>{fmtRange(ev.starts_at, ev.ends_at)}</span>
                {ev.coming_count > 0 && <span>{t('event.coming', { count: ev.coming_count })}</span>}
              </span>
            </div>
            {confirmId === ev.id ? (
              <div className="inv-confirm">
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(ev.id)} disabled={del.busy}>{del.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>{t('common.keep')}</button>
              </div>
            ) : (
              <div className="inv-actions">
                <button type="button" className={openAtt === ev.id ? 'icon-btn is-on' : 'icon-btn'} aria-expanded={openAtt === ev.id} onClick={() => setOpenAtt(openAtt === ev.id ? '' : ev.id)}
                  aria-label={`${t('openings.attendance')}: ${ev.title}`} title={t('openings.attendance')}><PeopleIcon /></button>
                <button type="button" className="icon-btn" onClick={() => setEditing(ev)} aria-label={`${t('common.edit')}: ${ev.title}`} title={t('common.edit')}><PencilIcon /></button>
                <button type="button" className="icon-btn" onClick={() => setConfirmId(ev.id)} aria-label={`${t('common.delete')}: ${ev.title}`} title={t('common.delete')}><TrashIcon /></button>
              </div>
            )}
            {openAtt === ev.id && <div className="inv-more"><Attendance wid={wid} event={ev} /></div>}
          </li>
        ))}
      </ul>
    </>
  )
}
