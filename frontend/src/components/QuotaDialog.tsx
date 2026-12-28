import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../api'
import { useI18n } from '../i18n'
import { useSession } from '../session'
import { PLAN_NAME, PlanIncludes } from '../pages/admin/PlansTab'
import { askForMore, closeAsk, requestSent, useAskState } from '../quota'
import type { LimitKey, PlanDef, PlanPeriod, PlanRequest, WarehouseLimits } from '../types'
import { useAction, useAsync } from '../util'
import { ErrorBox, Loading, Msg } from './Feedback'

/** The one dialog where an owner asks for more: more quota (Business off) or a plan upgrade (on). */
export function QuotaDialog() {
  const { ask } = useAskState()
  return ask ? <Sheet key={`${ask.wid}:${ask.limit}`} wid={ask.wid} limit={ask.limit} /> : null
}

function Sheet({ wid, limit }: { wid: string; limit: LimitKey }) {
  const { t } = useI18n()
  const { data, error, reload } = useAsync(() => api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`), [wid])
  return (
    <div className="promo-backdrop quota-backdrop" onClick={closeAsk}>
      <div className="promo-dialog quota-sheet" role="dialog" aria-modal="true" aria-labelledby="quota-h" onClick={e => e.stopPropagation()}>
        {data ? <Body wid={wid} limit={limit} data={data} /> : error ? <ErrorBox message={error} onRetry={reload} /> : <Loading inline />}
        <button type="button" className="btn btn-ghost" onClick={closeAsk}>{t('quota.close')}</button>
      </div>
    </div>
  )
}

function Body({ wid, limit, data }: { wid: string; limit: LimitKey; data: WarehouseLimits }) {
  const { t } = useI18n()
  const [choice, setChoice] = useState<PlanDef['key'] | 'custom'>(data.offers[0]?.key ?? 'custom')
  const [months, setMonths] = useState<PlanPeriod['months']>(1)
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const act = useAction()
  const title = <h3 id="quota-h">{t(data.business ? 'quota.upgradeTitle' : 'quota.moreTitle')}</h3>

  if (sent || data.request?.status === 'pending') {
    return (
      <>
        {title}
        <p className="store-apply-state quota-state" role="status">{t('quota.waiting')}</p>
      </>
    )
  }

  const used: Record<LimitKey, number | null> = {
    max_active_items: data.used.active_items, max_active_sales: data.used.active_sales, items_per_month: data.used.items_month,
    sales_per_month: data.used.sales_month, photos_per_post: null, max_warehouses: data.used.warehouses,
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    const kind = !data.business ? 'quota' : choice === 'custom' ? 'custom' : 'plan'
    const offer = data.offers.find(o => o.key === choice)
    return act.run(async () => {
      await api.post<PlanRequest>(`/admin/warehouses/${wid}/plan-request`, {
        kind,
        limit_key: limit,
        ...(kind === 'plan' && offer ? { plan: offer.key, months: periodOf(offer, months).months } : { note: note.trim() }),
      })
      setSent(true)
      requestSent()
    })
  }
  const noteBox = (label: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <textarea rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
    </label>
  )

  return (
    <form className="quota-form" onSubmit={send} noValidate>
      {title}
      {data.request && <p className="muted small">{t('quota.declined')}</p>}
      <p className="quota-limit">
        {t(`limits.${limit}`)}: <bdi dir="ltr">{used[limit] == null ? data.limits[limit] : `${used[limit]} / ${data.limits[limit]}`}</bdi>
      </p>
      {data.business ? (
        <>
          {data.offers.map(o => {
            const on = choice === o.key
            const p = on ? periodOf(o, months) : o.periods[0]
            return (
              <div key={o.key} className={on ? 'quota-card is-on' : 'quota-card'}>
                <button type="button" className="quota-pick" aria-pressed={on} onClick={() => setChoice(o.key)}>
                  <span className="quota-head"><strong>{t(PLAN_NAME[o.key])}</strong><span>{t('quota.perMonth', { price: p.price })}</span></span>
                  <PlanIncludes plan={o} />
                </button>
                {on && (
                  <div className="quota-periods">
                    <div className="chips" role="group" aria-label={t('quota.period')}>
                      {o.periods.map(x => (
                        <button key={x.months} type="button" className={x.months === p.months ? 'chip is-active' : 'chip'} aria-pressed={x.months === p.months} onClick={() => setMonths(x.months)}>
                          {t(`period.${x.months}`)}
                        </button>
                      ))}
                    </div>
                    <p className="quota-total">
                      {t('quota.perMonth', { price: p.price })}
                      {p.months > 1 && <> · {t(`quota.total.${p.months as 3 | 6 | 12}`, { total: p.price * p.months })}</>}
                    </p>
                  </div>
                )}
              </div>
            )
          })}
          <div className={choice === 'custom' ? 'quota-card is-on' : 'quota-card'}>
            <button type="button" className="quota-pick" aria-pressed={choice === 'custom'} onClick={() => setChoice('custom')}>
              <span className="quota-head"><strong>{t('quota.custom')}</strong></span>
            </button>
            {choice === 'custom' && <div className="quota-periods">{noteBox(t('quota.customNote'))}</div>}
          </div>
        </>
      ) : (
        noteBox(t('quota.note'))
      )}
      <Msg error={act.error} />
      <button type="submit" className="btn quota-send" disabled={act.busy}>{t('quota.send')}</button>
    </form>
  )
}

/** The chosen period if this plan offers it, else its shortest. */
const periodOf = (o: PlanDef, months: number) => o.periods.find(p => p.months === months) ?? o.periods[0]

/** The one-line state of the warehouse's waiting or declined request. */
export function QuotaStatus({ request }: { request: PlanRequest | null }) {
  const { t } = useI18n()
  if (!request) return null
  return <p className="store-apply-state quota-state small">{t(request.status === 'pending' ? 'quota.waiting' : 'quota.declined')}</p>
}

/** "Ask for more" / "Upgrade"; nothing while a request is waiting. */
export function AskButton({ wid, limit, data }: { wid: string; limit: LimitKey; data: WarehouseLimits }) {
  const { t } = useI18n()
  if (data.request?.status === 'pending') return null
  return (
    <button type="button" className="btn btn-ghost quota-ask" onClick={() => askForMore(wid, limit)}>
      {t(data.business ? 'quota.upgrade' : 'quota.more')}
    </button>
  )
}

/** Account page: an owner at their number of warehouses asks for more. */
export function MoreWarehouses({ wid }: { wid: string }) {
  const { version } = useAskState()
  const { data } = useAsync(() => api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`), [wid, version])
  if (!data || data.trusted) return null
  return (
    <div className="store-apply">
      <QuotaStatus request={data.request} />
      <AskButton wid={wid} limit="max_warehouses" data={data} />
    </div>
  )
}

/** Before an owner starts a post: if one of these limits is already full, opens the dialog and answers true. */
export function useLimitGate(wid: string) {
  const owner = useSession().user?.role === 'owner'
  return async (...keys: CountedLimit[]) => {
    if (!owner) return false
    // If the check itself fails, let them go on: the server still refuses at save.
    const data = await api.get<WarehouseLimits>(`/admin/warehouses/${wid}/usage`).catch(() => null)
    if (!data || data.trusted) return false
    const used: Record<CountedLimit, number> = {
      max_active_items: data.used.active_items, max_active_sales: data.used.active_sales,
      items_per_month: data.used.items_month, sales_per_month: data.used.sales_month,
    }
    const full = keys.find(k => used[k] >= data.limits[k])
    if (full) askForMore(wid, full)
    return !!full
  }
}

type CountedLimit = 'max_active_items' | 'max_active_sales' | 'items_per_month' | 'sales_per_month'
