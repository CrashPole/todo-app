import type { HabitLogRow, HabitRow, ItemRow } from '@kuteos/core'
import { addDays } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  articleOfTheDay,
  dayScore,
  encouragement,
  encouragementFacts,
  weekBucket,
  weekCells,
  weekNumbers,
  type EncouragementInput,
} from '../src/lib/morning.ts'

const TODAY = '2026-12-09' // a Wednesday
const ZONE = 'Europe/Amsterdam'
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

const article = (over: Partial<ItemRow> = {}) => item({ kind: 'article', status: 'unread', data: { url: 'https://example.com/a' }, ...over })

/** Logs on each of the `days` days up to and including `to`. */
function run(h: HabitRow, to: string, days: number, over: Partial<HabitLogRow> = {}): HabitLogRow[] {
  return Array.from({ length: days }, (_, i) => log(h, addDays(to, -i), over))
}

const meditate = () => habit({ key: 'meditate', name: 'Meditate', unit: 'minutes', routine: 'morning', source: 'auto' })
const noProgress = { part: 'day' as const, done: 0, total: 0 }

function input(over: Partial<EncouragementInput> = {}): EncouragementInput {
  return { items: [], habits: [], logs: [], today: TODAY, timeZone: ZONE, progress: noProgress, ...over }
}

describe('dayScore', () => {
  it('is fixed by the day and the id, and stays in [0, 1)', () => {
    expect(dayScore(TODAY, 'a')).toBe(dayScore(TODAY, 'a'))
    expect(dayScore(TODAY, 'a')).not.toBe(dayScore(TODAY, 'b'))
    expect(dayScore(TODAY, 'a')).not.toBe(dayScore('2026-12-10', 'a'))
    for (let i = 0; i < 200; i++) {
      const s = dayScore(addDays(TODAY, i), `id-${i}`)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThan(1)
    }
  })
})

describe('articleOfTheDay', () => {
  it('is null with nothing unread', () => {
    expect(articleOfTheDay([], TODAY, ZONE)).toBeNull()
    expect(articleOfTheDay([article({ status: 'read' }), article({ status: 'archived' }), item()], TODAY, ZONE)).toBeNull()
  })

  it('picks an unread article, the same all day whatever the order', () => {
    const list = Array.from({ length: 8 }, () => article())
    const pick = articleOfTheDay(list, TODAY, ZONE)!
    expect(pick.kind).toBe('article')
    expect(articleOfTheDay([...list].reverse(), TODAY, ZONE)!.id).toBe(pick.id)
  })

  it('changes from day to day', () => {
    const list = Array.from({ length: 10 }, () => article())
    const picks = new Set(Array.from({ length: 14 }, (_, i) => articleOfTheDay(list, addDays(TODAY, i), ZONE)!.id))
    expect(picks.size).toBeGreaterThan(3)
  })

  it('keeps the pick when another article is read or saved, and moves on when the pick is read', () => {
    const list = Array.from({ length: 6 }, () => article())
    const pick = articleOfTheDay(list, TODAY, ZONE)!
    const other = list.find((a) => a.id !== pick.id)!
    const otherRead = list.map((a) => (a.id === other.id ? { ...a, status: 'read' } : a))
    expect(articleOfTheDay(otherRead, TODAY, ZONE)!.id).toBe(pick.id)
    const pickRead = list.map((a) => (a.id === pick.id ? { ...a, status: 'read' } : a))
    const next = articleOfTheDay(pickRead, TODAY, ZONE)!
    expect(next.id).not.toBe(pick.id)
  })

  it('leaves an article saved today for tomorrow, unless it is the only one', () => {
    const old = article({ created_at: '2026-12-01T10:00:00Z' })
    const fresh = Array.from({ length: 5 }, () => article({ created_at: `${TODAY}T09:00:00Z` }))
    expect(articleOfTheDay([old, ...fresh], TODAY, ZONE)!.id).toBe(old.id)
    expect(fresh.map((f) => f.id)).toContain(articleOfTheDay(fresh, TODAY, ZONE)!.id)
  })
})

describe('weekNumbers', () => {
  it('runs from Monday to today', () => {
    expect(weekBucket(TODAY)).toMatchObject({ from: '2026-12-07', to: TODAY })
  })

  it('counts this week only: tasks done, minutes, km and articles read', () => {
    const m = meditate()
    const r = habit({ key: 'run', name: 'Run', cadence: 'weekly', weekly_target: 1, unit: 'km' })
    const items = [
      item({ status: 'done', done_at: '2026-12-07T09:00:00Z' }),
      item({ status: 'done', done_at: '2026-12-09T09:00:00Z' }),
      item({ status: 'dropped', done_at: '2026-12-09T09:00:00Z' }),
      item({ status: 'done', done_at: '2026-12-06T09:00:00Z' }), // last Sunday
      article({ status: 'read', done_at: '2026-12-08T09:00:00Z' }),
      article({ status: 'archived', done_at: '2026-12-08T09:00:00Z' }),
    ]
    const logs = [
      log(m, '2026-12-07', { value: 10 }),
      log(m, '2026-12-09', { value: 15 }),
      log(m, '2026-12-06', { value: 30 }),
      log(m, '2026-12-08', { value: 0, source: 'rest' }),
      log(r, '2026-12-08', { value: 5.2 }),
      log(r, '2026-12-09', { value: 3.1 }),
    ]
    expect(weekNumbers(items, [m, r], logs, TODAY, ZONE)).toEqual({
      from: '2026-12-07',
      to: TODAY,
      tasksDone: 2,
      minutesMeditated: 25,
      kmRun: 8.3,
      articlesRead: 1,
    })
  })

  it('counts a task done late on Sunday night in the owner zone as last week', () => {
    // 23:30 UTC on Sunday is 00:30 Monday in Amsterdam: this week.
    const late = item({ status: 'done', done_at: '2026-12-06T23:30:00Z' })
    expect(weekNumbers([late], [], [], TODAY, ZONE).tasksDone).toBe(1)
    expect(weekNumbers([late], [], [], TODAY, 'UTC').tasksDone).toBe(0)
  })

  it('leaves km out without a Run habit in km', () => {
    const week = weekNumbers([], [], [], TODAY, ZONE)
    expect(week.kmRun).toBeNull()
    expect(weekCells(week).map((c) => c.label)).toEqual(['Tasks done', 'Meditated', 'Articles read'])
    const r = habit({ key: 'run', unit: 'km', cadence: 'weekly', weekly_target: 1 })
    expect(weekCells(weekNumbers([], [r], [], TODAY, ZONE)).map((c) => c.value)).toEqual(['0', '0 min', '0 km', '0'])
  })
})

describe('encouragement', () => {
  it('says nothing when there is nothing true to say', () => {
    expect(encouragementFacts(input())).toEqual([])
    expect(encouragement(input())).toBeNull()
    const m = meditate()
    expect(encouragement(input({ habits: [m], logs: [log(m, TODAY, { value: 5 })] }))).toBeNull()
  })

  it('names a record streak first', () => {
    const m = meditate()
    const logs = run(m, TODAY, 12, { value: 10 })
    const line = encouragement(input({ habits: [m], logs }))!
    expect(line.text.startsWith('12 days of meditation in a row, your longest yet.')).toBe(true)
    // and a second, different fact: the minutes this month (9 days of December)
    expect(line.text).toContain('90 minutes of meditation so far in December.')
  })

  it('keeps a streak that is not a record plain', () => {
    const g = habit({ key: 'gratitude', name: 'Gratitude', unit: 'entries' })
    const logs = [...run(g, TODAY, 4), ...run(g, '2026-11-20', 9)]
    const facts = encouragementFacts(input({ habits: [g], logs }))
    expect(facts).toEqual([{ kind: 'streak', text: '4 days of gratitude in a row.', weight: expect.any(Number) }])
  })

  it('counts weekly streaks in weeks and uses the owner own habit names', () => {
    const r = habit({ key: 'run', name: 'Run', cadence: 'weekly', weekly_target: 1, unit: 'km' })
    const s = habit({ name: 'Stretch' })
    const logs = [log(r, '2026-12-08', { value: 5 }), log(r, '2026-12-01', { value: 5 }), ...run(s, TODAY, 2)]
    const texts = encouragementFacts(input({ habits: [r, s], logs })).map((f) => f.text)
    expect(texts).toContain('2 weeks of running in a row.')
    expect(texts).toContain('2 days of Stretch in a row.')
    expect(texts).toContain('5 km run this week.')
  })

  it('says when a routine is finished', () => {
    const facts = encouragementFacts(input({ progress: { part: 'morning', done: 3, total: 3 } }))
    expect(facts.map((f) => f.text)).toEqual(['All 3 morning practices done.'])
    expect(encouragementFacts(input({ progress: { part: 'morning', done: 2, total: 3 } }))).toEqual([])
  })

  it('counts tasks done this week from three up', () => {
    const done = (d: string) => item({ status: 'done', done_at: `${d}T09:00:00Z` })
    expect(encouragementFacts(input({ items: [done('2026-12-07'), done('2026-12-08')] }))).toEqual([])
    const facts = encouragementFacts(input({ items: [done('2026-12-07'), done('2026-12-08'), done(TODAY)] }))
    expect(facts.map((f) => f.text)).toEqual(['3 tasks done this week.'])
  })

  it('offers day one kindly after a long streak lapsed, alone', () => {
    const m = meditate()
    const logs = run(m, '2026-11-20', 8)
    const line = encouragement(input({ habits: [m], logs }))!
    expect(line.text).toBe('Your longest stretch of meditation is 8 days. Today can be day one again.')
  })

  it('leaves archived habits out', () => {
    const m = { ...meditate(), archived_at: '2026-12-01T00:00:00Z' }
    expect(encouragementFacts(input({ habits: [m], logs: run(m, TODAY, 5, { value: 10 }) }))).toEqual([])
  })

  it('is the same all day, and adds one of the owner short quotes but not the quote of the day', () => {
    const m = meditate()
    const logs = run(m, TODAY, 3, { value: 10 })
    const short = item({ kind: 'quote', status: 'open', title: 'Begin again.', data: { author: 'Sharon Salzberg' } })
    const qotd = item({ kind: 'quote', status: 'open', title: 'Small steps.' })
    const long = item({ kind: 'quote', status: 'open', title: 'Long…', body: 'word '.repeat(40).trim() })
    const archived = item({ kind: 'quote', status: 'archived', title: 'Old.' })
    const all = input({ habits: [m], logs, items: [short, qotd, long, archived] })
    const line = encouragement(all, qotd.id)!
    expect(line.quote).toEqual({ id: short.id, text: 'Begin again.', credit: 'Sharon Salzberg' })
    expect(encouragement(all, qotd.id)).toEqual(line)
    expect(encouragement(input({ habits: [m], logs, items: [qotd] }), qotd.id)!.quote).toBeNull()
  })

  it('never reads gratitude or journal text: only habit logs and items', () => {
    const g = habit({ key: 'gratitude', name: 'Gratitude' })
    const logs = run(g, TODAY, 3, { note: 'secret' })
    const line = encouragement(input({ habits: [g], logs }))!
    expect(line.text).not.toContain('secret')
  })
})
