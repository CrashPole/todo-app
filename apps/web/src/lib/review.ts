// The weekly review (K2): on Sundays Today shows "Your week", and Numbers shows it any day
// for this week or last. The week's numbers come from morning.ts (weekNumbers, weekCells),
// so Today and the review always agree. Pure: no Supabase or React in here.
//
// Privacy: only counts and habit names go in. The journal prompt is picked here and the
// entry is written in the Journal page; journal text never comes through this file.
import {
  addDays,
  dayNumber,
  habitStreak,
  isoWeekday,
  logsFor,
  weekStart,
  type DateOnly,
  type HabitLogRow,
  type HabitRow,
  type ItemRow,
} from '@kuteos/core'
import { weekCells, weekNumbers, type WeekCell } from './morning.ts'
import { activeHabits, streakText, streakUnit } from './today.ts'

export type ReviewWhich = 'this' | 'last'

/** Whether a date is a Sunday: the day Today shows the review. */
export const isSunday = (date: DateOnly) => isoWeekday(date) === 7

/** The week to review: Monday to today (this week), or last Monday to last Sunday. */
export function reviewWeek(today: DateOnly, which: ReviewWhich): { from: DateOnly; to: DateOnly; end: DateOnly } {
  const from = which === 'this' ? weekStart(today) : addDays(weekStart(today), -7)
  const end = addDays(from, 6)
  return { from, to: which === 'this' ? today : end, end }
}

/**
 * The review the Numbers tab opens with: this week on Sunday or once this week already has
 * some activity; last week otherwise.
 */
export const defaultReview = (today: DateOnly, hasThisWeekActivity = false): ReviewWhich =>
  isSunday(today) || hasThisWeekActivity ? 'this' : 'last'

/** Whether this week (Monday to today) already has any completed tasks, reads or habit logs. */
export function hasWeekActivity(
  items: readonly ItemRow[],
  habits: readonly HabitRow[],
  logs: readonly HabitLogRow[],
  today: DateOnly,
  timeZone: string,
): boolean {
  const nums = weekNumbers(items, habits, logs, today, timeZone)
  if (nums.tasksDone > 0 || nums.minutesMeditated > 0 || (nums.kmRun ?? 0) > 0 || nums.articlesRead > 0) return true
  const from = weekStart(today)
  const activeIds = new Set(activeHabits(habits).map((h) => h.id))
  return logs.some((l) => activeIds.has(l.habit_id) && l.source !== 'rest' && l.local_date >= from && l.local_date <= today)
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const dayOfMonth = (date: DateOnly) => Number(date.slice(8, 10))
const monthName = (date: DateOnly) => MONTHS[Number(date.slice(5, 7)) - 1]!

/** "7 to 13 December", "30 November to 6 December", "29 December 2026 to 4 January 2027". */
export function weekRangeText(from: DateOnly, to: DateOnly): string {
  const end = `${dayOfMonth(to)} ${monthName(to)}`
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${dayOfMonth(from)} ${monthName(from)} ${from.slice(0, 4)} to ${end} ${to.slice(0, 4)}`
  if (from.slice(0, 7) !== to.slice(0, 7)) return `${dayOfMonth(from)} ${monthName(from)} to ${end}`
  return `${dayOfMonth(from)} to ${end}`
}

export interface ReviewDay {
  date: DateOnly
  /** "Mon". */
  label: string
  /** Names of the practices done that day, in the habits' order. Rest days don't count. */
  done: string[]
  /** After today: the week isn't there yet. */
  ahead: boolean
}

export interface ReviewStreak {
  id: string
  name: string
  /** "5 days", "2 days · longest 9". */
  text: string
}

export interface WeekReview {
  which: ReviewWhich
  from: DateOnly
  to: DateOnly
  /** "7 to 13 December". */
  range: string
  /** The same cells as "This week in numbers", for this week or last. */
  cells: WeekCell[]
  days: ReviewDay[]
  /** Practices done over the week, counting each habit once a day. */
  practiceTotal: number
  /** The three best streaks as they stood at the week's end (or today). */
  streaks: ReviewStreak[]
  prompt: string
}

export const MAX_REVIEW_STREAKS = 3

/** The week's review: numbers, practices per day, best streaks and the journal prompt. */
export function weekReview(
  items: readonly ItemRow[],
  habits: readonly HabitRow[],
  logs: readonly HabitLogRow[],
  today: DateOnly,
  timeZone: string,
  which: ReviewWhich,
): WeekReview {
  const { from, to, end } = reviewWeek(today, which)
  const cells = weekCells(weekNumbers(items, habits, logs, to, timeZone))
  const active = activeHabits(habits)
  const ids = new Set(active.map((h) => h.id))
  const doneOn = new Map<DateOnly, Set<string>>()
  for (const l of logs) {
    if (l.source === 'rest' || !ids.has(l.habit_id)) continue
    const set = doneOn.get(l.local_date) ?? new Set<string>()
    set.add(l.habit_id)
    doneOn.set(l.local_date, set)
  }

  const days: ReviewDay[] = []
  const last = dayNumber(to)
  for (let i = 0; i < 7; i++) {
    const date = addDays(from, i)
    const set = doneOn.get(date)
    days.push({
      date,
      label: WEEKDAYS[i]!,
      done: set ? active.filter((h) => set.has(h.id)).map((h) => h.name) : [],
      ahead: dayNumber(date) > last,
    })
  }

  const streaks = active
    .map((habit, order) => ({ habit, order, streak: habitStreak(habit, logsFor(habit.id, logs), to) }))
    .filter((s) => s.streak.current > 0 || s.streak.longest > 0)
    .sort((a, b) => b.streak.current - a.streak.current || b.streak.longest - a.streak.longest || a.order - b.order)
    .slice(0, MAX_REVIEW_STREAKS)
    .map(({ habit, streak }) => ({ id: habit.id, name: habit.name, text: streakText(streak, streakUnit(habit)) }))

  return {
    which,
    from,
    to: end,
    range: weekRangeText(from, end),
    cells,
    days,
    practiceTotal: days.reduce((sum, d) => sum + d.done.length, 0),
    streaks,
    prompt: weekPrompt(from),
  }
}

/** A few reflective prompts for the end of a week. */
export const WEEK_PROMPTS: readonly string[] = [
  'What went well this week, and why?',
  'What did I learn about myself this week?',
  'Which moment of this week do I want to remember?',
  'What drained me this week, and what gave me energy?',
  'What am I proud of from this week, however small?',
  'What would I like to do differently next week?',
  'Who made this week better, and have I told them?',
  'What is one thing I want to carry into next week?',
]

/** The prompt for the week starting on `monday`: the same all week on every device, the next one the week after. */
export function weekPrompt(monday: DateOnly): string {
  const week = Math.floor(dayNumber(weekStart(monday)) / 7)
  const n = WEEK_PROMPTS.length
  return WEEK_PROMPTS[((week % n) + n) % n]!
}

// --- dismissing the Sunday card, per user and week --------------------------------------

type Store = Pick<Storage, 'getItem' | 'setItem'>

export const reviewDismissKey = (userId: string) => `kuteos.review.dismissed.${userId}`

/** Whether the Sunday card was put away for the week starting `monday`. */
export function isReviewDismissed(store: Store, userId: string, monday: DateOnly): boolean {
  try {
    return store.getItem(reviewDismissKey(userId)) === monday
  } catch {
    return false
  }
}

/** Puts the Sunday card away until next week. */
export function dismissReview(store: Store, userId: string, monday: DateOnly): void {
  try {
    store.setItem(reviewDismissKey(userId), monday)
  } catch {
    // Private mode: the card just comes back on the next visit.
  }
}
