import { hoursStatus } from '../hours'
import type { OpenRange } from '../hours'
import { useI18n } from '../i18n'
import type { Key } from '../i18n'

export const DAY_KEYS: Key[] = ['day.0', 'day.1', 'day.2', 'day.3', 'day.4', 'day.5', 'day.6']

/** "Open now · until 18:00" or "Closed · opens tomorrow at 09:00". Nothing when there are no hours. */
export function OpenStatus({ hours }: { hours: OpenRange[] }) {
  const { t } = useI18n()
  if (hours.length === 0) return null
  const s = hoursStatus(hours)
  if (s.open) return <span className="open-st is-open"><i aria-hidden="true" />{t('hours.openUntil', { time: s.until })}</span>
  if (!s.next) return null
  const when = s.next.dayOffset === 0 ? t('hours.today') : s.next.dayOffset === 1 ? t('hours.tomorrow') : t(DAY_KEYS[s.next.weekday])
  return <span className="open-st"><i aria-hidden="true" />{t('hours.closedOpens', { when, time: s.next.time })}</span>
}

/** Weekly table: one line per day, closed days included. Week starts on Sunday. */
export function HoursTable({ hours }: { hours: OpenRange[] }) {
  const { t } = useI18n()
  if (hours.length === 0) return null
  return (
    <dl className="hours-table">
      {DAY_KEYS.map((k, d) => {
        const day = hours.filter(h => h.weekday === d)
        return (
          <div key={k} className={day.length ? '' : 'is-closed'}>
            <dt>{t(k)}</dt>
            <dd>{day.length ? day.map(h => <bdi key={h.opens} dir="ltr">{h.opens}–{h.closes}</bdi>) : t('hours.closed')}</dd>
          </div>
        )
      })}
    </dl>
  )
}
