// The push-reminders Edge Function carries its own small copy of the routine logic (deployed
// functions can't import from packages/). These checks keep the copy and the original in step.
import { describe, expect, it } from 'vitest'
import {
  localClock,
  minutesOf as fnMinutesOf,
  openPractices,
  weekStartOf,
  type ReminderHabit,
} from '../../../supabase/functions/push-reminders/reminders.ts'
import { addDays, localDate, localMinutes, minutesOf, routineProgress, weekStart, type RoutineHabit, type RoutineLog } from '../src/index.ts'

/** A small seeded random generator, so a failure can be repeated. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32
    return seed / 2 ** 32
  }
}

describe('push-reminders copy of the routine logic', () => {
  it('counts open practices the same way as routineProgress', () => {
    const rand = rng(42)
    const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length)]
    for (let round = 0; round < 300; round++) {
      const habits: RoutineHabit[] = Array.from({ length: 1 + Math.floor(rand() * 6) }, (_, i) => {
        const weekly = rand() < 0.3
        return {
          id: `h${i}`,
          key: null,
          name: `Habit ${i}`,
          cadence: weekly ? 'weekly' : 'daily',
          weekly_target: weekly ? pick([null, 0, 1, 3, 20]) : null,
          weekly_measure: pick(['count', 'sum'] as const),
          routine: pick(['morning', 'evening', 'any'] as const),
          sort: i,
          archived_at: rand() < 0.1 ? '2026-12-01T00:00:00Z' : null,
          source: 'manual',
        }
      })
      const today = addDays('2026-12-01', Math.floor(rand() * 40))
      const logs: RoutineLog[] = Array.from({ length: Math.floor(rand() * 12) }, () => ({
        habit_id: pick(habits).id,
        local_date: addDays(today, -Math.floor(rand() * 9)),
        value: pick([1, 5, 12, 0]),
        source: rand() < 0.2 ? 'rest' : 'manual',
      }))
      for (const routine of ['morning', 'evening'] as const) {
        const p = routineProgress(habits, logs, routine, today)
        const copy = openPractices(habits as unknown as ReminderHabit[], logs, routine, today)
        expect(copy, `round ${round} ${routine}`).toEqual({ open: p.total - p.done, total: p.total })
      }
      expect(weekStartOf(today)).toBe(weekStart(today))
    }
  })

  it('reads times and local clocks the same way', () => {
    for (const t of ['07:00', '7:05', '23:59:59', '24:00', '12:60', '', 'x', '06:30:00']) {
      expect(fnMinutesOf(t), t).toBe(minutesOf(t))
    }
    for (const zone of ['UTC', 'Europe/Amsterdam', 'America/New_York', 'Asia/Kathmandu', 'Nowhere/Else']) {
      for (const iso of ['2026-03-29T01:00:00Z', '2026-10-25T00:30:00Z', '2026-12-12T23:45:00Z']) {
        const t = Date.parse(iso)
        expect(localClock(t, zone), `${zone} ${iso}`).toEqual({ date: localDate(t, zone), minutes: localMinutes(t, zone) })
      }
    }
  })
})
