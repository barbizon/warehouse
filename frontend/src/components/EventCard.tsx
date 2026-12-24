import { useState } from 'react'
import { api, imageSrc } from '../api'
import { loginHref, currentPath } from '../router'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import type { WarehouseEvent } from '../types'
import { fmtRange, useAction } from '../util'
import { Badge, Msg } from './Feedback'

export function EventCard({ event, showWarehouse = false, compact = false }: { event: WarehouseEvent; showWarehouse?: boolean; compact?: boolean }) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [ev, setEv] = useState(event)
  const act = useAction()

  // One toggle: interested, or no answer at all.
  const interested = ev.my_status === 'coming'
  const toggle = () =>
    act.run(async () => {
      setEv(interested
        ? await api.del<WarehouseEvent>(`/events/${ev.id}/rsvp`)
        : await api.put<WarehouseEvent>(`/events/${ev.id}/rsvp`, { status: 'coming' }))
    })

  const cancelled = ev.status === 'cancelled'

  return (
    <article className={compact ? 'card event event-compact' : 'card event'}>
      {ev.image_url && (compact
        ? <a href={`#/sale/${ev.id}`} tabIndex={-1} aria-hidden="true"><img className="event-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" /></a>
        : <img className="event-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" />)}
      <div className="event-body">
        <p className="eyebrow">
          {fmtRange(ev.starts_at, ev.ends_at)}
          {cancelled && <> · <Badge tone="warn">{t('event.cancelled')}</Badge></>}
        </p>
        <h3>{compact ? <a className="event-link" href={`#/sale/${ev.id}`}>{ev.title}</a> : ev.title}</h3>
        {compact && <p className="muted small">{t('sale.pricesOnSite')}{ev.photo_urls.length > 1 ? ` · ${t('sale.photoCount', { count: ev.photo_urls.length })}` : ''}</p>}
        {showWarehouse && (
          <p className="muted">
            {rich('event.at', [c => <a href={`#/w/${ev.warehouse_slug}`}><bdi>{c}</bdi></a>], { warehouse: ev.warehouse_name })}
          </p>
        )}
        {!compact && ev.description && <p className="prewrap" dir="auto">{ev.description}</p>}
        {(ev.coming_count > 0 || !compact) && (
          <p className="muted small">
            {t('event.coming', { count: ev.coming_count })}{ev.not_coming_count > 0 ? ` · ${t('event.notComing', { count: ev.not_coming_count })}` : ''}
          </p>
        )}

        {!cancelled && user?.role === 'visitor' && (
          <div className="rsvp" role="group" aria-label={t('event.rsvpAria', { title: ev.title })}>
            <button type="button" className={interested ? 'btn btn-sm is-selected' : 'btn btn-sm btn-ghost'} aria-pressed={interested} disabled={act.busy} onClick={toggle}>
              {interested && <span aria-hidden="true">✓ </span>}{t('event.imComing')}
            </button>
          </div>
        )}
        {!cancelled && !user && (
          <div className="rsvp">
            <a className="btn btn-sm btn-ghost" href={loginHref(currentPath())}>{t('event.imComing')}</a>
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </article>
  )
}
