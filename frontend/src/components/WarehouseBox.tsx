import { WarehouseLogo } from './WarehouseLogo'
import { useState } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import type { Warehouse } from '../types'
import { useAsync } from '../util'
import { RateSeller, TrustedBadge } from './Trust'
import { useSession } from '../session'
import { OpenStatus } from './OpenStatus'
import type { OpenRange } from '../hours'

/** The item's warehouse: name and a link to its page always shown; details open on tap. */
/** showHours: false on a sale without dates, so the warehouse's hours are not read as the sale's. */
export function WarehouseBox({ slug, name, showHours = true }: { slug: string; name: string; showHours?: boolean }) {
  const { t } = useI18n()
  const { user } = useSession()
  const [open, setOpen] = useState(false)
  const { data: w } = useAsync(() => api.get<Warehouse>(`/warehouses/${slug}`), [slug])
  const { data: hours } = useAsync(() => api.get<OpenRange[]>(`/warehouses/${slug}/hours`), [slug])
  const hasDetails = !!w && !!(w.tagline || w.address || w.description)

  return (
    <section className={open ? 'wh-box is-open' : 'wh-box'}>
      <div className="wh-box-head">
        <button type="button" className="wh-box-toggle" aria-expanded={open} disabled={!hasDetails} onClick={() => setOpen(v => !v)}>
          {w?.logo_url ? <WarehouseLogo url={w.logo_url} className="is-sm" /> : (
            <span className="wh-box-ic" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>
            </span>
          )}
          <span className="wh-box-text">
            <span className="wh-box-line">
              <span className="wh-box-name"><bdi>{name}</bdi></span>
              {w?.trusted && <TrustedBadge />}
            </span>
            {showHours && hours && <OpenStatus hours={hours} />}
          </span>
          {hasDetails && <span className="wh-box-chev" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg></span>}
        </button>
      </div>
      {open && w && (
        <div className="wh-box-body">
          {w.tagline && <p className="wh-box-tag">{w.tagline}</p>}
          {w.address && <p className="muted small">{w.address}</p>}
          {w.description && <p className="prewrap small" dir="auto">{w.description}</p>}
        </div>
      )}
      {w && <RateSeller slug={slug} own={user?.warehouse_id === w.id} />}
      <a className="wh-box-more" href={`#/w/${slug}`}>
        <span className="wh-more-ic" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>
        </span>
        <span>{t('itemPage.warehousePage')}</span>
      </a>
    </section>
  )
}
