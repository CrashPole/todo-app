/**
 * Routines: the morning and evening practices made from the owner's habits, which one is
 * current, how far it has got ("2 of 4 morning practices done") and what is still open
 * (the reminder strip on Today). Pure, so Today, Practice and later notifications agree.
 *
 * Rules:
 * - A habit belongs to the routine set on it: morning, evening or any time.
 * - The morning runs from midnight until noon, or later if the morning time is late
 *   (four hours after it). The evening starts at the evening time, or at 18:00 if that
 *   is earlier. In between is the day.
 * - A daily habit is done once it has a real (not rest) log today. A weekly habit is done
 *   today once it is logged today or its week's target is met.
 * - Reminders: the current routine's open practices first, then daily any-time ones. In
 *   the day, any-time ones come first, then whatever the morning left open. Weekly
 *   any-time habits (a run) never nag; they have their own streak.
 * - In the evening, gratitude and journal lead, in that order.
 */

import { dayNumber, isRest, isTimeZone, logsFor, weekSoFar } from './habits.ts'
import type { DateOnly, HabitLogRow, HabitRoutine, HabitRow } from './db.ts'

export type RoutineName = 'morning' | 'evening'
export type RoutinePart = RoutineName | 'day'

/** What the routine functions need from a habit. */
export type RoutineHabit = Pick<
  HabitRow,
  'id' | 'key' | 'name' | 'cadence' | 'weekly_target' | 'weekly_measure' | 'routine' | 'sort' | 'archived_at' | 'source'
>
/** What the routine functions need from a log. */
export type RoutineLog = Pick<HabitLogRow, 'habit_id' | 'local_date' | 'value' | 'source'>

const NOON = 12 * 60
const EVENING_LATEST = 18 * 60
const MORNING_LENGTH = 4 * 60

/** Minutes after midnight for "07:00" or "07:00:00", or null for anything else. */
export function minutesOf(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec((time ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return h * 60 + min
}

/** "HH:MM" for minutes after midnight. */
export function timeText(minutes: number): string {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

const formatters = new Map<string, Intl.DateTimeFormat>()

/** Minutes after midnight of `instant` in `timeZone` (an unknown zone is UTC). */
export function localMinutes(instant: Date | number, timeZone: string): number {
  const zone = isTimeZone(timeZone) ? timeZone : 'UTC'
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    formatters.set(zone, f)
  }
  const parts = Object.fromEntries(f.formatToParts(instant instanceof Date ? instant : new Date(instant)).map((p) => [p.type, p.value]))
  return (Number(parts.hour) % 24) * 60 + Number(parts.minute)
}

export interface RoutineTimes {
  /** When the morning routine stops being current. */
  morningEnd: number
  /** When the evening routine starts being current. */
  eveningStart: number
}

/** When the morning ends and the evening starts, from the owner's morning and evening times. */
export function routineTimes(morningTime: string | null | undefined, eveningTime: string | null | undefined): RoutineTimes {
  const morning = minutesOf(morningTime) ?? 7 * 60
  const evening = minutesOf(eveningTime) ?? 21 * 60
  const eveningStart = Math.min(evening, EVENING_LATEST)
  const morningEnd = Math.min(Math.max(NOON, morning + MORNING_LENGTH), eveningStart)
  return { morningEnd, eveningStart }
}

/** Which routine is current at `minutes` after local midnight. */
export function routinePart(minutes: number, times: RoutineTimes): RoutinePart {
  if (minutes >= times.eveningStart) return 'evening'
  if (minutes < times.morningEnd) return 'morning'
  return 'day'
}

/** Gratitude, then journal, lead the evening; the rest keep their own order. */
const EVENING_FIRST: Record<string, number> = { gratitude: 0, journal: 1 }

function byOrder(routine: HabitRoutine) {
  return (a: RoutineHabit, b: RoutineHabit) => {
    if (routine === 'evening') {
      const x = EVENING_FIRST[a.key ?? ''] ?? 2
      const y = EVENING_FIRST[b.key ?? ''] ?? 2
      if (x !== y) return x - y
    }
    return a.sort - b.sort
  }
}

/** The habits in a routine, in the order the routine runs. Archived ones are left out. */
export function routineHabits<H extends RoutineHabit>(habits: readonly H[], routine: HabitRoutine): H[] {
  return habits.filter((h) => !h.archived_at && h.routine === routine).sort(byOrder(routine))
}

/** Whether a habit counts as done today (see the rules above). */
export function doneToday(habit: RoutineHabit, logs: readonly RoutineLog[], today: DateOnly): boolean {
  dayNumber(today)
  const own = logsFor(habit.id, logs)
  if (own.some((l) => l.local_date === today && !isRest(l))) return true
  if (habit.cadence !== 'weekly') return false
  const week = weekSoFar(habit, own, today)
  return week.progress > 0 && week.progress >= week.target
}

export interface RoutineStep<H extends RoutineHabit = RoutineHabit> {
  habit: H
  done: boolean
}

export interface RoutineProgress<H extends RoutineHabit = RoutineHabit> {
  routine: RoutineName
  steps: RoutineStep<H>[]
  done: number
  total: number
}

/** How far a routine has got today. */
export function routineProgress<H extends RoutineHabit>(
  habits: readonly H[],
  logs: readonly RoutineLog[],
  routine: RoutineName,
  today: DateOnly,
): RoutineProgress<H> {
  const steps = routineHabits(habits, routine).map((habit) => ({ habit, done: doneToday(habit, logs, today) }))
  return { routine, steps, done: steps.filter((s) => s.done).length, total: steps.length }
}

/** Daily any-time habits: the ones that may remind at any part of the day. */
const anyTime = <H extends RoutineHabit>(habits: readonly H[]) => routineHabits(habits, 'any').filter((h) => h.cadence !== 'weekly')

/** The practices still open, in the order the reminder strip shows them. */
export function reminders<H extends RoutineHabit>(
  habits: readonly H[],
  logs: readonly RoutineLog[],
  part: RoutinePart,
  today: DateOnly,
): H[] {
  const open = (list: readonly H[]) => list.filter((h) => !doneToday(h, logs, today))
  const morning = open(routineHabits(habits, 'morning'))
  const evening = open(routineHabits(habits, 'evening'))
  const any = open(anyTime(habits))
  if (part === 'morning') return [...morning, ...any]
  if (part === 'evening') return [...evening, ...any]
  return [...any, ...morning]
}

/** The routine the greeting reports on: the current one, or for the day the daily habits. */
export function dayProgress<H extends RoutineHabit>(
  habits: readonly H[],
  logs: readonly RoutineLog[],
  part: RoutinePart,
  today: DateOnly,
): { part: RoutinePart; done: number; total: number } {
  if (part !== 'day') {
    const p = routineProgress(habits, logs, part, today)
    return { part, done: p.done, total: p.total }
  }
  const daily = habits.filter((h) => !h.archived_at && h.cadence !== 'weekly')
  return { part, done: daily.filter((h) => doneToday(h, logs, today)).length, total: daily.length }
}

/** "2 of 4 morning practices done", or null when there is nothing to report. */
export function progressText(progress: { part: RoutinePart; done: number; total: number }): string | null {
  const { part, done, total } = progress
  if (total === 0) return null
  if (part === 'day') return done === total ? `All ${total} practices done today` : `${done} of ${total} practices done today`
  if (done === total) return total === 1 ? `${part === 'morning' ? 'Morning' : 'Evening'} practice done` : `All ${total} ${part} practices done`
  return `${done} of ${total} ${part} ${total === 1 ? 'practice' : 'practices'} done`
}

/** Where a time of day falls, from an instant: the routine part in the owner's zone. */
export function routinePartAt(
  instant: Date | number,
  timeZone: string,
  morningTime: string | null | undefined,
  eveningTime: string | null | undefined,
): RoutinePart {
  return routinePart(localMinutes(instant, timeZone), routineTimes(morningTime, eveningTime))
}
