// Opening hours: weekly windows in Israel time; works out "open now / opens next".

export type OpenRange = { weekday: number; opens: string; closes: string }
export type HoursStatus = { open: true; until: string } | { open: false; next: { weekday: number; time: string; dayOffset: number } | null }

/** Weekday (0 = Sunday) and "HH:MM" now in Israel. */
function israelNow(now = new Date()): { weekday: number; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { weekday, time: `${get('hour')}:${get('minute')}` }
}

export function hoursStatus(hours: OpenRange[], now = new Date()): HoursStatus {
  const { weekday, time } = israelNow(now)
  const today = hours.filter(h => h.weekday === weekday)
  const current = today.find(h => h.opens <= time && time < h.closes)
  if (current) return { open: true, until: current.closes }
  for (let offset = 0; offset < 8; offset++) {
    const day = (weekday + offset) % 7
    const next = hours.filter(h => h.weekday === day && (offset > 0 || h.opens > time)).sort((a, b) => a.opens.localeCompare(b.opens))[0]
    if (next) return { open: false, next: { weekday: day, time: next.opens, dayOffset: offset } }
  }
  return { open: false, next: null }
}
