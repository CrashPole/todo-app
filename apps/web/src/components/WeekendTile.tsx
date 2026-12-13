// Today's Weekend card: the events saved for the coming weekend and whether their tickets are
// sorted; nothing until something is saved. It shows this device's Weekend copy at once, then
// asks the server for the saved events (a plain read: no event search runs from here).
import { useEffect, useMemo, useState } from 'react'
import { isDone } from '../lib/logic.ts'
import { deviceTimeZone } from '../lib/profile.ts'
import { useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'
import {
  comingWeekend,
  formatEventWhen,
  formatWeekendRange,
  readWeekendCache,
  savedByDay,
  WEEKEND_EVENT_COLUMNS,
  weekendTileSummary,
  type WeekendEvent,
} from '../lib/weekend.ts'

/** How many saved events the card lists before "+N more". */
const SHOWN = 3

export function WeekendTile() {
  const { userId, profile, items } = useAppState()
  const timeZone = profile?.time_zone || deviceTimeZone()
  const weekend = useMemo(() => comingWeekend(new Date(), timeZone), [timeZone])
  const [fetched, setFetched] = useState<{ key: string; events: WeekendEvent[] } | null>(null)
  const key = `${userId ?? ''}:${weekend.friday}`

  useEffect(() => {
    if (!userId || (typeof navigator !== 'undefined' && navigator.onLine === false)) return
    let cancelled = false
    void supabase
      .from('weekend_events')
      .select(WEEKEND_EVENT_COLUMNS)
      .eq('weekend_start', weekend.friday)
      .eq('decision', 'saved')
      .gte('starts_on', weekend.from)
      .then(({ data, error }) => {
        // No Weekend tables yet, or offline: keep showing this device's copy.
        if (!cancelled && !error && data) setFetched({ key: `${userId}:${weekend.friday}`, events: data as WeekendEvent[] })
      })
    return () => {
      cancelled = true
    }
  }, [userId, weekend.friday, weekend.from])

  const events = useMemo(() => {
    if (fetched && fetched.key === key) return fetched.events
    const cached = readWeekendCache(userId)
    return cached && cached.weekend_start === weekend.friday ? cached.events : []
  }, [fetched, key, userId, weekend.friday])

  const saved = useMemo(() => savedByDay(events, weekend.from).flatMap((d) => d.events), [events, weekend.from])
  const tickets = useMemo(() => {
    const byId = new Map(items.map((i) => [i.id, i]))
    return saved.map((ev) => {
      const item = ev.item_id ? byId.get(ev.item_id) : undefined
      return item ? (isDone(item) ? 'sorted' : 'to get') : null
    })
  }, [saved, items])

  if (saved.length === 0) return null
  const open = tickets.filter((t) => t === 'to get').length
  const tracked = tickets.filter((t) => t !== null).length

  return (
    <section className="today-panel weekend-tile" aria-labelledby="today-weekend-heading">
      <div className="section-head">
        <h2 id="today-weekend-heading">This weekend</h2>
        <a className="muted small" href="#weekend">
          Overview
        </a>
      </div>
      <p className="muted small weekend-tile-sum">
        {formatWeekendRange(weekend.friday, weekend.sunday)} · {weekendTileSummary(saved.length, open, tracked)}
      </p>
      <ul className="weekend-tile-list">
        {saved.slice(0, SHOWN).map((ev, i) => (
          <li key={ev.id}>
            <a href="#weekend">
              <span className="weekend-tile-when">{formatEventWhen(ev.starts_on, ev.start_time)}</span>
              <span className="weekend-tile-name">{ev.name}</span>
            </a>
            {tickets[i] && (
              <span className={tickets[i] === 'sorted' ? 'weekend-tile-ticket sorted' : 'weekend-tile-ticket'}>
                {tickets[i] === 'sorted' ? 'Tickets sorted' : 'Tickets to get'}
              </span>
            )}
          </li>
        ))}
      </ul>
      {saved.length > SHOWN && (
        <p className="muted small weekend-tile-more">
          <a href="#weekend">+{saved.length - SHOWN} more</a>
        </p>
      )}
    </section>
  )
}
