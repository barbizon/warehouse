import { useState } from 'react'
import { api, imageSrc } from '../api'
import { loginHref, currentPath } from '../router'
import { useSession } from '../session'
import type { RsvpStatus, WarehouseEvent } from '../types'
import { fmtRange, useAction } from '../util'
import { Badge, Msg } from './Feedback'

export function EventCard({ event, showWarehouse = false }: { event: WarehouseEvent; showWarehouse?: boolean }) {
  const { user } = useSession()
  const [ev, setEv] = useState(event)
  const act = useAction()

  const rsvp = (status: RsvpStatus) =>
    act.run(async () => {
      setEv(await api.put<WarehouseEvent>(`/events/${ev.id}/rsvp`, { status }))
    })

  const cancelled = ev.status === 'cancelled'

  return (
    <article className="card event">
      {ev.image_url && <img className="event-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" />}
      <div className="event-body">
        <p className="eyebrow">
          {fmtRange(ev.starts_at, ev.ends_at)}
          {cancelled && <> · <Badge tone="warn">Cancelled</Badge></>}
        </p>
        <h3>{ev.title}</h3>
        {showWarehouse && (
          <p className="muted">
            at <a href={`#/w/${ev.warehouse_slug}`}>{ev.warehouse_name}</a>
          </p>
        )}
        {ev.description && <p className="prewrap">{ev.description}</p>}
        <p className="muted small">
          {ev.coming_count} coming{ev.not_coming_count > 0 ? ` · ${ev.not_coming_count} can't come` : ''}
        </p>

        {!cancelled && user?.role === 'visitor' && (
          <div className="rsvp" role="group" aria-label={`RSVP for ${ev.title}`}>
            <button type="button" className={ev.my_status === 'coming' ? 'btn btn-sm is-selected' : 'btn btn-sm btn-ghost'} aria-pressed={ev.my_status === 'coming'} disabled={act.busy} onClick={() => rsvp('coming')}>
              I'm coming
            </button>
            <button type="button" className={ev.my_status === 'not_coming' ? 'btn btn-sm is-selected' : 'btn btn-sm btn-ghost'} aria-pressed={ev.my_status === 'not_coming'} disabled={act.busy} onClick={() => rsvp('not_coming')}>
              Can't come
            </button>
          </div>
        )}
        {!cancelled && !user && (
          <p className="small">
            <a href={loginHref(currentPath())}>Sign in</a> to let them know if you're coming.
          </p>
        )}
        <Msg error={act.error} />
      </div>
    </article>
  )
}
