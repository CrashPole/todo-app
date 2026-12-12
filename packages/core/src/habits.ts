/**
 * Habits: the built-ins, and the streak and totals logic shared by Today, Numbers and
 * reminders, so they always agree.
 *
 * Everything works on calendar dates ("YYYY-MM-DD", the owner's own local day) and does
 * its arithmetic in UTC, so daylight saving never adds or loses a day. The only place a
 * time zone matters is turning an instant into a local date: `localDate` / `todayIn`.
 *
 * Rules:
 * - A day counts for a daily habit if it has any log that day.
 * - Today not done yet doesn't break a streak: the day isn't over.
 * - A rest day (a log with source 'rest') keeps a daily streak going but adds nothing:
 *   it isn't counted in the streak's length, in totals or in "days done".
 * - A weekly habit's week (ISO week, Monday to Sunday) counts when its logs reach
 *   weekly_target, by number of logs or by the sum of their values.
 */

import type { BuiltInHabitKey, DateOnly, HabitCadence, HabitLogRow, HabitRoutine, HabitRow } from './db.ts'

/** What the streak and totals functions need from a log. */
export type HabitLogLike = Pick<HabitLogRow, 'local_date' | 'value' | 'source'>
/** What the streak functions need from a habit. */
export type HabitLike = Pick<HabitRow, 'cadence' | 'weekly_target' | 'weekly_measure'>

export const REST_SOURCE = 'rest'

export interface BuiltInHabit {
  key: BuiltInHabitKey
  name: string
  cadence: HabitCadence
  weekly_target: number | null
  weekly_measure: 'count' | 'sum'
  unit: string
  routine: HabitRoutine
  source: 'auto'
}

/** Created for every user on first open, in this order. */
export const BUILT_IN_HABITS: readonly BuiltInHabit[] = [
  { key: 'meditate', name: 'Meditate', cadence: 'daily', weekly_target: null, weekly_measure: 'count', unit: 'minutes', routine: 'morning', source: 'auto' },
  { key: 'gratitude', name: 'Gratitude', cadence: 'daily', weekly_target: null, weekly_measure: 'count', unit: 'entries', routine: 'evening', source: 'auto' },
  { key: 'journal', name: 'Journal', cadence: 'daily', weekly_target: null, weekly_measure: 'count', unit: 'entries', routine: 'evening', source: 'auto' },
  { key: 'run', name: 'Run', cadence: 'weekly', weekly_target: 1, weekly_measure: 'count', unit: 'km', routine: 'any', source: 'auto' },
  { key: 'read', name: 'Read', cadence: 'daily', weekly_target: null, weekly_measure: 'count', unit: 'entries', routine: 'any', source: 'auto' },
]

/** The built-ins this user doesn't have yet (archived ones count as had). */
export function missingBuiltIns(habits: readonly Pick<HabitRow, 'key'>[]): BuiltInHabit[] {
  const have = new Set(habits.map((h) => h.key))
  return BUILT_IN_HABITS.filter((b) => !have.has(b.key))
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Days since 1970-01-01 for a "YYYY-MM-DD" date. Throws on anything else. */
export function dayNumber(date: DateOnly): number {
  const m = DATE_RE.exec(date)
  if (!m) throw new RangeError(`Not a date: ${date}`)
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  const back = new Date(ms)
  if (back.getUTCDate() !== Number(m[3]) || back.getUTCMonth() !== Number(m[2]) - 1) {
    throw new RangeError(`Not a date: ${date}`)
  }
  return ms / DAY_MS
}

/** The "YYYY-MM-DD" date for a day number. */
export function fromDayNumber(n: number): DateOnly {
  return new Date(n * DAY_MS).toISOString().slice(0, 10)
}

export function addDays(date: DateOnly, days: number): DateOnly {
  return fromDayNumber(dayNumber(date) + days)
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return dayNumber(to) - dayNumber(from)
}

/** 1 = Monday ... 7 = Sunday. */
export function isoWeekday(date: DateOnly): number {
  // 1970-01-01 was a Thursday.
  return ((((dayNumber(date) + 3) % 7) + 7) % 7) + 1
}

/** The Monday that starts this date's ISO week. */
export function weekStart(date: DateOnly): DateOnly {
  return addDays(date, 1 - isoWeekday(date))
}

/** ISO week key, e.g. "2026-W50". Week 1 holds the year's first Thursday. */
export function isoWeek(date: DateOnly): string {
  const thursday = addDays(date, 4 - isoWeekday(date))
  const year = thursday.slice(0, 4)
  const week = Math.floor(daysBetween(`${year}-01-01`, thursday) / 7) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** Month key, e.g. "2026-12". */
export function monthKey(date: DateOnly): string {
  dayNumber(date)
  return date.slice(0, 7)
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    formatters.set(timeZone, f)
  }
  return f
}

/** Whether `timeZone` is an IANA zone this runtime knows, e.g. "Europe/Amsterdam". */
export function isTimeZone(timeZone: string): boolean {
  try {
    formatter(timeZone)
    return true
  } catch {
    return false
  }
}

/**
 * The calendar date of `instant` in `timeZone`. An unknown or empty zone falls back to
 * UTC rather than throwing, so a bad setting never stops the app.
 */
export function localDate(instant: Date | number | string, timeZone: string): DateOnly {
  const when = instant instanceof Date ? instant : new Date(instant)
  if (Number.isNaN(when.getTime())) throw new RangeError(`Not a time: ${String(instant)}`)
  const f = isTimeZone(timeZone) ? formatter(timeZone) : formatter('UTC')
  const parts = Object.fromEntries(f.formatToParts(when).map((p) => [p.type, p.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

/** Today's date in `timeZone`. */
export function todayIn(timeZone: string, now: Date | number = Date.now()): DateOnly {
  return localDate(now, timeZone)
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

export const isRest = (log: Pick<HabitLogLike, 'source'>) => log.source === REST_SOURCE

const valueOf = (log: HabitLogLike) => {
  const v = Number(log.value)
  return Number.isFinite(v) ? v : 0
}

/** Dates with a real (not rest) log, and dates marked as rest days only. */
function dayKinds(logs: readonly HabitLogLike[]): { done: Set<DateOnly>; rest: Set<DateOnly> } {
  const done = new Set<DateOnly>()
  const rest = new Set<DateOnly>()
  for (const log of logs) (isRest(log) ? rest : done).add(log.local_date)
  for (const d of done) rest.delete(d)
  return { done, rest }
}

export interface Total {
  /** Logs, rest days left out. */
  count: number
  /** Sum of their values (minutes, km ...). */
  value: number
}

function totalsBy(logs: readonly HabitLogLike[], key: (date: DateOnly) => string): Record<string, Total> {
  const out: Record<string, Total> = {}
  for (const log of logs) {
    if (isRest(log)) continue
    const k = key(log.local_date)
    const t = (out[k] ??= { count: 0, value: 0 })
    t.count++
    t.value += valueOf(log)
  }
  return out
}

/** Totals per date, "YYYY-MM-DD". */
export const totalsByDay = (logs: readonly HabitLogLike[]) => totalsBy(logs, (d) => d)
/** Totals per ISO week, "2026-W50". */
export const totalsByWeek = (logs: readonly HabitLogLike[]) => totalsBy(logs, isoWeek)
/** Totals per month, "2026-12". */
export const totalsByMonth = (logs: readonly HabitLogLike[]) => totalsBy(logs, monthKey)

/** Totals from `from` to `to`, both included. */
export function totalBetween(logs: readonly HabitLogLike[], from: DateOnly, to: DateOnly): Total {
  const a = dayNumber(from)
  const b = dayNumber(to)
  const t: Total = { count: 0, value: 0 }
  for (const log of logs) {
    if (isRest(log)) continue
    const n = dayNumber(log.local_date)
    if (n < a || n > b) continue
    t.count++
    t.value += valueOf(log)
  }
  return t
}

/** How many different days in `month` ("2026-12") the habit was done, rest days left out. */
export function daysDoneInMonth(logs: readonly HabitLogLike[], month: string): number {
  const { done } = dayKinds(logs)
  let n = 0
  for (const d of done) if (d.startsWith(`${month}-`)) n++
  return n
}

export interface SeriesDay extends Total {
  date: DateOnly
  done: boolean
  /** Marked as a rest day and not done. */
  rest: boolean
}

/** One entry per day from `from` to `to`, both included, empty days too. */
export function dailySeries(logs: readonly HabitLogLike[], from: DateOnly, to: DateOnly): SeriesDay[] {
  const a = dayNumber(from)
  const b = dayNumber(to)
  if (b < a) return []
  const totals = totalsByDay(logs)
  const { rest } = dayKinds(logs)
  const out: SeriesDay[] = []
  for (let n = a; n <= b; n++) {
    const date = fromDayNumber(n)
    const t = totals[date]
    out.push({ date, count: t?.count ?? 0, value: t?.value ?? 0, done: !!t, rest: !t && rest.has(date) })
  }
  return out
}

// ---------------------------------------------------------------------------
// Streaks
// ---------------------------------------------------------------------------

export interface Streak {
  /** Days (daily) or weeks (weekly) in the streak still going; 0 if none. */
  current: number
  /** The longest streak ever. */
  longest: number
  /** Today (or this week) is already done. */
  doneNow: boolean
}

export interface StreakOptions {
  /** Count rest days as keeping a daily streak (default true). */
  restDays?: boolean
}

/**
 * Streak of a daily habit on `today`. Days after `today` are ignored. Rest days bridge
 * a streak but don't lengthen it; a run of only rest days is no streak.
 */
export function dailyStreak(logs: readonly HabitLogLike[], today: DateOnly, options: StreakOptions = {}): Streak {
  const { done, rest } = dayKinds(logs)
  if (options.restDays === false) rest.clear()
  const t = dayNumber(today)
  const has = (n: number) => {
    const d = fromDayNumber(n)
    return done.has(d) || rest.has(d)
  }

  // Current: from today if it has a log, else from yesterday (today isn't over).
  let current = 0
  for (let n = has(t) ? t : t - 1; has(n); n--) if (done.has(fromDayNumber(n))) current++

  // Longest: runs of consecutive days with a log, counting only done days.
  const days = [...done, ...rest].map(dayNumber).filter((n) => n <= t).sort((x, y) => x - y)
  let longest = 0
  let run = 0
  let prev = Number.NaN
  for (const n of days) {
    if (n !== prev + 1) run = 0
    if (done.has(fromDayNumber(n))) run++
    longest = Math.max(longest, run)
    prev = n
  }
  return { current, longest: Math.max(longest, current), doneNow: done.has(today) }
}

/** How far each ISO week has got, by its Monday's day number. */
function weekProgress(logs: readonly HabitLogLike[], measure: 'count' | 'sum'): Map<number, number> {
  const out = new Map<number, number>()
  for (const log of logs) {
    if (isRest(log)) continue
    const monday = dayNumber(weekStart(log.local_date))
    out.set(monday, (out.get(monday) ?? 0) + (measure === 'sum' ? valueOf(log) : 1))
  }
  return out
}

/** Whether a week's progress meets the target (null or 0 means once). */
const meets = (progress: number | undefined, target: number | null) =>
  progress !== undefined && progress > 0 && progress >= (target && target > 0 ? target : 0)

/**
 * Streak of a weekly habit, in weeks, on `today`. This week only counts once its target
 * is met; until then it doesn't break the streak. Weeks after this one are ignored.
 */
export function weeklyStreak(
  logs: readonly HabitLogLike[],
  today: DateOnly,
  target: number | null,
  measure: 'count' | 'sum' = 'count',
): Streak {
  const progress = weekProgress(logs, measure)
  const thisWeek = dayNumber(weekStart(today))
  const met = (monday: number) => meets(progress.get(monday), target)

  let current = 0
  for (let w = met(thisWeek) ? thisWeek : thisWeek - 7; met(w); w -= 7) current++

  const weeks = [...progress.keys()].filter((w) => w <= thisWeek && met(w)).sort((x, y) => x - y)
  let longest = 0
  let run = 0
  let prev = Number.NaN
  for (const w of weeks) {
    run = w === prev + 7 ? run + 1 : 1
    longest = Math.max(longest, run)
    prev = w
  }
  return { current, longest, doneNow: met(thisWeek) }
}

/** The streak of any habit: days for daily habits, weeks for weekly ones. */
export function habitStreak(
  habit: HabitLike,
  logs: readonly HabitLogLike[],
  today: DateOnly,
  options: StreakOptions = {},
): Streak {
  return habit.cadence === 'weekly'
    ? weeklyStreak(logs, today, habit.weekly_target, habit.weekly_measure)
    : dailyStreak(logs, today, options)
}

/** Progress of a weekly habit this week: how far, out of what. */
export function weekSoFar(habit: HabitLike, logs: readonly HabitLogLike[], today: DateOnly): { progress: number; target: number } {
  const progress = weekProgress(logs, habit.weekly_measure).get(dayNumber(weekStart(today))) ?? 0
  return { progress, target: habit.weekly_target && habit.weekly_target > 0 ? habit.weekly_target : 1 }
}

/** The logs of one habit. */
export function logsFor<T extends Pick<HabitLogRow, 'habit_id'>>(habitId: string, logs: readonly T[]): T[] {
  return logs.filter((l) => l.habit_id === habitId)
}

/** A habit name tidied for saving (spaces collapsed, at most 60 characters), or null if empty. */
export function cleanHabitName(name: string): string | null {
  const clean = name.replace(/\s+/g, ' ').trim().slice(0, 60).trim()
  return clean || null
}
