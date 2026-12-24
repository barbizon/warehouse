import { useState } from 'react'
import { api, imageSrc } from '../api'
import { loginHref, currentPath } from '../router'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { useAsked } from '../asked'
import type { WarehouseEvent } from '../types'
import { fmtRange, useAction } from '../util'
import { Badge, Msg } from './Feedback'

export function EventCard({ event, showWarehouse = false, compact = false }: { event: WarehouseEvent; showWarehouse?: boolean; compact?: boolean }) {
  const { user } = useSession()
  const { t, rich } = useI18n()
  const [ev, setEv] = useState(event)
  const act = useAction()
  const asked = useAsked().get(event.id)

  // One toggle: interested, or no answer at all.
  const interested = ev.my_status === 'coming'
  const toggle = () =>
    act.run(async () => {
      setEv(interested
        ? await api.del<WarehouseEvent>(`/events/${ev.id}/rsvp`)
        : await api.put<WarehouseEvent>(`/events/${ev.id}/rsvp`, { status: 'coming' }))
    })

  const cancelled = ev.status === 'cancelled'

  const rsvp = !cancelled && user?.role === 'visitor' ? (
    <button type="button" className={interested ? 'btn btn-sm is-selected' : 'btn btn-sm btn-ghost'} aria-pressed={interested} disabled={act.busy} onClick={toggle}>
      {interested && <span aria-hidden="true">✓ </span>}{t('event.imComing')}
    </button>
  ) : !cancelled && !user ? (
    <a className="btn btn-sm btn-ghost" href={loginHref(currentPath())}>{t('event.imComing')}</a>
  ) : null

  // Home-page row: poster, title and the button on top; date and interest on one line underneath, so the height never changes.
  if (compact) {
    return (
      <article className="card sale-row">
        <div className="sale-row-top">
          {ev.image_url && <a href={`#/sale/${ev.id}`} tabIndex={-1} aria-hidden="true"><img className="sale-row-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" /></a>}
          <div className="sale-row-text">
            <h3><a className="event-link" href={`#/sale/${ev.id}`}>{ev.title}</a>{asked && <span className={`asked-chip is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>}</h3>
            <p className="muted small">
              {showWarehouse ? ev.warehouse_name : t('sale.pricesOnSite')}{ev.photo_urls.length > 1 ? ` · ${t('sale.photoCount', { count: ev.photo_urls.length })}` : ''}
            </p>
          </div>
          {rsvp}
        </div>
        <p className="sale-row-when">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
          <span className="sale-row-date">{fmtRange(ev.starts_at, ev.ends_at)}</span>
          {cancelled ? <Badge tone="warn">{t('event.cancelled')}</Badge> : ev.coming_count > 0 && <span className="sale-row-count">{t('event.coming', { count: ev.coming_count })}</span>}
        </p>
        <Msg error={act.error} />
      </article>
    )
  }

  return (
    <article className="card event">
      {ev.image_url && <img className="event-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" />}
      <div className="event-body">
        <p className="eyebrow">
          {fmtRange(ev.starts_at, ev.ends_at)}
          {cancelled && <> · <Badge tone="warn">{t('event.cancelled')}</Badge></>}
        </p>
        <h3>{ev.title}{asked && <span className={`asked-chip is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>}</h3>
        {showWarehouse && (
          <p className="muted">
            {rich('event.at', [c => <a href={`#/w/${ev.warehouse_slug}`}><bdi>{c}</bdi></a>], { warehouse: ev.warehouse_name })}
          </p>
        )}
        {ev.description && <p className="prewrap" dir="auto">{ev.description}</p>}
        {ev.coming_count > 0 && <p className="muted small">{t('event.coming', { count: ev.coming_count })}</p>}

        {rsvp && <div className="rsvp" role="group" aria-label={t('event.rsvpAria', { title: ev.title })}>{rsvp}</div>}
        <Msg error={act.error} />
      </div>
    </article>
  )
}
