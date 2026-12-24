import { useState } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import type { Rating } from '../types'
import { useAsync } from '../util'
import { Msg } from './Feedback'

/** "Trusted seller" label, set by the main admin. */
export function TrustedBadge() {
  const { t } = useI18n()
  return (
    <span className="trusted" title={t('trust.hint')}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 8.2 7 10 4-1.8 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></svg>
      {t('trust.label')}
    </span>
  )
}

const STAR = 'm12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z'

/** Compact average: ★ 4.5 (12). Nothing until someone rated. */
export function RatingSummary({ avg, count }: { avg: number; count: number }) {
  const { t } = useI18n()
  if (count === 0) return null
  return (
    <span className="rating-sum" aria-label={t('rate.summary', { avg: avg.toFixed(1), count })}>
      <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} /></svg>
      {avg.toFixed(1)} <span className="muted">({count})</span>
    </span>
  )
}

/** Warehouse page: the average, and five stars to give or change your own rating. */
export function RateSeller({ slug, own }: { slug: string; own: boolean }) {
  const { t } = useI18n()
  const { user } = useSession()
  const { data, reload } = useAsync(() => api.get<Rating>(`/warehouses/${slug}/rating`), [slug, user?.id])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [shown, setShown] = useState<Rating | null>(null)
  const r = shown ?? data
  const rate = async (stars: number) => {
    setBusy(true)
    setErr('')
    try { setShown(await api.put<Rating>(`/warehouses/${slug}/rating`, { stars })) } catch (e) { setErr((e as Error).message); reload() }
    setBusy(false)
  }
  if (!r) return null
  return (
    <div className="rate">
      <RatingSummary avg={r.rating_avg} count={r.rating_count} />
      {user && !own && (
        <div className="rate-stars" role="group" aria-label={t('rate.yours')}>
          <span className="muted small">{t(r.mine ? 'rate.yours' : 'rate.ask')}</span>
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} type="button" className={r.mine && n <= r.mine ? 'star is-on' : 'star'} disabled={busy} onClick={() => rate(n)} aria-label={t('rate.stars', { n })} aria-pressed={r.mine === n}>
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d={STAR} /></svg>
            </button>
          ))}
        </div>
      )}
      {user && own && <span className="muted small">{t('rate.own')}</span>}
      {!user && <a className="muted small" href={`#/login?next=${encodeURIComponent('/w/' + slug)}`}>{t('rate.signIn')}</a>}
      <Msg error={err} />
    </div>
  )
}
