import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Field, Msg } from '../../components/Feedback'
import { PencilIcon } from '../../components/Icons'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'
import type { Warehouse } from '../../types'
import { useAction, useAsync } from '../../util'

// Plans the main admin configures. Moving a warehouse to a plan copies the plan's values onto it,
// so editing a plan later leaves warehouses already on it as they are.
type PlanDef = {
  key: 'free' | 'basic' | 'pro'
  price: number
  max_active_items: number
  max_active_sales: number
  items_per_month: number
  sales_per_month: number
  photos_per_post: number
  hours: boolean
  news: boolean
}
type WarehousePlan = { warehouse_id: string; plan: string | null }

const NAME: Record<PlanDef['key'], Key> = { free: 'plans.free', basic: 'plans.basic', pro: 'plans.pro' }
const TONE: Record<PlanDef['key'], string> = { free: 'is-free', basic: 'is-basic', pro: 'is-pro' }
const NUMS: (keyof PlanDef)[] = ['items_per_month', 'max_active_items', 'sales_per_month', 'max_active_sales', 'photos_per_post']
const NUM_LABEL: Record<string, Key> = {
  items_per_month: 'plans.itemsMonth', max_active_items: 'plans.activeItems', sales_per_month: 'plans.salesMonth',
  max_active_sales: 'plans.activeSales', photos_per_post: 'plans.photos',
}

export default function PlansTab({ warehouses }: { warehouses: Warehouse[] }) {
  const { t } = useI18n()
  const defs = useAsync(() => api.get<PlanDef[]>('/platform/plan-defs'), [])
  const { data } = useAsync(() => api.get<WarehousePlan[]>('/platform/plans'), [])
  const [changed, setChanged] = useState<Record<string, string | null>>({})
  const [editing, setEditing] = useState('')
  const act = useAction()
  const planOf = (id: string) => (id in changed ? changed[id] : data?.find(x => x.warehouse_id === id)?.plan ?? null)
  const move = (id: string, plan: string | null) =>
    act.run(async () => {
      const r = await api.patch<WarehousePlan>(`/platform/warehouses/${id}/plan`, { plan })
      setChanged(c => ({ ...c, [id]: r.plan }))
      return t('plans.moved')
    })

  return (
    <section>
      <p className="msg plans-note">{t('plans.future')}</p>
      <div className="plans">
        {(defs.data ?? []).map(p =>
          editing === p.key ? (
            <PlanForm key={p.key} plan={p} onDone={() => { setEditing(''); defs.reload() }} onCancel={() => setEditing('')} />
          ) : (
            <article key={p.key} className={`card plan ${TONE[p.key]}`}>
              <header className="plan-head">
                <h3>{t(NAME[p.key])}</h3>
                <p className="plan-price"><bdi dir="ltr">₪{p.price}</bdi> <span className="muted small">{t('plans.perMonth')}</span></p>
                <button type="button" className="icon-btn" aria-label={`${t('common.edit')}: ${t(NAME[p.key])}`} onClick={() => setEditing(p.key)}><PencilIcon /></button>
              </header>
              <ul className="plan-list">
                {NUMS.map(k => <li key={k}><b><bdi dir="ltr">{p[k] as number}</bdi></b> {t(NUM_LABEL[k])}</li>)}
                <li className={p.hours ? '' : 'is-off'}>{t('plans.hours')}</li>
                <li className={p.news ? '' : 'is-off'}>{t('plans.news')}</li>
              </ul>
            </article>
          ),
        )}
      </div>

      <h2 className="home-label is-items plans-who">{t('plans.who')}</h2>
      <p className="muted small">{t('plans.copyHint')}</p>
      <Msg ok={act.ok} error={act.error} />
      <ul className="inv-list">
        {warehouses.map(w => (
          <li key={w.id} className="inv-row">
            <div className="inv-main"><strong><bdi>{w.name}</bdi></strong></div>
            <select className="plan-pick" value={planOf(w.id) ?? ''} disabled={!data || act.busy} aria-label={`${t('plans.who')}: ${w.name}`} onChange={e => move(w.id, e.target.value || null)}>
              <option value="">{t('plans.none')}</option>
              {(defs.data ?? []).map(p => <option key={p.key} value={p.key}>{t(NAME[p.key])}</option>)}
            </select>
          </li>
        ))}
      </ul>
    </section>
  )
}

function PlanForm({ plan, onDone, onCancel }: { plan: PlanDef; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [v, setV] = useState<PlanDef>(plan)
  const act = useAction()
  const num = (k: keyof PlanDef) => (
    <Field key={k} label={k === 'price' ? t('plans.price') : t(NUM_LABEL[k])}>
      <input inputMode="numeric" dir="ltr" value={String(v[k])} onChange={e => setV({ ...v, [k]: Number(e.target.value.replace(/\D/g, '') || 0) })} />
    </Field>
  )
  const save = (e: FormEvent) => {
    e.preventDefault()
    return act.run(async () => {
      await api.put(`/platform/plan-defs/${plan.key}`, v)
      onDone()
    })
  }
  return (
    <form className={`card plan plan-form ${TONE[plan.key]}`} onSubmit={save} noValidate>
      <h3>{t(NAME[plan.key])}</h3>
      <div className="limits-grid">
        {num('price')}
        {NUMS.map(num)}
      </div>
      <label className="check"><input type="checkbox" checked={v.hours} onChange={e => setV({ ...v, hours: e.target.checked })} /> {t('plans.hours')}</label>
      <label className="check"><input type="checkbox" checked={v.news} onChange={e => setV({ ...v, news: e.target.checked })} /> {t('plans.news')}</label>
      <p className="muted small">{t('plans.editHint')}</p>
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{t('common.save')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}
