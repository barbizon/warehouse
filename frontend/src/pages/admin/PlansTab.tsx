import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api } from '../../api'
import { Field, Msg } from '../../components/Feedback'
import { PencilIcon } from '../../components/Icons'
import { TrialDays } from './Trial'
import { useI18n } from '../../i18n'
import type { Key } from '../../i18n'
import type { PlanDef, PlanPeriod } from '../../types'
import { useAction, useAsync } from '../../util'

// Plans the main admin configures. Moving a warehouse to a plan copies the plan's values onto it,
// so editing a plan later leaves warehouses already on it as they are.
type WarehousePlan = { warehouse_id: string; plan: string | null }

export const PLAN_NAME: Record<PlanDef['key'], Key> = { free: 'plans.free', basic: 'plans.basic', pro: 'plans.pro' }
const TONE: Record<PlanDef['key'], string> = { free: 'is-free', basic: 'is-basic', pro: 'is-pro' }
const NUMS = ['items_per_month', 'max_active_items', 'sales_per_month', 'max_active_sales', 'photos_per_post', 'max_warehouses'] as const
const NUM_LABEL: Record<string, Key> = {
  items_per_month: 'plans.itemsMonth', max_active_items: 'plans.activeItems', sales_per_month: 'plans.salesMonth',
  max_active_sales: 'plans.activeSales', photos_per_post: 'plans.photos', max_warehouses: 'plans.warehouses',
}

const MONTHS: PlanPeriod['months'][] = [1, 3, 6, 12]

/** What a plan includes, as a ticked list. */
export function PlanIncludes({ plan }: { plan: PlanDef }) {
  const { t } = useI18n()
  return (
    <ul className="plan-list">
      <li className={plan.items ? '' : 'is-off'}>{t('plans.items')}</li>
      <li className={plan.sales ? '' : 'is-off'}>{t('plans.sales')}</li>
      {NUMS.filter(k => (plan.sales || !k.includes('sales')) && (plan.items || !k.includes('items'))).map(k => <li key={k}><b><bdi dir="ltr">{plan[k]}</bdi></b> {t(NUM_LABEL[k])}</li>)}
      <li className={plan.hours ? '' : 'is-off'}>{t('plans.hours')}</li>
      <li className={plan.notify ? '' : 'is-off'}>{t('plans.notify')}</li>
      <li className={plan.standing ? '' : 'is-off'}>{t('plans.standing')}</li>
    </ul>
  )
}

/** One line that picks the period for all the plan cards under it: the periods any of them offers. */
export function PeriodPicker({ plans, months, onMonths }: { plans: PlanDef[]; months: number; onMonths: (m: PlanPeriod['months']) => void }) {
  const { t } = useI18n()
  const offered = MONTHS.filter(m => plans.some(p => p.periods.some(x => x.months === m)))
  if (offered.length < 2) return null
  return (
    <div className="plan-periods" role="group" aria-label={t('quota.period')}>
      {offered.map(m => (
        <button key={m} type="button" className={m === months ? 'chip is-active' : 'chip'} aria-pressed={m === months} onClick={() => onMonths(m)}>
          {t(`period.${m}`)}
        </button>
      ))}
    </div>
  )
}

/** One plan's card, the same for the admin and the owner: the price of the chosen period by the name (the
 *  plan's shortest one if it lacks that period), what that comes to a month, then what is included. */
export function PlanCard({ plan, months, action, selected, onSelect }: {
  plan: PlanDef; months: number; action?: ReactNode; selected?: boolean; onSelect?: () => void
}) {
  const { t } = useI18n()
  const period = periodOf(plan, months)
  const monthly = plan.periods.find(x => x.months === 1)?.price
  const saving = monthly ? Math.round(100 * (1 - period.price / (monthly * period.months))) : 0
  return (
    <article className={`card plan ${TONE[plan.key]}${selected ? ' is-on' : ''}${onSelect ? ' is-pickable' : ''}`} onClick={onSelect}>
      <header className="plan-head">
        <h3>{onSelect ? <button type="button" className="plan-name" aria-pressed={selected}>{t(PLAN_NAME[plan.key])}</button> : t(PLAN_NAME[plan.key])}</h3>
        <p className="plan-price"><bdi dir="ltr">₪{period.price}</bdi> <span className="muted small">{t(`quota.for.${period.months}`)}</span></p>
        {action}
      </header>
      <p className="plan-total small">
        {period.months > 1 ? <>
          <span className="muted">{t('quota.perMonth', { price: Math.round(period.price / period.months) })}</span>
          {saving > 0 && <b className="plan-save">{t('quota.save', { percent: saving })}</b>}
        </> : '\u00a0'}
      </p>
      <PlanIncludes plan={plan} />
    </article>
  )
}

/** The chosen period if this plan offers it, else its shortest. */
export const periodOf = (plan: PlanDef, months: number) => plan.periods.find(p => p.months === months) ?? plan.periods[0]

/** A site-wide on/off setting: GET and PUT /platform/{name} as {[name]: bool}. */
function SiteSwitch({ name }: { name: 'business' | 'user_items' }) {
  const { t } = useI18n()
  const { data, mutate, error } = useAsync(() => api.get<Record<string, boolean>>(`/platform/${name}`), [name])
  const act = useAction()
  const toggle = () => act.run(async () => {
    const saved = await api.put<Record<string, boolean>>(`/platform/${name}`, { [name]: !data?.[name] })
    mutate(() => saved)
  })
  return (
    <>
      <div className="notif-row quota-business">
        <div className="notif-text">
          <strong>{t(`${name}.title`)}</strong>
          {data && <p>{t(data[name] ? `${name}.on` : `${name}.off`)}</p>}
        </div>
        <button type="button" role="switch" aria-checked={!!data?.[name]} aria-label={t(`${name}.title`)} className="switch" disabled={!data || act.busy} onClick={toggle}>
          <span className="switch-knob" />
        </button>
      </div>
      <Msg error={error || act.error} />
    </>
  )
}

export default function PlansTab() {
  const { t } = useI18n()
  const defs = useAsync(() => api.get<PlanDef[]>('/platform/plan-defs'), [])
  const [editing, setEditing] = useState('')
  const [months, setMonths] = useState<number>(1)
  return (
    <section>
      <SiteSwitch name="business" />
      <SiteSwitch name="user_items" />
      <TrialDays />
      <p className="msg plans-note">{t('plans.future')}</p>
      <PeriodPicker plans={defs.data ?? []} months={months} onMonths={setMonths} />
      <div className="plans">
        {(defs.data ?? []).map(p =>
          editing === p.key ? (
            <PlanForm key={p.key} plan={p} onDone={() => { setEditing(''); defs.reload() }} onCancel={() => setEditing('')} />
          ) : (
            <PlanCard key={p.key} plan={p} months={months}
              action={<button type="button" className="icon-btn" aria-label={`${t('common.edit')}: ${t(PLAN_NAME[p.key])}`} onClick={() => setEditing(p.key)}><PencilIcon /></button>} />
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
        {defs.map(p => <option key={p.key} value={p.key}>{t(PLAN_NAME[p.key])}</option>)}
        <option value="custom">{t('plans.custom')}</option>
      </select>
      <Msg error={act.error} />
    </>
  )
}

function PlanForm({ plan, onDone, onCancel }: { plan: PlanDef; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n()
  const [v, setV] = useState<PlanDef>(plan)
  const [periods, setPeriods] = useState(() => MONTHS.map(months => {
    const p = plan.periods.find(x => x.months === months)
    return { months, on: !!p, price: p ? String(p.price) : '' }
  }))
  const setPeriod = (months: number, patch: { on?: boolean; price?: string }) => setPeriods(l => l.map(p => (p.months === months ? { ...p, ...patch } : p)))
  const act = useAction()
  const num = (k: (typeof NUMS)[number]) => (
    <Field key={k} label={t(NUM_LABEL[k])}>
      <input inputMode="numeric" dir="ltr" value={String(v[k])} onChange={e => setV({ ...v, [k]: Number(e.target.value.replace(/\D/g, '') || 0) })} />
    </Field>
  )
  const save = (e: FormEvent) => {
    e.preventDefault()
    const on = periods.filter(p => p.on)
    if (on.length === 0) return act.fail(t('srv.periodsNone'))
    if (on.some(p => p.price === '')) return act.fail(t('business.priceMissing'))
    return act.run(async () => {
      await api.put(`/platform/plan-defs/${plan.key}`, { ...v, periods: on.map(p => ({ months: p.months, price: Number(p.price) })) })
      onDone()
    })
  }
  return (
    <form className={`card plan plan-form ${TONE[plan.key]}`} onSubmit={save} noValidate>
      <h3>{t(PLAN_NAME[plan.key])}</h3>
      <fieldset className="quota-rows">
        <legend>{t('business.periods')}</legend>
        {periods.map(p => (
          <div key={p.months} className="quota-row">
            <label className="check"><input type="checkbox" checked={p.on} onChange={e => setPeriod(p.months, { on: e.target.checked })} /> {t(`period.${p.months}`)}</label>
            <input inputMode="numeric" dir="ltr" aria-label={`${t('business.periods')}: ${t(`period.${p.months}`)}`} placeholder="₪" disabled={!p.on} value={p.price} onChange={e => setPeriod(p.months, { price: e.target.value.replace(/\D/g, '') })} />
          </div>
        ))}
      </fieldset>
      <div className="limits-grid">
        {NUMS.map(num)}
      </div>
      <div className="checks">
        <label className="check"><input type="checkbox" checked={v.items} onChange={e => setV({ ...v, items: e.target.checked })} /> {t('plans.items')}</label>
        <label className="check"><input type="checkbox" checked={v.sales} onChange={e => setV({ ...v, sales: e.target.checked })} /> {t('plans.sales')}</label>
        <label className="check"><input type="checkbox" checked={v.hours} onChange={e => setV({ ...v, hours: e.target.checked })} /> {t('plans.hours')}</label>
        <label className="check"><input type="checkbox" checked={v.notify} onChange={e => setV({ ...v, notify: e.target.checked })} /> {t('plans.notify')}</label>
        <label className="check"><input type="checkbox" checked={v.standing} onChange={e => setV({ ...v, standing: e.target.checked })} /> {t('plans.standing')}</label>
      </div>
      <p className="muted small">{t('plans.editHint')}</p>
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{t('common.save')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onCancel}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}
