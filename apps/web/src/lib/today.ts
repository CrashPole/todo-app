// Pure helpers for Today, Practice and Numbers: the greeting, today's habits, streak chips
// and the first numbers table. The streak maths itself lives in @kuteos/core.
import {
  daysDoneInMonth,
  habitStreak,
  isTimeZone,
  logsFor,
  monthKey,
  totalBetween,
  weekSoFar,
  type BuiltInHabitKey,
  type DateOnly,
  type HabitLogRow,
  type HabitRow,
  type ItemRow,
  type Streak,
} from '@kuteos/core'
import { nextUpItems, nowItems } from './logic.ts'

/** The next things to do on Today: the top of Now, topped up from Next up. */
export function nextThings(items: readonly ItemRow[], today: DateOnly, count = 3): ItemRow[] {
  const now = nowItems(items, today, count).items
  return [...now, ...nextUpItems(items, now, count)].slice(0, count)
}

export type PartOfDay = 'morning' | 'afternoon' | 'evening'

/** Morning before 12, afternoon before 18, evening after. */
export function partOfDay(hour: number): PartOfDay {
  if (hour < 12) return 'morning'
  if (hour < 18) return 'afternoon'
  return 'evening'
}

/** The greeting at `now` in `timeZone` (an unknown zone falls back to UTC). */
export function greeting(now: Date, timeZone: string): { part: PartOfDay; hello: string; date: string } {
  const zone = isTimeZone(timeZone) ? timeZone : 'UTC'
  const hourText = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(now)
  const part = partOfDay(Number.parseInt(hourText, 10) % 24)
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(
    now,
  )
  return { part, hello: `Good ${part}`, date }
}

/** Habits still in use, in their order. */
export function activeHabits(habits: readonly HabitRow[]): HabitRow[] {
  return habits.filter((h) => !h.archived_at).sort((a, b) => a.sort - b.sort)
}

export interface HabitStatus {
  habit: HabitRow
  /** Done today (daily), or this week's target met (weekly). */
  done: boolean
  /** Logged today, whatever the cadence: what a tick undoes. */
  loggedToday: boolean
  streak: Streak
  /** Weekly habits: how far this week has got. */
  week: { progress: number; target: number } | null
}

export function habitStatus(habit: HabitRow, logs: readonly HabitLogRow[], today: DateOnly): HabitStatus {
  const own = logsFor(habit.id, logs)
  const streak = habitStreak(habit, own, today)
  const loggedToday = own.some((l) => l.local_date === today && l.source !== 'rest')
  return {
    habit,
    done: habit.cadence === 'weekly' ? streak.doneNow : loggedToday,
    loggedToday,
    streak,
    week: habit.cadence === 'weekly' ? weekSoFar(habit, own, today) : null,
  }
}

/** The streak unit of a habit: days for daily habits, weeks for weekly ones. */
export const streakUnit = (habit: Pick<HabitRow, 'cadence'>) => (habit.cadence === 'weekly' ? 'week' : 'day')

export const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`

/**
 * "5 days", and the longest beside it when the streak is shorter than the best one
 * ("2 days · longest 9"): a broken streak is shown kindly.
 */
export function streakText(streak: Pick<Streak, 'current' | 'longest'>, unit: 'day' | 'week'): string {
  const now = plural(streak.current, unit)
  return streak.longest > streak.current ? `${now} · longest ${streak.longest}` : now
}

/** The streak chips on Today, in this order. */
export const CHIP_KEYS: readonly BuiltInHabitKey[] = ['meditate', 'gratitude', 'journal', 'run']

export interface StreakChip {
  key: BuiltInHabitKey
  name: string
  unit: 'day' | 'week'
  streak: Streak
}

export function streakChips(habits: readonly HabitRow[], logs: readonly HabitLogRow[], today: DateOnly): StreakChip[] {
  const out: StreakChip[] = []
  for (const key of CHIP_KEYS) {
    const habit = habits.find((h) => h.key === key && !h.archived_at)
    if (!habit) continue
    out.push({ key, name: habit.name, unit: streakUnit(habit), streak: habitStreak(habit, logsFor(habit.id, logs), today) })
  }
  return out
}

export interface NumbersRow {
  id: string
  name: string
  unit: 'day' | 'week'
  current: number
  longest: number
  /** Daily habits: days done this month. Weekly: this month's total (logs, or their sum). */
  month: string
}

/** The first Numbers table: each habit's current and longest streak, and this month. */
export function numbersRows(habits: readonly HabitRow[], logs: readonly HabitLogRow[], today: DateOnly): NumbersRow[] {
  const month = monthKey(today)
  return activeHabits(habits).map((habit) => {
    const own = logsFor(habit.id, logs)
    const streak = habitStreak(habit, own, today)
    let monthText: string
    if (habit.cadence === 'weekly') {
      const total = totalBetween(own, `${month}-01`, today)
      monthText =
        habit.weekly_measure === 'sum'
          ? `${Math.round(total.value * 10) / 10}${habit.unit ? ` ${habit.unit}` : ''}`
          : plural(total.count, 'time')
    } else {
      monthText = plural(daysDoneInMonth(own, month), 'day')
    }
    return { id: habit.id, name: habit.name, unit: streakUnit(habit), current: streak.current, longest: streak.longest, month: monthText }
  })
}
