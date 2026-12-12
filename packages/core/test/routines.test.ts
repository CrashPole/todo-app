import { describe, expect, it } from 'vitest'
import {
  dayProgress,
  doneToday,
  localMinutes,
  minutesOf,
  progressText,
  reminders,
  routineHabits,
  routinePart,
  routinePartAt,
  routineProgress,
  routineTimes,
  timeText,
  type RoutineHabit,
  type RoutineLog,
} from '../src/index.ts'

const TODAY = '2026-12-09' // a Wednesday
let n = 0

function habit(over: Partial<RoutineHabit> = {}): RoutineHabit {
  n++
  return {
    id: `h${n}`,
    key: null,
    name: `Habit ${n}`,
    cadence: 'daily',
    weekly_target: null,
    weekly_measure: 'count',
    routine: 'any',
    sort: n,
    archived_at: null,
    source: 'manual',
    ...over,
  }
}

const log = (h: RoutineHabit, local_date = TODAY, source = 'manual', value = 1): RoutineLog => ({
  habit_id: h.id,
  local_date,
  source,
  value,
})

describe('times', () => {
  it('reads Postgres and input times', () => {
    expect(minutesOf('07:00')).toBe(420)
    expect(minutesOf('07:30:00')).toBe(450)
    expect(minutesOf('7:05')).toBe(425)
    expect(minutesOf('24:00')).toBeNull()
    expect(minutesOf('12:60')).toBeNull()
    expect(minutesOf('')).toBeNull()
    expect(minutesOf(null)).toBeNull()
    expect(minutesOf('noon')).toBeNull()
  })

  it('writes HH:MM', () => {
    expect(timeText(0)).toBe('00:00')
    expect(timeText(1260)).toBe('21:00')
    expect(timeText(1440 + 61)).toBe('01:01')
    expect(timeText(-60)).toBe('23:00')
  })

  it('finds the local minutes in a time zone', () => {
    const t = Date.UTC(2026, 11, 9, 6, 30) // 06:30 UTC
    expect(localMinutes(t, 'UTC')).toBe(390)
    expect(localMinutes(new Date(t), 'Europe/Amsterdam')).toBe(450)
    expect(localMinutes(t, 'America/New_York')).toBe(90)
    expect(localMinutes(t, 'Not/AZone')).toBe(390)
    expect(localMinutes(Date.UTC(2026, 11, 9, 0, 5), 'UTC')).toBe(5)
  })
})

describe('routineTimes and routinePart', () => {
  it('uses noon and 18:00 with the default times', () => {
    expect(routineTimes('07:00:00', '21:00:00')).toEqual({ morningEnd: 720, eveningStart: 1080 })
  })

  it('starts the evening at an earlier evening time', () => {
    expect(routineTimes('07:00', '17:30').eveningStart).toBe(1050)
  })

  it('keeps a late morning going four hours', () => {
    expect(routineTimes('10:00', '21:00').morningEnd).toBe(840)
  })

  it('never lets the morning run into the evening', () => {
    expect(routineTimes('15:00', '16:00')).toEqual({ morningEnd: 960, eveningStart: 960 })
  })

  it('falls back to 07:00 and 21:00 for bad times', () => {
    expect(routineTimes(null, 'nonsense')).toEqual({ morningEnd: 720, eveningStart: 1080 })
  })

  it('splits the day into morning, day and evening', () => {
    const times = routineTimes('07:00', '21:00')
    expect(routinePart(0, times)).toBe('morning')
    expect(routinePart(719, times)).toBe('morning')
    expect(routinePart(720, times)).toBe('day')
    expect(routinePart(1079, times)).toBe('day')
    expect(routinePart(1080, times)).toBe('evening')
    expect(routinePart(1439, times)).toBe('evening')
  })

  it('works from an instant in the owner zone', () => {
    const t = Date.UTC(2026, 11, 9, 17, 30) // 18:30 in Amsterdam, 17:30 in London
    expect(routinePartAt(t, 'Europe/Amsterdam', '07:00', '21:00')).toBe('evening')
    expect(routinePartAt(t, 'Europe/London', '07:00', '21:00')).toBe('day')
  })
})

describe('routineHabits', () => {
  it('keeps the routine and drops archived habits', () => {
    const a = habit({ routine: 'morning' })
    const b = habit({ routine: 'morning', archived_at: '2026-01-01T00:00:00Z' })
    const c = habit({ routine: 'evening' })
    expect(routineHabits([a, b, c], 'morning')).toEqual([a])
  })

  it('orders by sort', () => {
    const a = habit({ routine: 'morning', sort: 5 })
    const b = habit({ routine: 'morning', sort: 1 })
    expect(routineHabits([a, b], 'morning')).toEqual([b, a])
  })

  it('puts gratitude then journal first in the evening', () => {
    const stretch = habit({ routine: 'evening', sort: 0 })
    const journal = habit({ key: 'journal', routine: 'evening', sort: 1 })
    const gratitude = habit({ key: 'gratitude', routine: 'evening', sort: 2 })
    expect(routineHabits([stretch, journal, gratitude], 'evening')).toEqual([gratitude, journal, stretch])
  })
})

describe('doneToday', () => {
  it('counts a daily habit logged today', () => {
    const h = habit()
    expect(doneToday(h, [log(h)], TODAY)).toBe(true)
    expect(doneToday(h, [log(h, '2026-12-08')], TODAY)).toBe(false)
  })

  it('does not count a rest day as done', () => {
    const h = habit()
    expect(doneToday(h, [log(h, TODAY, 'rest', 0)], TODAY)).toBe(false)
  })

  it('ignores logs of other habits', () => {
    const h = habit()
    const other = habit()
    expect(doneToday(h, [log(other)], TODAY)).toBe(false)
  })

  it('counts a weekly habit logged today or with its week met', () => {
    const run = habit({ cadence: 'weekly', weekly_target: 2 })
    expect(doneToday(run, [log(run)], TODAY)).toBe(true)
    expect(doneToday(run, [log(run, '2026-12-07')], TODAY)).toBe(false)
    expect(doneToday(run, [log(run, '2026-12-07'), log(run, '2026-12-08')], TODAY)).toBe(true)
    // Last week's runs don't count.
    expect(doneToday(run, [log(run, '2026-12-01'), log(run, '2026-12-02')], TODAY)).toBe(false)
  })

  it('rejects a bad date', () => {
    expect(() => doneToday(habit(), [], '2026-13-01')).toThrow(RangeError)
  })
})

describe('routineProgress', () => {
  it('counts the routine done so far', () => {
    const a = habit({ routine: 'morning' })
    const b = habit({ routine: 'morning' })
    const c = habit({ routine: 'morning' })
    const d = habit({ routine: 'morning' })
    const e = habit({ routine: 'evening' })
    const p = routineProgress([a, b, c, d, e], [log(a), log(c), log(e)], 'morning', TODAY)
    expect(p.done).toBe(2)
    expect(p.total).toBe(4)
    expect(p.steps.map((s) => s.done)).toEqual([true, false, true, false])
  })

  it('is empty without habits', () => {
    expect(routineProgress([], [], 'evening', TODAY)).toEqual({ routine: 'evening', steps: [], done: 0, total: 0 })
  })
})

describe('reminders', () => {
  const meditate = habit({ key: 'meditate', routine: 'morning', source: 'auto' })
  const stretch = habit({ routine: 'morning' })
  const journal = habit({ key: 'journal', routine: 'evening', source: 'auto' })
  const gratitude = habit({ key: 'gratitude', routine: 'evening', source: 'auto' })
  const read = habit({ key: 'read', routine: 'any', source: 'auto' })
  const run = habit({ key: 'run', routine: 'any', cadence: 'weekly', weekly_target: 1, source: 'auto' })
  const all = [meditate, stretch, journal, gratitude, read, run]

  it('shows the morning routine, then any-time habits', () => {
    expect(reminders(all, [], 'morning', TODAY)).toEqual([meditate, stretch, read])
  })

  it('shows gratitude and journal first in the evening', () => {
    expect(reminders(all, [], 'evening', TODAY)).toEqual([gratitude, journal, read])
  })

  it('shows any-time habits first in the day, then what the morning left', () => {
    expect(reminders(all, [log(meditate)], 'day', TODAY)).toEqual([read, stretch])
  })

  it('leaves out what is done', () => {
    expect(reminders(all, [log(gratitude), log(read)], 'evening', TODAY)).toEqual([journal])
  })

  it('never nags about a weekly any-time habit', () => {
    expect(reminders([run], [], 'morning', TODAY)).toEqual([])
  })

  it('reminds about a weekly habit put in a routine until the week is met', () => {
    const swim = habit({ routine: 'morning', cadence: 'weekly', weekly_target: 2 })
    expect(reminders([swim], [log(swim, '2026-12-07')], 'morning', TODAY)).toEqual([swim])
    expect(reminders([swim], [log(swim, '2026-12-07'), log(swim, '2026-12-08')], 'morning', TODAY)).toEqual([])
  })

  it('leaves out archived habits', () => {
    const old = habit({ routine: 'morning', archived_at: '2026-01-01T00:00:00Z' })
    expect(reminders([old], [], 'morning', TODAY)).toEqual([])
  })
})

describe('dayProgress and progressText', () => {
  it('reports the current routine', () => {
    const a = habit({ routine: 'morning' })
    const b = habit({ routine: 'morning' })
    const p = dayProgress([a, b, habit({ routine: 'evening' })], [log(a)], 'morning', TODAY)
    expect(p).toEqual({ part: 'morning', done: 1, total: 2 })
    expect(progressText(p)).toBe('1 of 2 morning practices done')
  })

  it('reports every daily habit in the day', () => {
    const a = habit({ routine: 'morning' })
    const b = habit({ routine: 'any' })
    const run = habit({ routine: 'any', cadence: 'weekly' })
    const p = dayProgress([a, b, run], [log(b)], 'day', TODAY)
    expect(p).toEqual({ part: 'day', done: 1, total: 2 })
    expect(progressText(p)).toBe('1 of 2 practices done today')
  })

  it('words a finished routine kindly', () => {
    expect(progressText({ part: 'morning', done: 4, total: 4 })).toBe('All 4 morning practices done')
    expect(progressText({ part: 'evening', done: 1, total: 1 })).toBe('Evening practice done')
    expect(progressText({ part: 'day', done: 3, total: 3 })).toBe('All 3 practices done today')
    expect(progressText({ part: 'evening', done: 0, total: 1 })).toBe('0 of 1 evening practice done')
  })

  it('says nothing when the routine is empty', () => {
    expect(progressText({ part: 'morning', done: 0, total: 0 })).toBeNull()
  })

  it('matches the example in LIFE.md', () => {
    expect(progressText({ part: 'morning', done: 2, total: 4 })).toBe('2 of 4 morning practices done')
  })
})
