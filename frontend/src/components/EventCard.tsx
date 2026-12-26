import { useState } from 'react'
import { api, imageSrc } from '../api'
import { loginHref, currentPath } from '../router'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { useAsked } from '../asked'
import { RatingSummary, TrustedBadge } from './Trust'
import type { WarehouseEvent } from '../types'
import { fmtRange, fmtSaleDay, fmtSaleHours, useAction } from '../util'
import { Badge, Msg } from './Feedback'

export function EventCard({ event, showWarehouse = false, compact = false, tile = false, noImage = false }: { event: WarehouseEvent; showWarehouse?: boolean; compact?: boolean; tile?: boolean; noImage?: boolean }) {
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

  // Interested: a round thumbs-up icon, filled once marked. Underneath: the word, unless a question
  // about the sale has a state to show; that badge sits apart, below the button.
  const star = (
    <span className="int-ic" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 11v9H4v-9z" /><path d="M7 11l4-7a2 2 0 0 1 2.8 2.2L13 10h5.5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.3 20H7" />
      </svg>
    </span>
  )
  const askedChip = asked && <span className={`asked-chip is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>
  const label = !askedChip && <span className="int-label">{t('event.imComing')}</span>
  const rsvp = !cancelled && user ? (
    <button type="button" className={interested ? 'int-btn is-on' : 'int-btn'} aria-pressed={interested} aria-label={t('event.imComing')} disabled={act.busy} onClick={toggle}>{star}{label}</button>
  ) : !cancelled && !user ? (
    <a className="int-btn" href={loginHref(currentPath())}>{star}{label}</a>
  ) : null
  const end = (rsvp || askedChip) && <div className="int-end">{rsvp}{askedChip}</div>
  // Full card: the icon alone, without its word, sitting on the photo's bottom edge.
  const iconOnly = !cancelled && (user ? (
    <button type="button" className={interested ? 'int-btn int-solo is-on' : 'int-btn int-solo'} aria-pressed={interested} aria-label={t('event.imComing')} title={t('event.imComing')} disabled={act.busy} onClick={toggle}>{star}</button>
  ) : (
    <a className="int-btn int-solo" href={loginHref(currentPath())} aria-label={t('event.imComing')} title={t('event.imComing')}>{star}</a>
  ))
  const photo = !noImage && ev.image_url

  // Home-page tile (two per row, like items): photo with the interested button and rating on it, then title,
  // warehouse and the date on two lines, so no text is cut.
  if (tile) {
    return (
      <article className={`sale-tile${cancelled ? ' is-cancelled' : ''}${ev.notice ? ' is-notice' : ''}`}>
        <div className="sale-tile-photo">
          <a href={`#/sale/${ev.id}`} tabIndex={-1} aria-hidden="true">
            {ev.image_url ? <img src={imageSrc(ev.image_url)} alt="" loading="lazy" /> : (
              <span className="sale-tile-noimg"><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg></span>
            )}
          </a>
          {iconOnly}
          {ev.warehouse_rating_count > 0 && <span className="card-rating"><RatingSummary avg={ev.warehouse_rating_avg} count={ev.warehouse_rating_count} /></span>}
          {asked && <span className={`asked-tag is-${asked}`}>{t(asked === 'replied' ? 'asked.replied' : 'asked.waiting')}</span>}
        </div>
        <div className="sale-tile-info">
          {ev.notice && <NoticeTag />}
          <h3><a className="event-link" href={`#/sale/${ev.id}`}>{ev.title}</a></h3>
          {showWarehouse && <p className="sale-tile-wh"><bdi>{ev.warehouse_name}</bdi>{ev.warehouse_trusted && <TrustedBadge />}</p>}
          {!ev.starts_at && ev.address && <p className="sale-tile-addr"><bdi>{ev.address}</bdi></p>}
          {(cancelled || ev.starts_at) && <p className="sale-tile-when">
            {cancelled ? <Badge tone="warn">{t('event.cancelled')}</Badge> : <>
              <span>{fmtSaleDay(ev.starts_at)}</span>
              <span className="sale-tile-hours"><bdi dir="ltr">{fmtSaleHours(ev.starts_at, ev.ends_at)}</bdi></span>
            </>}
          </p>}
          {ev.coming_count > 0 && <p className="sale-tile-count">{t('event.coming', { count: ev.coming_count })}</p>}
        </div>
        <Msg error={act.error} />
      </article>
    )
  }

  // Home-page row: poster, title and the button on top; date and interest on one line underneath, so the height never changes.
  if (compact) {
    return (
      <article className="card sale-row">
        <div className="sale-row-top">
          {ev.image_url && (
            <span className="sale-row-pic">
              <a href={`#/sale/${ev.id}`} tabIndex={-1} aria-hidden="true"><img className="sale-row-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" /></a>
              <RatingSummary avg={ev.warehouse_rating_avg} count={ev.warehouse_rating_count} />
            </span>
          )}
          <div className="sale-row-text">
            {ev.notice && <NoticeTag />}
            <h3><a className="event-link" href={`#/sale/${ev.id}`}>{ev.title}</a></h3>
            {showWarehouse && (
              <p className="muted small sale-row-wh">
                <bdi>{ev.warehouse_name}</bdi>
                {ev.warehouse_trusted && <TrustedBadge />}
              </p>
            )}
            {!ev.image_url && <RatingSummary avg={ev.warehouse_rating_avg} count={ev.warehouse_rating_count} />}
          </div>
          {end}
        </div>
        <p className="sale-row-when">
          {ev.starts_at && <>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></svg>
            <span className="sale-row-date">{fmtRange(ev.starts_at, ev.ends_at)}</span>
          </>}
          {cancelled ? <Badge tone="warn">{t('event.cancelled')}</Badge> : ev.coming_count > 0 && <span className="sale-row-count">{t('event.coming', { count: ev.coming_count })}</span>}
        </p>
        <Msg error={act.error} />
      </article>
    )
  }

  return (
    <article className="card event">
      {photo && (
        <div className="event-photo">
          <img className="event-img" src={imageSrc(ev.image_url)} alt="" loading="lazy" />
          {iconOnly}
        </div>
      )}
      <div className="event-body">
        {(ev.starts_at || cancelled) && <p className="eyebrow">
          {fmtRange(ev.starts_at, ev.ends_at)}
          {cancelled && <>{ev.starts_at && ' · '}<Badge tone="warn">{t('event.cancelled')}</Badge></>}
        </p>}
        <h3>{ev.title}</h3>
        {showWarehouse && (
          <p className="muted">
            {rich('event.at', [c => <a href={`#/w/${ev.warehouse_slug}`}><bdi>{c}</bdi></a>], { warehouse: ev.warehouse_name })}
          </p>
        )}
        {ev.description && <p className="prewrap" dir="auto">{ev.description}</p>}
        {ev.coming_count > 0 && <p className="muted small">{t('event.coming', { count: ev.coming_count })}</p>}

        {(askedChip || (!photo && iconOnly)) && (
          <div className="rsvp" role="group" aria-label={t('event.rsvpAria', { title: ev.title })}>
            {!photo && iconOnly}{askedChip}
          </div>
        )}
        <Msg error={act.error} />
      </div>
    </article>
  )
}

/** Small label for a post that is a message (e.g. looking for resellers), not a sale. */
function NoticeTag() {
  const { t } = useI18n()
  return (
    <span className="notice-tag" role="img" aria-label={t('notice.tag')} title={t('notice.tag')}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></svg>
    </span>
  )
}
