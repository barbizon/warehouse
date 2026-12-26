import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Field, Msg } from '../../components/Feedback'
import { PencilIcon } from '../../components/Icons'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'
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
  max_warehouses: number
  hours: boolean
  notify: boolean
  standing: boolean
}
type WarehousePlan = { warehouse_id: string; plan: string | null }

const NAME: Record<PlanDef['key'], Key> = { free: 'plans.free', basic: 'plans.basic', pro: 'plans.pro' }
const TONE: Record<PlanDef['key'], string> = { free: 'is-free', basic: 'is-basic', pro: 'is-pro' }
const NUMS: (keyof PlanDef)[] = ['items_per_month', 'max_active_items', 'sales_per_month', 'max_active_sales', 'photos_per_post', 'max_warehouses']
const NUM_LABEL: Record<string, Key> = {
  items_per_month: 'plans.itemsMonth', max_active_items: 'plans.activeItems', sales_per_month: 'plans.salesMonth',
  max_active_sales: 'plans.activeSales', photos_per_post: 'plans.photos', max_warehouses: 'plans.warehouses',
}

export default function PlansTab() {
  const { t } = useI18n()
  const defs = useAsync(() => api.get<PlanDef[]>('/platform/plan-defs'), [])
  const [editing, setEditing] = useState('')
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
                <li className={p.notify ? '' : 'is-off'}>{t('plans.notify')}</li>
                <li className={p.standing ? '' : 'is-off'}>{t('plans.standing')}</li>
              </ul>
            </article>
          ),
        )}
      </div>
      <p className="muted small plans-hint">{t('plans.copyHint')}</p>
    </section>
  )
}

/** Plans of all warehouses, loaded once for the System → Warehouses list. */
export function usePlans() {
  const defs = useAsync(() => api.get<PlanDef[]>('/platform/plan-defs'), [])
  const list = useAsync(() => api.get<WarehousePlan[]>('/platform/plans'), [])
  return { defs: defs.data ?? [], plans: list.data ?? null, reload: list.reload }
}

/** The plan picker on one warehouse row. Moving copies the plan's current values onto the warehouse. */
export function PlanPicker({ wid, name, defs, plans, onMoved }: { wid: string; name: string; defs: PlanDef[]; plans: WarehousePlan[] | null; onMoved: () => void }) {
  const { t } = useI18n()
  const act = useAction()
  const current = plans?.find(x => x.warehouse_id === wid)?.plan ?? ''
  const move = (plan: string | null) =>
    act.run(async () => {
      await api.patch(`/platform/warehouses/${wid}/plan`, { plan })
      onMoved()
    })
  return (
    <>
      <select className="plan-pick" value={current} disabled={!plans || act.busy} aria-label={`${t('plans.plan')}: ${name}`} title={t('plans.plan')} onChange={e => move(e.target.value || null)}>
        <option value="">{t('plans.none')}</option>
        {defs.map(p => <option key={p.key} value={p.key}>{t(NAME[p.key])}</option>)}
        <option value="custom">{t('plans.custom')}</option>
      </select>
      <Msg error={act.error} />
    </>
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
      <label className="check"><input type="checkbox" checked={v.notify} onChange={e => setV({ ...v, notify: e.target.checked })} /> {t('plans.notify')}</label>
      <label className="check"><input type="checkbox" checked={v.standing} onChange={e => setV({ ...v, standing: e.target.checked })} /> {t('plans.standing')}</label>
      <p className="muted small">{t('plans.editHint')}</p>
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{t('common.save')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}
