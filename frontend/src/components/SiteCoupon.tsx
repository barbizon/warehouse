import { useEffect, useState } from 'react'
import { api } from '../api'
import { getLocale, useI18n } from '../i18n'
import type { Item } from '../types'
import { fmtPrice, useAction } from '../util'

const usedKey = (id: string) => `warehouse.discountUsed.${id}`

/** Site discount coupon: shown to the seller at the stall. A ticking clock shows it is live, not a screenshot. */
export function SiteCoupon({ item }: { item: Item }) {
  const { t } = useI18n()
  const [now, setNow] = useState(() => new Date())
  const [uses, setUses] = useState(item.discount_uses)
  const [used, setUsed] = useState(() => localStorage.getItem(usedKey(item.id)) === '1')
  const act = useAction()
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  const after = item.price != null ? Math.round(item.price * (100 - item.site_discount)) / 100 : null
  const markUsed = () =>
    act.run(async () => {
      const r = await api.post<{ discount_uses: number }>(`/items/${item.id}/discount-used`)
      localStorage.setItem(usedKey(item.id), '1')
      setUsed(true)
      setUses(r.discount_uses)
    })
  return (
    <section className="coupon" aria-label={t('coupon.title', { pct: item.site_discount })}>
      <div className="coupon-top">
        <span className="coupon-pct" dir="ltr">-{item.site_discount}%</span>
        <div>
          <strong>{t('coupon.title', { pct: item.site_discount })}</strong>
          <span>{t('coupon.show')}</span>
        </div>
      </div>
      {after != null && item.price != null && (
        <p className="coupon-price"><s><bdi>{fmtPrice(item.price, item.currency)}</bdi></s> <b><bdi>{fmtPrice(after, item.currency)}</bdi></b></p>
      )}
      <p className="coupon-live"><span className="live-dot" aria-hidden="true" />
        <bdi dir="ltr">{now.toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</bdi>
        <span>· {now.toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' })}</span>
      </p>
      <div className="coupon-foot">
        {used ? (
          <span className="coupon-thanks">✓ {t('coupon.thanks')}</span>
        ) : (
          <button type="button" className="coupon-used" onClick={markUsed} disabled={act.busy}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            {t('coupon.used')}
          </button>
        )}
        {uses > 0 && <span className="coupon-count">{t('coupon.uses', { count: uses })}</span>}
      </div>
    </section>
  )
}
