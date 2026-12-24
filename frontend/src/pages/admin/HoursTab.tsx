import { useState } from 'react'
import { api } from '../../api'
import { ErrorBox, Loading, Msg } from '../../components/Feedback'
import { DAY_KEYS } from '../../components/OpenStatus'
import type { OpenRange } from '../../hours'
import { useI18n } from '../../i18n'
import { useAction, useAsync } from '../../util'
import { useFeatures } from './LimitsEditor'

/** The warehouse's weekly opening hours: each day closed or up to three time windows. */
export default function HoursTab({ wid }: { wid: string }) {
  const { t } = useI18n()
  const { data, error, loading, reload } = useAsync(() => api.get<OpenRange[]>(`/admin/warehouses/${wid}/hours`), [wid])
  const [rows, setRows] = useState<OpenRange[] | null>(null)
  const act = useAction()
  const features = useFeatures(wid)
  if (features && !features.hours) return <p className="msg plans-note">{t('plans.noHours')}</p>
  if (loading && !data) return <Loading />
  if (error || !data) return <ErrorBox message={error} onRetry={reload} />
  const list = rows ?? data
  const firstDay = Math.min(...list.map(r => r.weekday))

  const set = (next: OpenRange[]) => setRows(next)
  const add = (d: number) => {
    const day = list.filter(r => r.weekday === d)
    const last = day[day.length - 1]
    set([...list, last ? { weekday: d, opens: last.closes < '20:00' ? addHours(last.closes, 1) : '20:00', closes: last.closes < '20:00' ? addHours(last.closes, 4) : '22:00' } : { weekday: d, opens: '09:00', closes: '17:00' }])
  }
  // Same hours on every other day; the owner then clears the days that stay closed.
  const copyToAll = (d: number) => {
    const day = list.filter(r => r.weekday === d)
    set([0, 1, 2, 3, 4, 5, 6].flatMap(x => day.map(r => ({ ...r, weekday: x }))))
  }
  const save = () =>
    act.run(async () => {
      setRows(await api.put<OpenRange[]>(`/admin/warehouses/${wid}/hours`, list))
      return t('hours.saved')
    })

  return (
    <section className="hours-edit">
      <p className="muted small">{t('hours.hint')}</p>
      <ul className="hours-days">
        {DAY_KEYS.map((k, d) => {
          const day = list.map((r, i) => ({ r, i })).filter(x => x.r.weekday === d)
          return (
            <li key={k} className="hours-day">
              <span className="hours-day-name">{t(k)}</span>
              <div className="hours-day-ranges">
                {day.length === 0 && <span className="muted small">{t('hours.closed')}</span>}
                {day.map(({ r, i }) => (
                  <span key={i} className="hours-range">
                    <TimeSelect value={r.opens} label={t('hours.opens')} onChange={v => set(list.map((x, j) => (j === i ? { ...x, opens: v } : x)))} />
                    <span aria-hidden="true">–</span>
                    <TimeSelect value={r.closes} label={t('hours.closes')} onChange={v => set(list.map((x, j) => (j === i ? { ...x, closes: v } : x)))} />
                    <button type="button" className="icon-btn" aria-label={t('common.remove')} onClick={() => set(list.filter((_, j) => j !== i))}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
                    </button>
                  </span>
                ))}
              </div>
              <span className="hours-day-acts">
                {day.length < 3 && <button type="button" className="act-btn" onClick={() => add(d)}>+</button>}
                {day.length > 0 && d === firstDay && <button type="button" className="link-btn small" onClick={() => copyToAll(d)}>{t('hours.copy')}</button>}
              </span>
            </li>
          )
        })}
      </ul>
      <div className="form-actions">
        <button type="button" className="btn" disabled={act.busy} onClick={save}>{t('common.save')}</button>
      </div>
      <Msg ok={act.ok} error={act.error} />
    </section>
  )
}

function addHours(time: string, h: number): string {
  const [hh, mm] = time.split(':').map(Number)
  return `${String(Math.min(23, hh + h)).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

// Half-hour steps, 24-hour clock, the same on every phone.
const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

function TimeSelect({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  const options = TIMES.includes(value) ? TIMES : [...TIMES, value].sort()
  return (
    <select className="time-sel" dir="ltr" value={value} aria-label={label} onChange={e => onChange(e.target.value)}>
      {options.map(v => <option key={v} value={v}>{v}</option>)}
    </select>
  )
}
