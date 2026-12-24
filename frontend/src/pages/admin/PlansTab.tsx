import { useState } from 'react'
import { api } from '../../api'
import { Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'
import type { Warehouse } from '../../types'
import { useAction, useAsync } from '../../util'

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

type WarehousePlan = { warehouse_id: string; plan: string | null }

export default function PlansTab({ warehouses }: { warehouses: Warehouse[] }) {
  const { t } = useI18n()
  const { data } = useAsync(() => api.get<WarehousePlan[]>('/platform/plans'), [])
  const [changed, setChanged] = useState<Record<string, string | null>>({})
  const act = useAction()
  const planOf = (id: string) => (id in changed ? changed[id] : data?.find(x => x.warehouse_id === id)?.plan ?? null)
  const move = (id: string, plan: string | null) =>
    act.run(async () => {
      const r = await api.patch<WarehousePlan>(`/platform/warehouses/${id}/plan`, { plan })
      setChanged(c => ({ ...c, [id]: r.plan }))
    })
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

      <h2 className="home-label is-items plans-who">{t('plans.who')}</h2>
      <Msg error={act.error} />
      <ul className="inv-list">
        {warehouses.map(w => (
          <li key={w.id} className="inv-row">
            <div className="inv-main"><strong><bdi>{w.name}</bdi></strong></div>
            <select className="plan-pick" value={planOf(w.id) ?? ''} disabled={!data || act.busy} aria-label={`${t('plans.who')}: ${w.name}`} onChange={e => move(w.id, e.target.value || null)}>
              <option value="">{t('plans.none')}</option>
              {PLANS.map(p => <option key={p.key} value={p.key}>{t(p.name)}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </section>
  )
}
