import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Field, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { LimitOverrides, Limits, WarehouseLimits } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'
import { useSession } from '../../session'
import { AskButton, QuotaStatus } from '../../components/QuotaDialog'
import { askForMore, useAskState } from '../../quota'

const KEYS: (keyof Limits)[] = ['max_active_items', 'max_active_sales', 'items_per_month', 'sales_per_month', 'photos_per_post', 'max_warehouses']
// Owner usage bars: counted limits only.
const COUNTED = KEYS.slice(0, 4)

/** The main admin's limits for one warehouse. An empty box means the default (shown greyed inside). */
export function WarehouseLimitsEditor({ wid, onDone }: { wid: string; onDone: () => void }) {
  const { t } = useI18n()
  const { data } = useAsync(() => api.get<WarehouseLimits>(`/platform/warehouses/${wid}/limits`), [wid])
  const [vals, setVals] = useState<Record<string, string> | null>(null)
  const [feat, setFeat] = useState<{ allow_sales: boolean; allow_items: boolean; allow_hours: boolean; allow_notify: boolean; allow_standing: boolean } | null>(null)
  const [price, setPrice] = useState<string | null>(null)
  const act = useAction()
  if (!data) return null
  const v = vals ?? Object.fromEntries(KEYS.map(k => [k, data.overrides[k] == null ? '' : String(data.overrides[k])]))
  const f = feat ?? { allow_sales: data.allow_sales, allow_items: data.allow_items, allow_hours: data.allow_hours, allow_notify: data.allow_notify, allow_standing: data.allow_standing }
  const pr = price ?? (data.price == null ? '' : String(data.price))
  const save = (e: FormEvent) => {
    e.preventDefault()
    const body = Object.fromEntries(KEYS.map(k => [k, v[k].trim() === '' ? null : Number(v[k])])) as LimitOverrides
    if (KEYS.some(k => body[k] != null && !(Number.isInteger(body[k]) && (body[k] as number) >= 0))) return act.fail(t('limits.invalid'))
    if (body.photos_per_post != null && (body.photos_per_post < 1 || body.photos_per_post > 12)) return act.fail(t('srv.photosRange'))
    if (body.max_warehouses != null && (body.max_warehouses < 1 || body.max_warehouses > 50)) return act.fail(t('srv.warehousesRange'))
    return act.run(async () => {
      await api.put(`/platform/warehouses/${wid}/limits`, { ...body, ...f, price: pr === '' ? null : Number(pr) })
      onDone()
    })
  }
  return (
    <form className="form limits-form" onSubmit={save} noValidate>
      {data.trusted && <p className="muted small">{t('limits.trustedNote')}</p>}
      {data.plan_until && <p className="muted small">{t('plans.until', { date: fmtDate(data.plan_until) })}</p>}
      {data.plan && data.plan !== 'custom' && <p className="muted small">{t('plans.customNote')}</p>}
      <div className="limits-grid">
        <Field label={t('plans.price')}>
          <input inputMode="numeric" dir="ltr" value={pr} onChange={e => setPrice(e.target.value.replace(/\D/g, ''))} />
        </Field>
        {KEYS.map(k => (
          <Field key={k} label={t(`limits.${k}`)} hint={k === 'photos_per_post' ? undefined : t('limits.used', { n: usedOf(data, k) })}>
            <input inputMode="numeric" value={v[k]} placeholder={String(data.defaults[k])} onChange={e => setVals({ ...v, [k]: e.target.value.replace(/\D/g, '') })} />
          </Field>
        ))}
      </div>
      <div className="checks">
        <label className="check"><input type="checkbox" checked={f.allow_items} onChange={e => setFeat({ ...f, allow_items: e.target.checked })} /> {t('plans.items')}</label>
        <label className="check"><input type="checkbox" checked={f.allow_sales} onChange={e => setFeat({ ...f, allow_sales: e.target.checked })} /> {t('plans.sales')}</label>
        <label className="check"><input type="checkbox" checked={f.allow_hours} onChange={e => setFeat({ ...f, allow_hours: e.target.checked })} /> {t('plans.hours')}</label>
        <label className="check"><input type="checkbox" checked={f.allow_notify} onChange={e => setFeat({ ...f, allow_notify: e.target.checked })} /> {t('plans.notify')}</label>
        <label className="check"><input type="checkbox" checked={f.allow_standing} onChange={e => setFeat({ ...f, allow_standing: e.target.checked })} /> {t('plans.standing')}</label>
      </div>
      <div className="form-actions">
        <button className="btn btn-sm" type="submit" disabled={act.busy}>{t('common.save')}</button>
        <button className="btn btn-sm btn-ghost" type="button" onClick={onDone}>{t('common.cancel')}</button>
      </div>
      <Msg error={act.error} />
    </form>
  )
}

/** For the owner's Hours tab: whether the warehouse's plan includes opening hours. */
export function useHoursAllowed(wid: string): boolean | null {
  const { user } = useSession()
  const owner = user?.role === 'owner'
  const { data } = useAsync(() => (owner ? api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`) : Promise.resolve(null)), [wid, owner])
  if (!owner) return true
  return data ? data.allow_hours : null
}

function usedOf(l: WarehouseLimits, k: keyof Limits): number {
  return { max_active_items: l.used.active_items, max_active_sales: l.used.active_sales, items_per_month: l.used.items_month, sales_per_month: l.used.sales_month, photos_per_post: 0, max_warehouses: l.used.warehouses }[k]
}

/** Owner's overview: what is left of each limit. */
export function UsageLines({ wid }: { wid: string }) {
  const { t } = useI18n()
  const owner = useSession().user?.role === 'owner'
  const { version } = useAskState()
  const { data } = useAsync(() => api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`), [wid, version])
  if (!data || data.trusted) return null
  return (
    <>
    {owner && <QuotaStatus request={data.request} />}
    {owner && data.business && data.plan_until && <p className="muted small">{t('plans.until', { date: fmtDate(data.plan_until) })}</p>}
    {data.blocked ? (
      <div className="trial-over" role="status">
        <p>{t(owner ? 'trial.ownerBlocked' : 'trial.blocked')}</p>
        {owner && <AskButton wid={wid} limit="trial" data={data} />}
      </div>
    ) : data.trial_ends && <p className="muted small">{t('trial.until', { date: fmtDate(data.trial_ends) })}</p>}
    <ul className="usage">
      {COUNTED.map(k => {
        const used = usedOf(data, k)
        const max = data.limits[k]
        const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 100
        return (
          <li key={k} className={used >= max ? 'is-full' : ''}>
            <span className="usage-l">{t(`limits.${k}`)}</span>
            <span className="usage-n"><bdi dir="ltr">{used} / {max}</bdi></span>
            <span className="usage-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
            {owner && used >= max && <AskButton wid={wid} limit={k} data={data} />}
          </li>
        )
      })}
      <li>
        <span className="usage-l">{t('limits.photos_per_post')}</span>
        <span className="usage-n"><bdi dir="ltr">{data.limits.photos_per_post}</bdi></span>
      </li>
    </ul>
    </>
  )
}

/** Opens the request dialog from a photo field that is full. Owners only, and only below the most any plan can have. */
export function useMorePhotos(wid: string, max: number | null): (() => void) | undefined {
  const owner = useSession().user?.role === 'owner'
  return owner && max != null && max < 12 ? () => askForMore(wid, 'photos_per_post') : undefined
}

/** How many photos one item or sale of this warehouse may have (its plan's number; 12 when trusted). null while loading. */
/** Whether this warehouse's plan allows a sale without dates. */
export function useStandingAllowed(wid: string): boolean {
  const { data } = useAsync(() => (wid ? api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`) : Promise.resolve(null)), [wid])
  return !!data?.allow_standing
}

export function usePhotoLimit(wid: string): number | null {
  const { data } = useAsync(() => (wid ? api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`) : Promise.resolve(null)), [wid])
  return data ? data.limits.photos_per_post : null
}
