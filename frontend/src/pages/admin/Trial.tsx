import { useState } from 'react'
import type { FormEvent } from 'react'
import { api } from '../../api'
import { Field, Msg } from '../../components/Feedback'
import { useI18n } from '../../i18n'
import type { Trial } from '../../types'
import { fmtDate, useAction, useAsync } from '../../util'

/** A warehouse's trial date and the "keep it visible anyway" tick, for the main admin. */
export function TrialForm({ trial, onSaved }: { trial: Trial; onSaved: () => void }) {
  const { t } = useI18n()
  const [ends, setEnds] = useState(trial.ends)
  const [unblocked, setUnblocked] = useState(trial.unblocked)
  const act = useAction()
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!ends) return act.fail(t('srv.trialDate'))
    return act.run(async () => {
      await api.put(`/platform/warehouses/${trial.warehouse_id}/trial`, { ends, unblocked })
      onSaved()
    })
  }
  return (
    <form className="form trial-form" onSubmit={save} noValidate>
      <Field label={t('trial.ends')}><input type="date" value={ends} onChange={e => setEnds(e.target.value)} /></Field>
      <label className="check"><input type="checkbox" checked={unblocked} onChange={e => setUnblocked(e.target.checked)} /> {t('trial.unblock')}</label>
      <Msg error={act.error} />
      <button type="submit" className="btn btn-sm" disabled={act.busy}>{t('common.save')}</button>
    </form>
  )
}

/** The trial's state on a warehouse row; tapping it opens the form. */
export function TrialLine({ trial, onSaved }: { trial: Trial; onSaved: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const text = trial.blocked ? t('trial.blocked') : trial.unblocked ? t('trial.unblocked') : t('trial.until', { date: fmtDate(trial.ends) })
  return (
    <div className="inv-more">
      <button type="button" className={trial.blocked ? 'trial-line is-blocked' : 'trial-line'} aria-expanded={open} onClick={() => setOpen(!open)}>{text}</button>
      {open && <TrialForm trial={trial} onSaved={() => { setOpen(false); onSaved() }} />}
    </div>
  )
}

/** How many days a new trial lasts. */
export function TrialDays() {
  const { t } = useI18n()
  const { data, mutate, error } = useAsync(() => api.get<{ days: number }>('/platform/trial'), [])
  const [days, setDays] = useState<string | null>(null)
  const act = useAction()
  const value = days ?? String(data?.days ?? '')
  const save = (e: FormEvent) => {
    e.preventDefault()
    const n = Number(value)
    if (n < 1 || n > 3650) return act.fail(t('srv.trialDays'))
    return act.run(async () => {
      const saved = await api.put<{ days: number }>('/platform/trial', { days: n })
      mutate(() => saved)
      setDays(null)
    })
  }
  return (
    <form className="notif-row trial-days" onSubmit={save} noValidate>
      <div className="notif-text">
        <strong>{t('trial.days')}</strong>
        <p>{t('trial.daysHint')}</p>
      </div>
      <input inputMode="numeric" dir="ltr" aria-label={t('trial.days')} value={value} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} />
      <button type="submit" className="btn btn-sm" disabled={act.busy || days === null || days === String(data?.days)}>{t('common.save')}</button>
      <Msg error={error || act.error} />
    </form>
  )
}
