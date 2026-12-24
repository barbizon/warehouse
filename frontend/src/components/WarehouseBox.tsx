import { useState } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import type { Warehouse } from '../types'
import { useAsync } from '../util'

/** The item's warehouse: name and a link to its other items always shown; details open on tap. */
export function WarehouseBox({ slug, name }: { slug: string; name: string }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const { data: w } = useAsync(() => api.get<Warehouse>(`/warehouses/${slug}`), [slug])
  const hasDetails = !!w && !!(w.tagline || w.address || w.description)

  return (
    <section className={open ? 'wh-box is-open' : 'wh-box'}>
      <div className="wh-box-head">
        <button type="button" className="wh-box-toggle" aria-expanded={open} disabled={!hasDetails} onClick={() => setOpen(v => !v)}>
          <span className="wh-box-ic" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>
          </span>
          <span className="wh-box-name"><bdi>{name}</bdi></span>
          {hasDetails && <svg className="wh-box-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>}
        </button>
      </div>
      {open && w && (
        <div className="wh-box-body">
          {w.tagline && <p className="wh-box-tag">{w.tagline}</p>}
          {w.address && <p className="muted small">{w.address}</p>}
          {w.description && <p className="prewrap small" dir="auto">{w.description}</p>}
        </div>
      )}
      <a className="wh-box-more" href={`#/w/${slug}/collection`}>
        <span className="wh-more-ic" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></svg>
        </span>
        <span>{t('itemPage.moreItems')}</span>
      </a>
      <a className="wh-box-more" href={`#/w/${slug}`}>
        <span className="wh-more-ic" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10 12 4l9 6v10H3z" /><path d="M9 20v-6h6v6" /></svg>
        </span>
        <span>{t('itemPage.warehousePage')}</span>
      </a>
    </section>
  )
}
