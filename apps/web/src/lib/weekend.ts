// Weekend tab: pure client-side helpers for the coming Friday–Sunday window,
// interest chips, safe link checks, caching, and saving events as to-dos.
import { addDays, type DateOnly } from '@kuteos/core'
import type { NewTask } from './todo.ts'

export type WeekendCategory = 'parties' | 'culture'

/** The `weekend_events` columns the app reads. */
export const WEEKEND_EVENT_COLUMNS =
  'id, weekend_start, category, city, name, venue, starts_on, start_time, price, reason, link, decision, item_id, fetched_at'
export type EventDecision = 'new' | 'saved' | 'dismissed'

export interface WeekendPrefs {
  city: string
  parties_interests: string[]
  culture_interests: string[]
  updated_at?: string
}

export interface WeekendEvent {
  id: string
  weekend_start: DateOnly
  category: WeekendCategory
  city: string
  name: string
  venue: string
  starts_on: DateOnly
  start_time: string | null
  price: string | null
  reason: string
  link: string
  decision: EventDecision
  item_id: string | null
  fetched_at: string
}

export interface WeekendLook {
  weekend_start: DateOnly
  category: WeekendCategory
  city: string
  interests: string[]
  looked_at: string
}

export interface WeekendWindow {
  today: DateOnly
  thursday: DateOnly
  friday: DateOnly
  sunday: DateOnly
  from: DateOnly
}

export interface WeekendResponse {
  status: 'ok' | 'no_city' | 'limit'
  weekend_start: DateOnly
  events: WeekendEvent[]
  looks: WeekendLook[]
  looked: WeekendCategory[]
}

export interface WeekendCache {
  weekend_start: DateOnly
  prefs: WeekendPrefs | null
  events: WeekendEvent[]
  looks: WeekendLook[]
  savedAt: string
}

export const PARTIES_CHIPS: readonly string[] = [
  'techno',
  'house',
  'jazz',
  'live bands',
  'indie',
  'disco',
  'ambient',
  'festivals',
  'late night',
]

export const CULTURE_CHIPS: readonly string[] = [
  'contemporary art',
  'museums',
  'theatre in English',
  'independent film',
  'classical',
  'talks',
  'photography',
  'architecture',
  'dance',
]

export const MAX_INTERESTS = 20
const THURSDAY_REFRESH_HOUR = 6
const CACHE_PREFIX = 'kuteos.weekend.'

// ---------------------------------------------------------------------------
// Local dates & the coming Friday–Sunday window (mirrors Edge Function)
// ---------------------------------------------------------------------------

/** Local calendar date (YYYY-MM-DD) and hour (0..23) in `timeZone` (falls back to UTC). */
export function localDateTime(now: Date, timeZone: string): { date: DateOnly; hour: number } {
  const format = (zone: string) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
    const hour = Number(get('hour')) % 24
    return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number.isFinite(hour) ? hour : 0 }
  }
  try {
    return format(timeZone)
  } catch {
    return format('UTC')
  }
}

/** ISO weekday for a YYYY-MM-DD date: 1 = Monday .. 5 = Friday .. 7 = Sunday. */
export function isoWeekday(date: DateOnly): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

/**
 * The coming Friday–Sunday window in `timeZone`.
 * Monday–Friday: this week's Friday–Sunday.
 * Saturday–Sunday: the ongoing weekend (`from` = today so past days drop off).
 */
export function comingWeekend(now: Date, timeZone: string): WeekendWindow {
  const { date: today } = localDateTime(now, timeZone)
  const day = isoWeekday(today)
  const friday = day <= 5 ? addDays(today, 5 - day) : addDays(today, -(day - 5))
  const thursday = addDays(friday, -1)
  const sunday = addDays(friday, 2)
  const from = today > friday ? today : friday
  return { today, thursday, friday, sunday, from }
}

// ---------------------------------------------------------------------------
// City & interest chips
// ---------------------------------------------------------------------------

export function cleanCity(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, 120)
}

export function cleanInterest(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, 60)
}

export function cleanInterests(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of value) {
    const item = cleanInterest(raw)
    if (!item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= MAX_INTERESTS) break
  }
  return out
}

const normKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

export function sameInterests(a: readonly string[], b: readonly string[]): boolean {
  const na = [...new Set(a.map(normKey).filter(Boolean))].sort()
  const nb = [...new Set(b.map(normKey).filter(Boolean))].sort()
  return na.length === nb.length && na.every((v, i) => v === nb[i])
}

export function hasInterest(list: readonly string[], chip: string): boolean {
  const key = normKey(chip)
  return Boolean(key) && list.some((item) => normKey(item) === key)
}

/** Toggles a short interest chip on or off (case-insensitive, capped at MAX_INTERESTS). */
export function toggleInterest(list: readonly string[], chip: string): string[] {
  const clean = cleanInterest(chip)
  if (!clean) return [...list]
  const key = normKey(clean)
  if (list.some((item) => normKey(item) === key)) {
    return list.filter((item) => normKey(item) !== key)
  }
  if (list.length >= MAX_INTERESTS) return [...list]
  return [...list, clean]
}

/** Adds one or more comma-separated custom interests to the list. */
export function addCustomInterests(list: readonly string[], raw: string): string[] {
  const parts = raw.split(',').map(cleanInterest).filter(Boolean)
  if (parts.length === 0) return [...list]
  return cleanInterests([...list, ...parts])
}

/** Whether a fresh look is due automatically (matches Edge Function rules). */
export function isAutoLookDue(
  look: WeekendLook | null,
  window: WeekendWindow,
  city: string,
  interests: readonly string[],
  now: Date,
  timeZone: string,
): boolean {
  const clean = cleanCity(city)
  if (!clean) return false
  if (!look || look.weekend_start !== window.friday) return true
  if (normKey(look.city) !== normKey(clean)) return true
  if (!sameInterests(look.interests, interests)) return true
  const nowLocal = localDateTime(now, timeZone)
  const pastThursdayMorning =
    nowLocal.date > window.thursday || (nowLocal.date === window.thursday && nowLocal.hour >= THURSDAY_REFRESH_HOUR)
  if (!pastThursdayMorning) return false
  const lookedMs = Date.parse(look.looked_at)
  if (!Number.isFinite(lookedMs)) return true
  const lookLocal = localDateTime(new Date(lookedMs), timeZone)
  return lookLocal.date < window.thursday || (lookLocal.date === window.thursday && lookLocal.hour < THURSDAY_REFRESH_HOUR)
}

// ---------------------------------------------------------------------------
// Events, links, formatting, and saving as to-dos
// ---------------------------------------------------------------------------

/** Strict https:// check so event links are always safe external web URLs. */
export function safeEventLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!/^https:\/\//i.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' && parsed.hostname.includes('.') ? parsed.toString() : null
  } catch {
    return null
  }
}

/** Events visible on a list: right category, not dismissed, not past, valid https:// link, matching city. */
export function visibleEvents(
  events: readonly WeekendEvent[],
  category: WeekendCategory,
  fromDate: DateOnly,
  city?: string,
): WeekendEvent[] {
  const cityKey = city ? normKey(city) : ''
  return events
    .filter((ev) => {
      if (ev.category !== category) return false
      if (ev.decision === 'dismissed') return false
      if (ev.starts_on < fromDate) return false
      if (!safeEventLink(ev.link)) return false
      if (cityKey && normKey(ev.city) !== cityKey) return false
      return true
    })
    .slice()
    .sort(
      (a, b) =>
        a.starts_on.localeCompare(b.starts_on) ||
        (a.start_time ?? '99:99').localeCompare(b.start_time ?? '99:99') ||
        a.name.localeCompare(b.name),
    )
}

/** Converts a Weekend event into a task with its date and https:// link. */
/** True when the price says the event costs nothing. */
export function isFreeEvent(price: string | null | undefined): boolean {
  return /\b(free|gratis|gratuit|kostenlos|ücretsiz|bedava)\b/i.test(price ?? '')
}

/** When to get the tickets: the day before the event, or today if that has passed. */
export function ticketDueOn(startsOn: DateOnly, today?: DateOnly): DateOnly {
  const before = addDays(startsOn, -1)
  return today && before < today ? today : before
}

/**
 * The to-do a saved event makes: "Buy tickets: …" ("Get tickets: …" when it is free), due the day
 * before, with the venue, day and price as its note and the event's link.
 */
export function eventTaskInput(
  ev: Pick<WeekendEvent, 'name' | 'venue' | 'starts_on' | 'start_time' | 'price' | 'link'>,
  today?: DateOnly,
): NewTask {
  const details = [ev.venue, formatEventWhen(ev.starts_on, ev.start_time), ev.price].filter(Boolean).join(' · ')
  return {
    title: `${isFreeEvent(ev.price) ? 'Get' : 'Buy'} tickets: ${ev.name}`,
    dueOn: ticketDueOn(ev.starts_on, today),
    body: details || null,
    url: safeEventLink(ev.link),
  }
}

/** The Today card's line: "2 saved · 1 ticket to get", "· tickets sorted" once all are done. */
export function weekendTileSummary(saved: number, ticketsToGet: number, ticketTodos: number): string {
  const head = `${saved} saved`
  if (ticketTodos === 0) return head
  if (ticketsToGet === 0) return `${head} · tickets sorted`
  return `${head} · ${ticketsToGet} ${ticketsToGet === 1 ? 'ticket' : 'tickets'} to get`
}

/** The Overview: saved events from today on, both lists, grouped by day in time order. */
export function savedByDay(
  events: readonly WeekendEvent[],
  fromDate: DateOnly,
): { day: DateOnly; events: WeekendEvent[] }[] {
  const saved = events
    .filter((ev) => ev.decision === 'saved' && ev.starts_on >= fromDate && safeEventLink(ev.link))
    .slice()
    .sort(
      (a, b) =>
        a.starts_on.localeCompare(b.starts_on) ||
        (a.start_time ?? '99:99').localeCompare(b.start_time ?? '99:99') ||
        a.name.localeCompare(b.name),
    )
  const days: { day: DateOnly; events: WeekendEvent[] }[] = []
  for (const ev of saved) {
    const last = days[days.length - 1]
    if (last && last.day === ev.starts_on) last.events.push(ev)
    else days.push({ day: ev.starts_on, events: [ev] })
  }
  return days
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function parseDateParts(date: DateOnly): { day: number; month: number; weekday: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  if (Number.isNaN(d.getTime())) return null
  return { day: d.getUTCDate(), month: d.getUTCMonth(), weekday: d.getUTCDay() }
}

/** Human-friendly range for the header, e.g. "Fri 18 – Sun 20 Dec" or "Fri 30 Jan – Sun 1 Feb". */
export function formatWeekendRange(friday: DateOnly, sunday: DateOnly): string {
  const f = parseDateParts(friday)
  const s = parseDateParts(sunday)
  if (!f || !s) return `${friday} – ${sunday}`
  if (f.month === s.month) {
    return `${WEEKDAYS[f.weekday]} ${f.day} – ${WEEKDAYS[s.weekday]} ${s.day} ${MONTHS[s.month]}`
  }
  return `${WEEKDAYS[f.weekday]} ${f.day} ${MONTHS[f.month]} – ${WEEKDAYS[s.weekday]} ${s.day} ${MONTHS[s.month]}`
}

/** Event day & optional start time, e.g. "Sat 19 Dec · 22:00". */
export function formatEventWhen(startsOn: DateOnly, startTime: string | null): string {
  const p = parseDateParts(startsOn)
  const day = p ? `${WEEKDAYS[p.weekday]} ${p.day} ${MONTHS[p.month]}` : startsOn
  return startTime ? `${day} · ${startTime}` : day
}

/** Friendly hostname for an event link, e.g. "ra.co". */
export function eventHost(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./i, '')
  } catch {
    return 'Event page'
  }
}

/** Relative label for when a list was last refreshed. */
export function formatLookedAt(iso: string | null | undefined, now: Date = new Date()): string | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return null
  const diffMin = Math.max(0, Math.round((now.getTime() - ms) / 60_000))
  if (diffMin < 1) return 'Updated just now'
  if (diffMin < 60) return `Updated ${diffMin}m ago`
  const diffHours = Math.round(diffMin / 60)
  if (diffHours < 24) return `Updated ${diffHours}h ago`
  const diffDays = Math.round(diffHours / 24)
  return diffDays === 1 ? 'Updated yesterday' : `Updated ${diffDays}d ago`
}

// ---------------------------------------------------------------------------
// Response parsing & localStorage cache (so the tab opens immediately)
// ---------------------------------------------------------------------------

function isEvent(raw: unknown): raw is WeekendEvent {
  if (!raw || typeof raw !== 'object') return false
  const e = raw as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.weekend_start === 'string' &&
    (e.category === 'parties' || e.category === 'culture') &&
    typeof e.name === 'string' &&
    typeof e.venue === 'string' &&
    typeof e.starts_on === 'string' &&
    typeof e.link === 'string' &&
    safeEventLink(e.link) !== null &&
    (e.decision === 'new' || e.decision === 'saved' || e.decision === 'dismissed')
  )
}

function isLook(raw: unknown): raw is WeekendLook {
  if (!raw || typeof raw !== 'object') return false
  const l = raw as Record<string, unknown>
  return (
    typeof l.weekend_start === 'string' &&
    (l.category === 'parties' || l.category === 'culture') &&
    typeof l.city === 'string' &&
    Array.isArray(l.interests) &&
    typeof l.looked_at === 'string'
  )
}

/** Validates the JSON returned by the `weekend` Edge Function. */
export function readWeekendResponse(data: unknown): WeekendResponse | null {
  if (!data || typeof data !== 'object') return null
  const d = data as Record<string, unknown>
  const status = d.status === 'ok' || d.status === 'no_city' || d.status === 'limit' ? d.status : null
  if (!status || typeof d.weekend_start !== 'string') return null
  const events = Array.isArray(d.events) ? d.events.filter(isEvent) : []
  const looks = Array.isArray(d.looks) ? d.looks.filter(isLook) : []
  const looked = Array.isArray(d.looked)
    ? d.looked.filter((c): c is WeekendCategory => c === 'parties' || c === 'culture')
    : []
  return { status, weekend_start: d.weekend_start, events, looks, looked }
}

export function readWeekendCache(userId: string | null): WeekendCache | null {
  if (!userId) return null
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<WeekendCache>
    if (!parsed || typeof parsed.weekend_start !== 'string') return null
    const prefs: WeekendPrefs | null =
      parsed.prefs && typeof parsed.prefs.city === 'string'
        ? {
            city: cleanCity(parsed.prefs.city),
            parties_interests: cleanInterests(parsed.prefs.parties_interests),
            culture_interests: cleanInterests(parsed.prefs.culture_interests),
            updated_at: parsed.prefs.updated_at,
          }
        : null
    return {
      weekend_start: parsed.weekend_start,
      prefs,
      events: Array.isArray(parsed.events) ? parsed.events.filter(isEvent) : [],
      looks: Array.isArray(parsed.looks) ? parsed.looks.filter(isLook) : [],
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : '',
    }
  } catch {
    return null
  }
}

export function writeWeekendCache(userId: string | null, cache: WeekendCache): void {
  if (!userId) return
  try {
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, JSON.stringify(cache))
  } catch {
    // private mode / quota — cache is optional
  }
}
