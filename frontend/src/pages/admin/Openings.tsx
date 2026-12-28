import { useState } from 'react'
import type { FormEvent } from 'react'
import { api, imageSrc } from '../../api'
import { Empty, ErrorBox, Field, Loading, Msg } from '../../components/Feedback'
import { PhotoListField } from '../../components/ImageFields'
import { useMorePhotos, usePhotoLimit, useStandingAllowed } from './LimitsEditor'
import { MapPicker } from '../../components/MapPicker'
import { useLimitGate, useSalesOff } from '../../components/QuotaDialog'
import type { Place } from '../../components/MapPicker'
import { useI18n } from '../../i18n'
import { useSession } from '../../session'
import { PromoteButton } from '../../components/Promote'
import { PencilIcon, TrashIcon } from '../../components/Icons'
import type { Attendee, EventStatus, WarehouseEvent } from '../../types'
import { fmtRange, fromLocalInput, toLocalInput, useAction, useAsync } from '../../util'

const STATUS_LABEL = { draft: 'estatus.draft', published: 'estatus.published', cancelled: 'estatus.cancelled' } as const

// Next week at the same time, as many weeks ahead as needed to land in the future.
function nextWeek(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  const week = 7 * 24 * 3600 * 1000
  do d.setTime(d.getTime() + week)
  while (d.getTime() < Date.now())
  return d.toISOString()
}

/** `copyOf`: a new sale with the same details as an earlier one; the times move a week ahead. */
function EventForm({ wid, event, copyOf, onDone, onCancel }: { wid: string; event: WarehouseEvent | null; copyOf?: WarehouseEvent; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const src = event ?? copyOf ?? null
  const startsCopy = copyOf ? nextWeek(copyOf.starts_at) : null
  const endsCopy = copyOf && copyOf.starts_at && copyOf.ends_at && startsCopy ? new Date(new Date(startsCopy).getTime() + (new Date(copyOf.ends_at).getTime() - new Date(copyOf.starts_at).getTime())).toISOString() : null
  const [title, setTitle] = useState(src?.title ?? '')
  const [description, setDescription] = useState(src?.description ?? '')
  const maxPhotos = usePhotoLimit(wid)
  const morePhotos = useMorePhotos(wid, maxPhotos)
  const [photos, setPhotos] = useState<string[]>(src?.photo_urls ?? [])
  const [questions, setQuestions] = useState(src?.questions_allowed ?? true)
  const [notice, setNotice] = useState(src?.notice ?? false)
  const [starts, setStarts] = useState(toLocalInput(copyOf ? startsCopy : event?.starts_at))
  const [ends, setEnds] = useState(toLocalInput(copyOf ? endsCopy : event?.ends_at))
  const canStanding = useStandingAllowed(wid)
  const [status, setStatus] = useState<EventStatus>(copyOf ? 'published' : event?.status ?? 'draft')
  const [place, setPlace] = useState<Place>({ address: src?.address ?? '', lat: src?.lat ?? null, lng: src?.lng ?? null })
  const act = useAction()

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return act.fail(t('openings.titleRequired'))
    const noDates = canStanding && !starts
    if (!noDates && !starts) return act.fail(t('openings.startRequired'))
    if (noDates && ends) return act.fail(t('openings.startRequired'))
    if (!noDates && ends && new Date(ends) < new Date(starts)) return act.fail(t('openings.endBeforeStart'))
    return act.run(async () => {
      const body = {
        title: title.trim(),
        description: description.trim(),
        photo_urls: photos,
        questions_allowed: questions,
        notice,
        address: place.address.trim(),
        lat: place.lat,
        lng: place.lng,
        starts_at: noDates ? null : fromLocalInput(starts),
        ends_at: noDates || !ends ? null : fromLocalInput(ends),
        status,
      }
      if (event) await api.put<WarehouseEvent>(`/admin/warehouses/${wid}/events/${event.id}`, body)
      else await api.post<WarehouseEvent>(`/admin/warehouses/${wid}/events`, body)
      onDone()
    })
  }

  return (
    <form className="form panel cols" onSubmit={submit} noValidate>
      <h3>{event ? t('openings.edit') : copyOf ? t('openings.repeatTitle') : t('openings.new')}</h3>
      {copyOf && <p className="muted small">{t('openings.repeatHint')}</p>}
      <Field label={t('common.title')}><input value={title} onChange={e => setTitle(e.target.value)} /></Field>
      <Field label={t('common.status')}>
        <select value={status} onChange={e => setStatus(e.target.value as EventStatus)}>
          <option value="draft">{t('openings.draft')}</option>
          <option value="published">{t('openings.published')}</option>
          <option value="cancelled">{t('openings.cancelled')}</option>
        </select>
      </Field>
      <Field label={t('common.description')}><textarea rows={4} value={description} onChange={e => setDescription(e.target.value)} /></Field>
      <div className="two">
        <Field label={t('openings.starts')}><input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></Field>
        <Field label={t('openings.ends')}><input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
      </div>
      {canStanding && <p className="muted small field-note">{t('sale.datesOptional')}</p>}
      <MapPicker value={place} onChange={setPlace} />
      <PhotoListField label={t('sale.photos')} value={photos} onChange={setPhotos} max={maxPhotos} onMore={morePhotos} />
      <label className="check small"><input type="checkbox" checked={questions} onChange={e => setQuestions(e.target.checked)} /> {t('questions.allow')}</label>
      <label className="check small"><input type="checkbox" checked={notice} onChange={e => setNotice(e.target.checked)} /> {t('notice.toggle')}</label>
      <div className="form-actions">
        <button className="btn" type="submit" disabled={act.busy}>{act.busy ? t('common.saving') : t('openings.save')}</button>
        <button className="btn btn-ghost" type="button" onClick={onCancel} disabled={act.busy}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

function Attendance({ wid, event }: { wid: string; event: WarehouseEvent }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<Attendee[]>(`/admin/warehouses/${wid}/events/${event.id}/attendance`), [wid, event.id])
  if (loading && !data) return <Loading inline />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  const people = data.filter(a => a.status === 'coming')
  return (
    <div className="attendance">
      {people.length === 0 ? (
        <p className="muted small">{t('att.none')}</p>
      ) : (
        <ul className="att-list">
          {people.map(a => (
            <li key={a.visitor_email}>
              <strong>{a.visitor_name}</strong>
              <a className="muted small" href={`mailto:${a.visitor_email}`}><bdi dir="ltr">{a.visitor_email}</bdi></a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function Openings({ wid }: { wid: string }) {
  const { t } = useI18n()
  const superadmin = useSession().user?.role === 'superadmin'
  const { data, error, loading, reload } = useAsync(() => api.get<WarehouseEvent[]>(`/admin/warehouses/${wid}/events`), [wid])
  const [editing, setEditing] = useState<WarehouseEvent | 'new' | null>(null)
  const [repeating, setRepeating] = useState<WarehouseEvent | null>(null)
  const full = useLimitGate(wid)
  const salesOff = useSalesOff(wid)
  // A new sale starts as a draft, so only the monthly limit stops it here; a repeat is published right away.
  const add = async () => { if (!(await full('sales_per_month'))) setEditing('new') }
  const repeat = async (ev: WarehouseEvent) => { if (!(await full('sales_per_month', 'max_active_sales'))) setRepeating(ev) }
  const [openAtt, setOpenAtt] = useState('')
  const [confirmId, setConfirmId] = useState('')
  const del = useAction()

  const remove = (id: string) =>
    del.run(async () => {
      await api.del(`/admin/warehouses/${wid}/events/${id}`)
      setConfirmId('')
      reload()
    })

  if (repeating) {
    return (
      <EventForm
        wid={wid}
        event={null}
        copyOf={repeating}
        onCancel={() => setRepeating(null)}
        onDone={() => {
          setRepeating(null)
          reload()
        }}
      />
    )
  }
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
        {salesOff ? <span className="muted small">{t('sales.ownerOff')}</span> : <button type="button" className="btn btn-sm" onClick={add}>{t('openings.add')}</button>}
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
                {ev.starts_at && <span>{fmtRange(ev.starts_at, ev.ends_at)}</span>}
                {ev.coming_count > 0 && (
                  <button type="button" className="link-btn" aria-expanded={openAtt === ev.id} onClick={() => setOpenAtt(openAtt === ev.id ? '' : ev.id)}>
                    {t('event.coming', { count: ev.coming_count })}
                  </button>
                )}
              </span>
            </div>
            {confirmId === ev.id ? (
              <div className="inv-confirm">
                <button type="button" className="btn btn-sm btn-danger" onClick={() => remove(ev.id)} disabled={del.busy}>{del.busy ? t('common.deleting') : t('common.yesDelete')}</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmId('')} disabled={del.busy}>{t('common.keep')}</button>
              </div>
            ) : (
              <div className="inv-actions">
                {superadmin && <PromoteButton kind="sale" id={ev.id} name={ev.title} />}
                <button type="button" className="icon-btn" onClick={() => setEditing(ev)} aria-label={`${t('common.edit')}: ${ev.title}`} title={t('common.edit')}><PencilIcon /></button>
                {!salesOff && <button type="button" className="icon-btn" onClick={() => repeat(ev)} aria-label={`${t('openings.repeat')}: ${ev.title}`} title={t('openings.repeat')}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4" /><path d="M3 11V9a3 3 0 0 1 3-3h15" /><path d="M7 22l-4-4 4-4" /><path d="M21 13v2a3 3 0 0 1-3 3H3" /></svg>
                </button>}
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
