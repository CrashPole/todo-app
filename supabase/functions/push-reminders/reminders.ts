/**
 * Which reminders are due on this run, and what they say.
 *
 * The function runs every 15 minutes. Each run takes the quarter hour nearest to now (so a
 * run a few seconds early or late is the same run) and looks back to the one before it:
 * a morning or evening time is due when, in the owner's time zone, it falls after the last
 * run's local time and at or before this one's. Working from instants keeps daylight saving
 * right: when the clocks go forward, the skipped times fall inside the longer window; when
 * they go back, the window across the change is empty and the repeated hour's times come
 * round a second time, where `last_sent` stops them being sent twice.
 *
 * The routine logic below is a small copy of packages/core/src/routines.ts and habits.ts
 * (Edge Functions can't import from outside supabase/functions when deployed); the core
 * tests check that both give the same answer.
 *
 * Payloads hold the routine and a count only: no habit names, and never journal or
 * gratitude text.
 */

export type RoutineName = 'morning' | 'evening'

export const SLOT_MS = 15 * 60_000
const DAY_MINUTES = 1440

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

const clocks = new Map<string, Intl.DateTimeFormat>()

function clock(timeZone: string): Intl.DateTimeFormat {
  let f = clocks.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    clocks.set(timeZone, f)
  }
  return f
}

/** Whether this runtime knows the IANA zone. An unknown one is treated as UTC. */
export function isTimeZone(timeZone: string): boolean {
  try {
    clock(timeZone)
    return true
  } catch {
    return false
  }
}

/** The owner's local date ("YYYY-MM-DD") and minutes after midnight at `instant`. */
export function localClock(instant: number, timeZone: string): { date: string; minutes: number } {
  const f = isTimeZone(timeZone) ? clock(timeZone) : clock('UTC')
  const p = Object.fromEntries(f.formatToParts(new Date(instant)).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: (Number(p.hour) % 24) * 60 + Number(p.minute) }
}

/** The quarter hour nearest to `now`. Every zone's offset is a multiple of 15 minutes. */
export function slotOf(now: number): number {
  return Math.round(now / SLOT_MS) * SLOT_MS
}

/** Minutes after midnight for "07:00" or "07:00:00", or null. */
export function minutesOf(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((time ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  return h > 23 || min > 59 ? null : h * 60 + min
}

/**
 * Whether a time of day (minutes after midnight) is due on the run at `slot`, and if so the
 * local date it belongs to. Null when it isn't due.
 */
export function dueDate(minutes: number, slot: number, timeZone: string): string | null {
  const prev = localClock(slot - SLOT_MS, timeZone)
  const cur = localClock(slot, timeZone)
  if (cur.minutes > prev.minutes) {
    return minutes > prev.minutes && minutes <= cur.minutes ? cur.date : null
  }
  // Past midnight (a short step back on the clock face). A long step back is the clocks
  // going back an hour: that window is empty, its times were sent the first time round.
  if (cur.minutes + DAY_MINUTES - prev.minutes > 3 * 60) return null
  if (minutes > prev.minutes) return prev.date
  if (minutes <= cur.minutes) return cur.date
  return null
}

export interface ProfileTimes {
  time_zone: string | null
  morning_time: string | null
  evening_time: string | null
}

export interface Due {
  routine: RoutineName
  /** The owner's local date of the reminder. */
  date: string
  /** "2026-12-12/morning": stored as last_sent so it is sent once. */
  key: string
}

/** The routines whose time is due on this run for one person. */
export function dueRoutines(profile: ProfileTimes, slot: number): Due[] {
  const zone = profile.time_zone && isTimeZone(profile.time_zone) ? profile.time_zone : 'UTC'
  const out: Due[] = []
  const times: [RoutineName, number][] = [
    ['morning', minutesOf(profile.morning_time) ?? 7 * 60],
    ['evening', minutesOf(profile.evening_time) ?? 21 * 60],
  ]
  for (const [routine, minutes] of times) {
    const date = dueDate(minutes, slot, zone)
    if (date) out.push({ routine, date, key: `${date}/${routine}` })
  }
  return out
}

// ---------------------------------------------------------------------------
// Routines (a copy of packages/core: routineProgress and doneToday)
// ---------------------------------------------------------------------------

export interface ReminderHabit {
  id: string
  cadence: 'daily' | 'weekly'
  weekly_target: number | null
  weekly_measure: 'count' | 'sum'
  routine: 'morning' | 'evening' | 'any'
  archived_at: string | null
}

export interface ReminderLog {
  habit_id: string
  local_date: string
  value: number | string
  source: string
}

const DAY_MS = 86_400_000

function dayNumber(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) throw new RangeError(`Not a date: ${date}`)
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS
}

/** Day number of the Monday that starts the date's ISO week. */
function mondayOf(date: string): number {
  const n = dayNumber(date)
  // 1970-01-01 was a Thursday: (n + 3) % 7 is 0 on Mondays.
  return n - ((((n + 3) % 7) + 7) % 7)
}

/** The Monday of the date's week, "YYYY-MM-DD": the earliest log a reminder needs. */
export function weekStartOf(date: string): string {
  return new Date(mondayOf(date) * DAY_MS).toISOString().slice(0, 10)
}

const isRest = (log: ReminderLog) => log.source === 'rest'

function doneToday(habit: ReminderHabit, logs: readonly ReminderLog[], today: string): boolean {
  const own = logs.filter((l) => l.habit_id === habit.id && !isRest(l))
  if (own.some((l) => l.local_date === today)) return true
  if (habit.cadence !== 'weekly') return false
  const monday = mondayOf(today)
  let progress = 0
  for (const log of own) {
    if (mondayOf(log.local_date) !== monday) continue
    const v = Number(log.value)
    progress += habit.weekly_measure === 'sum' ? (Number.isFinite(v) ? v : 0) : 1
  }
  const target = habit.weekly_target && habit.weekly_target > 0 ? habit.weekly_target : 1
  return progress > 0 && progress >= target
}

/** How many of a routine's practices are still open today, out of how many. */
export function openPractices(
  habits: readonly ReminderHabit[],
  logs: readonly ReminderLog[],
  routine: RoutineName,
  today: string,
): { open: number; total: number } {
  const list = habits.filter((h) => !h.archived_at && h.routine === routine)
  return { open: list.filter((h) => !doneToday(h, logs, today)).length, total: list.length }
}

// ---------------------------------------------------------------------------
// The message
// ---------------------------------------------------------------------------

export interface ReminderPayload {
  title: string
  body: string
  /** The page to open, as a hash inside the app. */
  url: string
  /** Replaces an older reminder of the same routine still on screen. */
  tag: string
  routine: RoutineName
  open: number
  total: number
}

/** What the notification says, or null when there is nothing left to do. */
export function reminderPayload(routine: RoutineName, open: number, total: number): ReminderPayload | null {
  if (total <= 0 || open <= 0) return null
  const what = (n: number) => `${routine} ${n === 1 ? 'practice' : 'practices'}`
  const body = open === total
    ? `${open} ${what(open)} today. Tap to start.`
    : `${open} of ${total} ${what(total)} still to do. Tap to carry on.`
  return {
    title: routine === 'morning' ? 'Good morning' : 'Good evening',
    body,
    url: '#today',
    tag: `kuteos-${routine}`,
    routine,
    open,
    total,
  }
}

// ---------------------------------------------------------------------------
// One run
// ---------------------------------------------------------------------------

export interface SubscriptionRow {
  id: string
  user_id: string
  endpoint: string
  p256dh: string
  auth: string
  morning: boolean
  evening: boolean
  last_sent: string | null
}

export interface ProfileRow extends ProfileTimes {
  user_id: string
}

export interface ReminderStore {
  /** Every subscription with the morning or evening reminder on. */
  subscriptions(): Promise<SubscriptionRow[]>
  profiles(userIds: string[]): Promise<ProfileRow[]>
  /** The person's habits, and their logs from `from` to `to` (local dates, inclusive). */
  practice(userId: string, from: string, to: string): Promise<{ habits: ReminderHabit[]; logs: ReminderLog[] }>
  /** A reminder was accepted by the push service. */
  sent(id: string, key: string, at: Date): Promise<void>
  /** The push service says these subscriptions are gone. */
  remove(ids: string[]): Promise<void>
}

export type Sender = (subscription: SubscriptionRow, payload: ReminderPayload) => Promise<{ ok: boolean; gone: boolean; status: number }>

export interface RunSummary {
  slot: string
  people: number
  due: number
  sent: number
  nothingOpen: number
  gone: number
  failed: number
}

const DEFAULT_TIMES: ProfileTimes = { time_zone: 'UTC', morning_time: '07:00', evening_time: '21:00' }

/** Sends the reminders due at `now`. Counts only in the summary, never who or what. */
export async function runReminders(store: ReminderStore, send: Sender, now: number): Promise<RunSummary> {
  const slot = slotOf(now)
  const summary: RunSummary = { slot: new Date(slot).toISOString(), people: 0, due: 0, sent: 0, nothingOpen: 0, gone: 0, failed: 0 }
  const subs = (await store.subscriptions()).filter((s) => s.morning || s.evening)
  const byUser = new Map<string, SubscriptionRow[]>()
  for (const s of subs) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s])
  summary.people = byUser.size
  if (byUser.size === 0) return summary

  const profiles = new Map((await store.profiles([...byUser.keys()])).map((p) => [p.user_id, p]))
  const gone: string[] = []

  for (const [userId, devices] of byUser) {
    const due = dueRoutines(profiles.get(userId) ?? DEFAULT_TIMES, slot)
    for (const d of due) {
      const targets = devices.filter((s) => s[d.routine] && s.last_sent !== d.key && !gone.includes(s.id))
      if (targets.length === 0) continue
      summary.due++
      const { habits, logs } = await store.practice(userId, weekStartOf(d.date), d.date)
      const { open, total } = openPractices(habits, logs, d.routine, d.date)
      const payload = reminderPayload(d.routine, open, total)
      if (!payload) {
        summary.nothingOpen++
        continue
      }
      const results = await Promise.all(targets.map(async (s) => {
        try {
          return { s, r: await send(s, payload) }
        } catch (error) {
          console.error(JSON.stringify({ fn: 'push-reminders', error: String(error) }))
          return { s, r: { ok: false, gone: false, status: 0 } }
        }
      }))
      for (const { s, r } of results) {
        if (r.ok) {
          summary.sent++
          await store.sent(s.id, d.key, new Date(now))
        } else if (r.gone) {
          summary.gone++
          gone.push(s.id)
        } else {
          summary.failed++
        }
      }
    }
  }
  if (gone.length) await store.remove(gone)
  return summary
}

// ---------------------------------------------------------------------------
// The cron secret
// ---------------------------------------------------------------------------

/** Compares two secrets in time that doesn't depend on where they differ. */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  if (!expected) return false
  const enc = new TextEncoder()
  // Hash both first, so the lengths are equal and nothing leaks through them.
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(given)),
    crypto.subtle.digest('SHA-256', enc.encode(expected)),
  ])
  const x = new Uint8Array(a)
  const y = new Uint8Array(b)
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}
