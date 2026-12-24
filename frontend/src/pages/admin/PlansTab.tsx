import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'

// Draft of future paid plans. Shown to the main admin only; nothing is charged or enforced yet.
type Plan = {
  key: string
  name: Key
  price: number
  itemsMonth: number
  activeItems: number
  salesMonth: number
  activeSales: number
  photos: number
  hours: boolean
  news: boolean
  tone: string
}

const PLANS: Plan[] = [
  { key: 'free', name: 'plans.free', price: 0, itemsMonth: 5, activeItems: 5, salesMonth: 1, activeSales: 1, photos: 1, hours: false, news: false, tone: 'is-free' },
  { key: 'basic', name: 'plans.basic', price: 29, itemsMonth: 30, activeItems: 30, salesMonth: 4, activeSales: 2, photos: 5, hours: true, news: true, tone: 'is-basic' },
  { key: 'pro', name: 'plans.pro', price: 79, itemsMonth: 150, activeItems: 200, salesMonth: 12, activeSales: 5, photos: 12, hours: true, news: true, tone: 'is-pro' },
]

export default function PlansTab() {
  const { t } = useI18n()
  return (
    <section>
      <p className="msg plans-note">{t('plans.future')}</p>
      <div className="plans">
        {PLANS.map(p => (
          <article key={p.key} className={`card plan ${p.tone}`}>
            <header className="plan-head">
              <h3>{t(p.name)}</h3>
              <p className="plan-price">{p.price === 0 ? t('plans.freePrice') : <><bdi dir="ltr">₪{p.price}</bdi> <span className="muted small">{t('plans.perMonth')}</span></>}</p>
            </header>
            <ul className="plan-list">
              <li><b><bdi dir="ltr">{p.itemsMonth}</bdi></b> {t('plans.itemsMonth')}</li>
              <li><b><bdi dir="ltr">{p.activeItems}</bdi></b> {t('plans.activeItems')}</li>
              <li><b><bdi dir="ltr">{p.salesMonth}</bdi></b> {t(p.salesMonth === 1 ? 'plans.saleMonth' : 'plans.salesMonth')}</li>
              <li><b><bdi dir="ltr">{p.activeSales}</bdi></b> {t(p.activeSales === 1 ? 'plans.activeSale' : 'plans.activeSales')}</li>
              <li><b><bdi dir="ltr">{p.photos}</bdi></b> {t(p.photos === 1 ? 'plans.photo' : 'plans.photos')}</li>
              <li className={p.hours ? '' : 'is-off'}>{t('plans.hours')}</li>
              <li className={p.news ? '' : 'is-off'}>{t('plans.news')}</li>
            </ul>
          </article>
        ))}
      </div>
    </section>
  )
}
