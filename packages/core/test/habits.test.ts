import { describe, expect, it } from 'vitest'
import {
  addDays,
  BUILT_IN_HABITS,
  cleanHabitName,
  dailySeries,
  dailyStreak,
  dayNumber,
  daysBetween,
  daysDoneInMonth,
  habitStreak,
  isoWeek,
  isoWeekday,
  isTimeZone,
  localDate,
  logsFor,
  missingBuiltIns,
  monthKey,
  todayIn,
  totalBetween,
  totalsByDay,
  totalsByMonth,
  totalsByWeek,
  weekSoFar,
  weekStart,
  weeklyStreak,
  type HabitLogLike,
} from '../src/index.ts'

const log = (local_date: string, value = 1, source = 'manual'): HabitLogLike => ({ local_date, value, source })
const rest = (local_date: string) => log(local_date, 0, 'rest')
/** One log on each of `n` days ending on `last`. */
const run = (last: string, n: number, value = 1) => Array.from({ length: n }, (_, i) => log(addDays(last, -i), value))

describe('dates', () => {
  it('does day arithmetic on calendar dates', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(daysBetween('2026-01-01', '2026-12-31')).toBe(364)
    expect(daysBetween('2026-12-12', '2026-12-10')).toBe(-2)
    expect(dayNumber('1970-01-01')).toBe(0)
  })

  it('never gains or loses a day over a daylight saving change', () => {
    // Europe springs forward on 2026-03-29 and falls back on 2026-10-25.
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30')
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31)
  })

  it('refuses things that are not dates', () => {
    for (const bad of ['2026-02-30', '2026-13-01', '12/12/2026', '', '2026-1-1']) {
      expect(() => dayNumber(bad), bad).toThrow(RangeError)
    }
  })

  it('knows ISO weekdays, weeks and months', () => {
    expect(isoWeekday('2026-12-14')).toBe(1) // Monday
    expect(isoWeekday('2026-12-13')).toBe(7) // Sunday
    expect(weekStart('2026-12-13')).toBe('2026-12-07')
    expect(weekStart('2026-12-14')).toBe('2026-12-14')
    expect(isoWeek('2026-12-12')).toBe('2026-W50')
    // Year edges: 2026-12-31 is a Thursday, so week 53 of 2026; 2027-01-01 belongs to it too.
    expect(isoWeek('2026-12-31')).toBe('2026-W53')
    expect(isoWeek('2027-01-03')).toBe('2026-W53')
    expect(isoWeek('2027-01-04')).toBe('2027-W01')
    // 2024-12-30 (a Monday) is already week 1 of 2025.
    expect(isoWeek('2024-12-30')).toBe('2025-W01')
    expect(isoWeek('2021-01-03')).toBe('2020-W53')
    expect(monthKey('2026-12-12')).toBe('2026-12')
  })
})

describe('local dates and time zones', () => {
  it('gives the date in the owner\'s zone, not the server\'s', () => {
    const instant = '2026-12-12T23:30:00Z'
    expect(localDate(instant, 'UTC')).toBe('2026-12-12')
    expect(localDate(instant, 'Europe/Amsterdam')).toBe('2026-12-13')
    expect(localDate(instant, 'America/Los_Angeles')).toBe('2026-12-12')
    expect(localDate('2026-12-12T09:00:00Z', 'Pacific/Kiritimati')).toBe('2026-12-12')
    expect(localDate('2026-12-12T10:00:00Z', 'Pacific/Kiritimati')).toBe('2026-12-13')
    expect(localDate('2026-12-12T10:00:00Z', 'Pacific/Pago_Pago')).toBe('2026-12-11')
  })

  it('handles midnight around daylight saving changes', () => {
    // Amsterdam springs forward at 01:00 UTC on 2026-03-29 (UTC+1 -> UTC+2).
    expect(localDate('2026-03-28T22:59:59Z', 'Europe/Amsterdam')).toBe('2026-03-28')
    expect(localDate('2026-03-28T23:00:00Z', 'Europe/Amsterdam')).toBe('2026-03-29')
    expect(localDate('2026-03-29T21:59:59Z', 'Europe/Amsterdam')).toBe('2026-03-29')
    expect(localDate('2026-03-29T22:00:00Z', 'Europe/Amsterdam')).toBe('2026-03-30')
    // And falls back on 2026-10-25 (UTC+2 -> UTC+1): that day lasts 25 hours.
    expect(localDate('2026-10-24T22:00:00Z', 'Europe/Amsterdam')).toBe('2026-10-25')
    expect(localDate('2026-10-25T22:59:59Z', 'Europe/Amsterdam')).toBe('2026-10-25')
    expect(localDate('2026-10-25T23:00:00Z', 'Europe/Amsterdam')).toBe('2026-10-26')
    // New York: 2026-03-08 has 23 hours.
    expect(localDate('2026-03-09T03:59:59Z', 'America/New_York')).toBe('2026-03-08')
    expect(localDate('2026-03-09T04:00:00Z', 'America/New_York')).toBe('2026-03-09')
    // Lord Howe moves by half an hour.
    expect(localDate('2026-10-03T13:29:59Z', 'Australia/Lord_Howe')).toBe('2026-10-03')
    expect(localDate('2026-10-03T13:30:00Z', 'Australia/Lord_Howe')).toBe('2026-10-04')
  })

  it('gives today from a zone string and a clock', () => {
    const now = new Date('2026-12-12T23:30:00Z')
    expect(todayIn('Asia/Tokyo', now)).toBe('2026-12-13')
    expect(todayIn('America/Chicago', now.getTime())).toBe('2026-12-12')
    expect(todayIn('UTC')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('falls back to UTC for an unknown zone, and refuses a bad time', () => {
    expect(isTimeZone('Europe/Amsterdam')).toBe(true)
    expect(isTimeZone('Mars/Olympus')).toBe(false)
    expect(isTimeZone('')).toBe(false)
    expect(localDate('2026-12-12T23:30:00Z', 'Mars/Olympus')).toBe('2026-12-12')
    expect(localDate('2026-12-12T23:30:00Z', '')).toBe('2026-12-12')
    expect(() => localDate('not a time', 'UTC')).toThrow(RangeError)
  })
})

describe('daily streaks', () => {
  const today = '2026-12-12'

  it('is zero with no logs', () => {
    expect(dailyStreak([], today)).toEqual({ current: 0, longest: 0, doneNow: false })
  })

  it('counts back from today when today is done', () => {
    expect(dailyStreak(run(today, 5), today)).toEqual({ current: 5, longest: 5, doneNow: true })
  })

  it("doesn't break the streak while today isn't over", () => {
    expect(dailyStreak(run('2026-12-11', 4), today)).toEqual({ current: 4, longest: 4, doneNow: false })
  })

  it('breaks once a whole day is missed', () => {
    const logs = run('2026-12-10', 4)
    expect(dailyStreak(logs, today)).toEqual({ current: 0, longest: 4, doneNow: false })
  })

  it('remembers the longest streak across gaps', () => {
    const logs = [...run('2026-11-20', 9), ...run('2026-12-01', 2), ...run(today, 3)]
    expect(dailyStreak(logs, today)).toMatchObject({ current: 3, longest: 9 })
  })

  it('counts a day once however many logs it has', () => {
    const logs = [log(today, 10), log(today, 5), log('2026-12-11'), log('2026-12-11')]
    expect(dailyStreak(logs, today)).toMatchObject({ current: 2, longest: 2 })
  })

  it('counts a logged day even with value 0', () => {
    expect(dailyStreak([log(today, 0)], today)).toMatchObject({ current: 1, doneNow: true })
  })

  it('ignores logs after today, and any order', () => {
    const logs = [log('2026-12-14'), log('2026-12-13'), ...run(today, 2)].reverse()
    expect(dailyStreak(logs, today)).toEqual({ current: 2, longest: 2, doneNow: true })
  })

  it('keeps a streak over a rest day without counting it', () => {
    const logs = [...run('2026-12-09', 3), rest('2026-12-10'), log('2026-12-11'), log(today)]
    expect(dailyStreak(logs, today)).toEqual({ current: 5, longest: 5, doneNow: true })
  })

  it('keeps a streak alive when yesterday was a rest day and today not yet done', () => {
    const logs = [...run('2026-12-10', 3), rest('2026-12-11')]
    expect(dailyStreak(logs, today)).toMatchObject({ current: 3, doneNow: false })
  })

  it('treats a rest day marked today as keeping the streak', () => {
    const logs = [...run('2026-12-11', 2), rest(today)]
    expect(dailyStreak(logs, today)).toMatchObject({ current: 2, doneNow: false })
  })

  it('is no streak with rest days only', () => {
    expect(dailyStreak([rest(today), rest('2026-12-11')], today)).toEqual({ current: 0, longest: 0, doneNow: false })
  })

  it('ignores rest days when they are turned off', () => {
    const logs = [...run('2026-12-09', 3), rest('2026-12-10'), log('2026-12-11'), log(today)]
    expect(dailyStreak(logs, today, { restDays: false })).toEqual({ current: 2, longest: 3, doneNow: true })
  })

  it('a done day and a rest day on the same date count as done', () => {
    expect(dailyStreak([log(today), rest(today)], today)).toMatchObject({ current: 1, doneNow: true })
  })

  it('runs across month, year and daylight saving changes', () => {
    expect(dailyStreak(run('2027-01-02', 10), '2027-01-02').current).toBe(10)
    expect(dailyStreak(run('2026-03-31', 7), '2026-03-31').current).toBe(7)
    expect(dailyStreak(run('2026-10-27', 7), '2026-10-27').current).toBe(7)
    expect(dailyStreak(run('2028-03-01', 3), '2028-03-01').current).toBe(3) // over 29 February
  })

  it('handles a long history quickly', () => {
    const logs = run(today, 3650)
    expect(dailyStreak(logs, today)).toMatchObject({ current: 3650, longest: 3650 })
  })
})

describe('weekly streaks', () => {
  // 2026-12-12 is a Saturday in week 50 (Monday 2026-12-07).
  const today = '2026-12-12'

  it('counts weeks that reach the target by number of logs', () => {
    const logs = [
      log('2026-12-07'), log('2026-12-09'), // week 50: 2
      log('2026-11-30'), log('2026-12-02'), log('2026-12-06'), // week 49: 3
      log('2026-11-24'), log('2026-11-25'), // week 48: 2
    ]
    expect(weeklyStreak(logs, today, 2)).toEqual({ current: 3, longest: 3, doneNow: true })
    expect(weeklyStreak(logs, today, 3)).toEqual({ current: 1, longest: 1, doneNow: false })
  })

  it("doesn't break the streak while this week isn't over", () => {
    const logs = [log('2026-12-01'), log('2026-11-24'), log('2026-11-17')]
    expect(weeklyStreak(logs, today, 1)).toEqual({ current: 3, longest: 3, doneNow: false })
    // A week short of the target this week is the same as none yet.
    expect(weeklyStreak([...logs.map((l) => ({ ...l })), log('2026-12-08')], today, 2).current).toBe(0)
  })

  it('breaks once a whole week is missed', () => {
    const logs = [log('2026-11-24'), log('2026-11-17')]
    expect(weeklyStreak(logs, today, 1)).toEqual({ current: 0, longest: 2, doneNow: false })
  })

  it('adds up values for a distance target', () => {
    const logs = [log('2026-12-08', 8.5), log('2026-12-10', 12), log('2026-12-01', 19.9)]
    expect(weeklyStreak(logs, today, 20, 'sum')).toEqual({ current: 1, longest: 1, doneNow: true })
    expect(weeklyStreak(logs, today, 19.9, 'sum')).toMatchObject({ current: 2 })
  })

  it('treats no target as once a week, and ignores rest logs', () => {
    const logs = [log('2026-12-08'), rest('2026-12-01'), log('2026-11-24')]
    expect(weeklyStreak(logs, today, null)).toEqual({ current: 1, longest: 1, doneNow: true })
  })

  it('runs over the turn of the year (ISO week 53)', () => {
    // 2026-W52 (Dec 21), 2026-W53 (Dec 28 - Jan 3), 2027-W01 (Jan 4).
    const logs = [log('2026-12-22'), log('2027-01-02'), log('2027-01-05')]
    expect(weeklyStreak(logs, '2027-01-06', 1)).toMatchObject({ current: 3, longest: 3 })
  })

  it('ignores weeks after this one, and keeps the longest', () => {
    const logs = [log('2026-12-21'), ...['2026-10-06', '2026-10-13', '2026-10-20', '2026-10-27'].map((d) => log(d))]
    expect(weeklyStreak(logs, today, 1)).toEqual({ current: 0, longest: 4, doneNow: false })
  })
})

describe('habitStreak and weekSoFar', () => {
  const run3 = { cadence: 'weekly', weekly_target: 3, weekly_measure: 'count' } as const
  const daily = { cadence: 'daily', weekly_target: null, weekly_measure: 'count' } as const

  it('picks the streak by cadence', () => {
    const logs = run('2026-12-12', 3)
    expect(habitStreak(daily, logs, '2026-12-12').current).toBe(3)
    expect(habitStreak(run3, logs, '2026-12-12').current).toBe(1)
  })

  it('reports this week so far', () => {
    expect(weekSoFar(run3, run('2026-12-12', 3), '2026-12-12')).toEqual({ progress: 3, target: 3 })
    expect(weekSoFar({ ...run3, weekly_target: null }, [], '2026-12-12')).toEqual({ progress: 0, target: 1 })
    expect(weekSoFar({ ...run3, weekly_measure: 'sum', weekly_target: 20 }, [log('2026-12-09', 7.5)], '2026-12-12'))
      .toEqual({ progress: 7.5, target: 20 })
  })
})

describe('totals and series', () => {
  const logs = [
    log('2026-11-30', 10), // Monday, week 49
    log('2026-12-01', 20),
    log('2026-12-01', 5),
    rest('2026-12-02'),
    log('2026-12-07', 15), // week 50
    log('2026-12-12', 30),
  ]

  it('totals per day, week and month, leaving rest days out', () => {
    expect(totalsByDay(logs)).toEqual({
      '2026-11-30': { count: 1, value: 10 },
      '2026-12-01': { count: 2, value: 25 },
      '2026-12-07': { count: 1, value: 15 },
      '2026-12-12': { count: 1, value: 30 },
    })
    expect(totalsByWeek(logs)).toEqual({
      '2026-W49': { count: 3, value: 35 },
      '2026-W50': { count: 2, value: 45 },
    })
    expect(totalsByMonth(logs)).toEqual({
      '2026-11': { count: 1, value: 10 },
      '2026-12': { count: 4, value: 70 },
    })
  })

  it('totals a range, both ends included', () => {
    expect(totalBetween(logs, '2026-12-01', '2026-12-07')).toEqual({ count: 3, value: 40 })
    expect(totalBetween(logs, '2026-12-13', '2026-12-31')).toEqual({ count: 0, value: 0 })
  })

  it('reads numeric values sent as strings', () => {
    const fromDb = [{ local_date: '2026-12-01', value: '2.5' as unknown as number, source: 'strava' }]
    expect(totalsByDay(fromDb)['2026-12-01']).toEqual({ count: 1, value: 2.5 })
  })

  it('counts days done this month', () => {
    expect(daysDoneInMonth(logs, '2026-12')).toBe(3)
    expect(daysDoneInMonth(logs, '2026-11')).toBe(1)
    expect(daysDoneInMonth(logs, '2026-10')).toBe(0)
  })

  it('gives one entry per day in a range, gaps and rest days too', () => {
    const series = dailySeries(logs, '2026-11-30', '2026-12-03')
    expect(series).toEqual([
      { date: '2026-11-30', count: 1, value: 10, done: true, rest: false },
      { date: '2026-12-01', count: 2, value: 25, done: true, rest: false },
      { date: '2026-12-02', count: 0, value: 0, done: false, rest: true },
      { date: '2026-12-03', count: 0, value: 0, done: false, rest: false },
    ])
    expect(dailySeries(logs, '2026-12-03', '2026-12-01')).toEqual([])
    expect(dailySeries([], '2026-03-28', '2026-03-31').map((d) => d.date)).toEqual([
      '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31',
    ])
    expect(dailySeries([], '2026-01-01', '2026-12-31')).toHaveLength(365)
  })

  it('picks one habit\'s logs', () => {
    const rows = [{ habit_id: 'a' }, { habit_id: 'b' }, { habit_id: 'a' }]
    expect(logsFor('a', rows)).toHaveLength(2)
  })
})

describe('built-in habits', () => {
  it('has the five from LIFE.md', () => {
    expect(BUILT_IN_HABITS.map((h) => h.key)).toEqual(['meditate', 'gratitude', 'journal', 'run', 'read'])
    const run = BUILT_IN_HABITS.find((h) => h.key === 'run')
    expect(run).toMatchObject({ cadence: 'weekly', weekly_target: 1, unit: 'km' })
    expect(BUILT_IN_HABITS.find((h) => h.key === 'meditate')).toMatchObject({ unit: 'minutes', routine: 'morning' })
    expect(BUILT_IN_HABITS.every((h) => h.source === 'auto')).toBe(true)
  })

  it('finds the ones a user is missing, archived ones counting as had', () => {
    expect(missingBuiltIns([])).toHaveLength(5)
    expect(missingBuiltIns([{ key: 'run' }, { key: null }, { key: 'meditate' }]).map((h) => h.key))
      .toEqual(['gratitude', 'journal', 'read'])
  })
})

describe('cleanHabitName', () => {
  it('tidies names and refuses empty ones', () => {
    expect(cleanHabitName('  No   phone\tafter 22:00 ')).toBe('No phone after 22:00')
    expect(cleanHabitName('   ')).toBeNull()
    expect(cleanHabitName('x'.repeat(80))).toHaveLength(60)
  })
})
