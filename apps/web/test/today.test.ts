import type { HabitLogRow, HabitRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  activeHabits,
  dayNumbers,
  greeting,
  habitStatus,
  nextThings,
  numbersRows,
  partOfDay,
  reminderFor,
  ROUTINE_CHOICES,
  streakChips,
  streakText,
} from '../src/lib/today.ts'

const TODAY = '2026-12-09' // a Wednesday
let n = 0

function habit(over: Partial<HabitRow> = {}): HabitRow {
  n++
  return {
    id: `h${n}`,
    user_id: 'u',
    key: null,
    name: `Habit ${n}`,
    cadence: 'daily',
    weekly_target: null,
    weekly_measure: 'count',
    unit: null,
    routine: 'any',
    source: 'manual',
    sort: n,
    archived_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

function log(h: HabitRow, date: string, over: Partial<HabitLogRow> = {}): HabitLogRow {
  n++
  return {
    id: `l${n}`,
    user_id: 'u',
    habit_id: h.id,
    local_date: date,
    value: 1,
    source: 'manual',
    ref_id: null,
    note: null,
    created_at: `${date}T08:00:00Z`,
    ...over,
  }
}

function item(over: Partial<ItemRow> = {}): ItemRow {
  n++
  return {
    id: `item-${n}`,
    user_id: 'u',
    capture_id: null,
    kind: 'task',
    title: `Item ${n}`,
    body: null,
    category_id: null,
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    done_at: null,
    ...over,
  }
}

describe('partOfDay and greeting', () => {
  it('splits the day at 12 and 18', () => {
    expect(partOfDay(0)).toBe('morning')
    expect(partOfDay(11)).toBe('morning')
    expect(partOfDay(12)).toBe('afternoon')
    expect(partOfDay(17)).toBe('afternoon')
    expect(partOfDay(18)).toBe('evening')
    expect(partOfDay(23)).toBe('evening')
  })

  it('uses the time zone from Settings', () => {
    const at = new Date('2026-12-09T10:30:00Z')
    expect(greeting(at, 'UTC')).toEqual({ part: 'morning', hello: 'Good morning', date: 'Wednesday 9 December' })
    expect(greeting(at, 'Asia/Tokyo').part).toBe('evening') // 19:30
    expect(greeting(at, 'America/New_York').part).toBe('morning') // 05:30
    expect(greeting(new Date('2026-12-09T23:30:00Z'), 'Asia/Tokyo').date).toBe('Thursday 10 December')
  })

  it('falls back to UTC on an unknown zone', () => {
    expect(greeting(new Date('2026-12-09T13:00:00Z'), 'Not/AZone').part).toBe('afternoon')
  })
})

describe('habits', () => {
  it('leaves out archived habits and keeps their order', () => {
    const a = habit({ sort: 2 })
    const b = habit({ sort: 1 })
    const c = habit({ archived_at: '2026-02-01T00:00:00Z' })
    expect(activeHabits([a, b, c]).map((h) => h.id)).toEqual([b.id, a.id])
  })

  it('knows whether a daily habit is done today', () => {
    const h = habit()
    const logs = [log(h, TODAY), log(h, '2026-12-08')]
    const s = habitStatus(h, logs, TODAY)
    expect(s).toMatchObject({ done: true, loggedToday: true, week: null })
    expect(s.streak.current).toBe(2)
    expect(habitStatus(h, [log(h, '2026-12-08')], TODAY)).toMatchObject({ done: false, loggedToday: false })
  })

  it('does not count a rest day as ticked', () => {
    const h = habit()
    expect(habitStatus(h, [log(h, TODAY, { source: 'rest', value: 0 })], TODAY).loggedToday).toBe(false)
  })

  it('shows a weekly habit by its week', () => {
    const h = habit({ cadence: 'weekly', weekly_target: 3 })
    const s = habitStatus(h, [log(h, '2026-12-07'), log(h, TODAY)], TODAY)
    expect(s.week).toEqual({ progress: 2, target: 3 })
    expect(s.done).toBe(false)
    expect(s.loggedToday).toBe(true)
  })
})

describe('streakText', () => {
  it('shows the longest beside a shorter streak', () => {
    expect(streakText({ current: 5, longest: 5 }, 'day')).toBe('5 days')
    expect(streakText({ current: 1, longest: 1 }, 'day')).toBe('1 day')
    expect(streakText({ current: 0, longest: 0 }, 'week')).toBe('0 weeks')
    expect(streakText({ current: 0, longest: 9 }, 'day')).toBe('0 days · longest 9')
    expect(streakText({ current: 2, longest: 4 }, 'week')).toBe('2 weeks · longest 4')
  })
})

describe('streakChips', () => {
  it('shows Meditate, Gratitude, Journal in days and Run in weeks, in that order', () => {
    const run = habit({ key: 'run', name: 'Run', cadence: 'weekly', weekly_target: 1, source: 'auto' })
    const journal = habit({ key: 'journal', name: 'Journal', source: 'auto' })
    const meditate = habit({ key: 'meditate', name: 'Meditate', source: 'auto' })
    const read = habit({ key: 'read', name: 'Read', source: 'auto' })
    const own = habit({ name: 'Stretch' })
    const logs = [log(meditate, TODAY), log(meditate, '2026-12-08'), log(run, '2026-12-01'), log(run, TODAY)]
    const chips = streakChips([run, journal, meditate, read, own], logs, TODAY)
    expect(chips.map((c) => [c.key, c.unit, c.streak.current])).toEqual([
      ['meditate', 'day', 2],
      ['journal', 'day', 0],
      ['run', 'week', 2],
    ])
  })

  it('skips an archived built-in', () => {
    const g = habit({ key: 'gratitude', archived_at: '2026-01-02T00:00:00Z' })
    expect(streakChips([g], [], TODAY)).toEqual([])
  })
})

describe('numbersRows', () => {
  it('gives current, longest and this month for each habit', () => {
    const daily = habit({ name: 'Stretch' })
    const km = habit({ name: 'Run', cadence: 'weekly', weekly_target: 20, weekly_measure: 'sum', unit: 'km' })
    const times = habit({ name: 'Swim', cadence: 'weekly', weekly_target: 1 })
    const logs = [
      log(daily, '2026-11-28'),
      log(daily, '2026-11-29'),
      log(daily, '2026-11-30'),
      log(daily, '2026-12-08'),
      log(daily, TODAY),
      log(km, '2026-12-02', { value: 12.25 }),
      log(km, '2026-12-08', { value: 8 }),
      log(km, '2026-11-30', { value: 5 }),
      log(times, '2026-12-03'),
    ]
    expect(numbersRows([daily, km, times], logs, TODAY)).toEqual([
      { id: daily.id, name: 'Stretch', unit: 'day', current: 2, longest: 3, month: '2 days' },
      { id: km.id, name: 'Run', unit: 'week', current: 0, longest: 0, month: '20.3 km' },
      { id: times.id, name: 'Swim', unit: 'week', current: 1, longest: 1, month: '1 time' },
    ])
  })
})

describe('nextThings', () => {
  it('takes the top three of Now and tops up from Next up', () => {
    const pinned = item({ pinned: true })
    const due = item({ due_on: TODAY })
    const plain1 = item()
    const plain2 = item()
    const done = item({ pinned: true, status: 'done', done_at: '2026-12-08T00:00:00Z' })
    const next = nextThings([plain1, done, due, pinned, plain2], TODAY)
    expect(next).toHaveLength(3)
    expect(next.slice(0, 2).map((i) => i.id)).toEqual([pinned.id, due.id])
    expect([plain1.id, plain2.id]).toContain(next[2]!.id)
    expect(nextThings([], TODAY)).toEqual([])
  })
})

describe('reminderFor', () => {
  it('sends the built-ins to their page', () => {
    const g = reminderFor(habit({ key: 'gratitude', name: 'Gratitude', source: 'auto', routine: 'evening' }), 'evening')
    // Gratitude has no page any more: it is ticked right in the routine.
    expect(g).toMatchObject({ title: 'Gratitude: three good things', href: null, action: 'Done' })
    const m = reminderFor(habit({ key: 'meditate', name: 'Meditate', source: 'auto', routine: 'morning' }), 'morning')
    expect(m).toMatchObject({ href: '#meditate', action: 'Start', hint: 'Morning routine' })
    expect(reminderFor(habit({ key: 'read', name: 'Read', source: 'auto' }), 'day')).toMatchObject({ href: '#reading' })
    expect(reminderFor(habit({ key: 'run', name: 'Run', source: 'auto' }), 'day')).toMatchObject({ href: '#practice' })
  })

  it('says "Journal tonight" in the evening only', () => {
    const j = habit({ key: 'journal', name: 'Journal', source: 'auto', routine: 'evening' })
    expect(reminderFor(j, 'evening')).toMatchObject({ title: 'Journal tonight', href: '#journal' })
    expect(reminderFor(j, 'morning').title).toBe('Journal')
  })

  it("ticks the owner's own habits in place", () => {
    const r = reminderFor(habit({ name: 'Stretch', routine: 'any' }), 'morning')
    expect(r).toMatchObject({ title: 'Stretch', href: null, action: 'Done', hint: 'Any time' })
  })

  it('offers every routine in the picker', () => {
    expect(ROUTINE_CHOICES.map((c) => c.value)).toEqual(['morning', 'evening', 'any'])
  })
})

describe('dayNumbers', () => {
  it('counts tasks done, minutes meditated and practices done today', () => {
    const meditate = habit({ key: 'meditate', source: 'auto', routine: 'morning' })
    const stretch = habit()
    const run = habit({ key: 'run', cadence: 'weekly', weekly_target: 1 })
    const old = habit({ archived_at: '2026-01-01T00:00:00Z' })
    const logs = [
      log(meditate, TODAY, { value: 10, source: 'meditation' }),
      log(meditate, TODAY, { value: 5.4, source: 'meditation' }),
      log(meditate, '2026-12-08', { value: 20, source: 'meditation' }),
      log(run, TODAY),
    ]
    const items = [
      item({ done_at: '2026-12-09T09:00:00Z' }),
      item({ done_at: '2026-12-08T23:30:00Z' }), // 00:30 on the 9th in Amsterdam
      item({ done_at: '2026-12-08T10:00:00Z' }),
      item(),
    ]
    expect(dayNumbers(items, [meditate, stretch, run, old], logs, TODAY, 'UTC')).toEqual({
      tasksDone: 1,
      minutesMeditated: 15,
      practicesDone: 1,
      practices: 2,
    })
    expect(dayNumbers(items, [meditate, stretch, run, old], logs, TODAY, 'Europe/Amsterdam').tasksDone).toBe(2)
  })

  it('is all zero on an empty day', () => {
    expect(dayNumbers([], [], [], TODAY, 'UTC')).toEqual({ tasksDone: 0, minutesMeditated: 0, practicesDone: 0, practices: 0 })
  })
})
