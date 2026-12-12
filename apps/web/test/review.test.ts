import type { HabitLogRow, HabitRow, ItemRow } from '@kuteos/core'
import { addDays } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { clearHandedPrompt, handedPrompt, handedPromptKey, handPrompt } from '../src/lib/journal.ts'
import { weekCells, weekNumbers } from '../src/lib/morning.ts'
import {
  defaultReview,
  dismissReview,
  hasWeekActivity,
  isReviewDismissed,
  isSunday,
  reviewDismissKey,
  reviewWeek,
  WEEK_PROMPTS,
  weekPrompt,
  weekRangeText,
  weekReview,
} from '../src/lib/review.ts'

const SUNDAY = '2026-12-13'
const WEDNESDAY = '2026-12-09'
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

function memoryStore() {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  }
}

describe('isSunday and reviewWeek', () => {
  it('knows Sunday', () => {
    expect(isSunday(SUNDAY)).toBe(true)
    expect(isSunday('2026-12-12')).toBe(false)
    expect(isSunday('2026-12-14')).toBe(false)
  })

  it('this week runs Monday to today, and is shown Monday to Sunday', () => {
    expect(reviewWeek(WEDNESDAY, 'this')).toEqual({ from: '2026-12-07', to: WEDNESDAY, end: '2026-12-13' })
    expect(reviewWeek(SUNDAY, 'this')).toEqual({ from: '2026-12-07', to: SUNDAY, end: SUNDAY })
  })

  it('last week is the whole previous Monday to Sunday, also from a Monday or a Sunday', () => {
    expect(reviewWeek(WEDNESDAY, 'last')).toEqual({ from: '2026-11-30', to: '2026-12-06', end: '2026-12-06' })
    expect(reviewWeek('2026-12-14', 'last')).toEqual({ from: '2026-12-07', to: SUNDAY, end: SUNDAY })
    expect(reviewWeek(SUNDAY, 'last').from).toBe('2026-11-30')
  })

  it('Numbers opens on this week on Sunday or once this week has activity, last week otherwise', () => {
    expect(defaultReview(SUNDAY)).toBe('this')
    expect(defaultReview(WEDNESDAY)).toBe('last')
    expect(defaultReview(WEDNESDAY, false)).toBe('last')
    expect(defaultReview(WEDNESDAY, true)).toBe('this')
  })

  it('detects whether this week already has completed tasks or logged practices', () => {
    const meditate = habit({ name: 'Meditate' })
    const oldHabit = habit({ name: 'Old', archived_at: '2026-06-01T00:00:00Z' })
    const lastWeekTask = item({ status: 'done', done_at: '2026-12-05T10:00:00Z' })
    const thisWeekTask = item({ status: 'done', done_at: '2026-12-08T10:00:00Z' })

    expect(hasWeekActivity([lastWeekTask], [meditate], [], WEDNESDAY, ZONE)).toBe(false)
    expect(hasWeekActivity([thisWeekTask], [meditate], [], WEDNESDAY, ZONE)).toBe(true)
    expect(hasWeekActivity([], [meditate], [log(meditate, '2026-12-08', { source: 'rest' })], WEDNESDAY, ZONE)).toBe(false)
    expect(hasWeekActivity([], [oldHabit], [log(oldHabit, '2026-12-08')], WEDNESDAY, ZONE)).toBe(false)
    expect(hasWeekActivity([], [meditate], [log(meditate, '2026-12-08')], WEDNESDAY, ZONE)).toBe(true)
  })
})

describe('weekRangeText', () => {
  it('says the range plainly', () => {
    expect(weekRangeText('2026-12-07', '2026-12-13')).toBe('7 to 13 December')
    expect(weekRangeText('2026-11-30', '2026-12-06')).toBe('30 November to 6 December')
    expect(weekRangeText('2026-12-28', '2027-01-03')).toBe('28 December 2026 to 3 January 2027')
  })
})

describe('weekPrompt', () => {
  it('is the same all week and changes the next week', () => {
    const p = weekPrompt('2026-12-07')
    expect(WEEK_PROMPTS).toContain(p)
    for (let i = 0; i < 7; i++) expect(weekPrompt(addDays('2026-12-07', i))).toBe(p)
    expect(weekPrompt('2026-12-14')).not.toBe(p)
  })

  it('goes through every prompt before repeating', () => {
    const seen = new Set<string>()
    for (let w = 0; w < WEEK_PROMPTS.length; w++) seen.add(weekPrompt(addDays('2026-12-07', w * 7)))
    expect(seen.size).toBe(WEEK_PROMPTS.length)
  })

  it('works for weeks before 1970', () => {
    expect(WEEK_PROMPTS).toContain(weekPrompt('1960-01-04'))
  })
})

describe('weekReview', () => {
  it('reuses the week numbers of morning.ts for the same week', () => {
    const run = habit({ key: 'run', unit: 'km', cadence: 'weekly', weekly_target: 10, weekly_measure: 'sum' })
    const meditate = habit({ key: 'meditate', unit: 'minutes' })
    const logs = [log(meditate, '2026-12-08', { value: 10 }), log(run, '2026-12-10', { value: 5.5 }), log(meditate, '2026-12-01', { value: 99 })]
    const items = [item({ status: 'done', done_at: '2026-12-12T10:00:00Z' }), item({ status: 'done', done_at: '2026-12-02T10:00:00Z' })]
    const review = weekReview(items, [run, meditate], logs, SUNDAY, ZONE, 'this')
    expect(review.cells).toEqual(weekCells(weekNumbers(items, [run, meditate], logs, SUNDAY, ZONE)))
    expect(review.cells.map((c) => c.value)).toEqual(['1', '10 min', '5.5 km', '0'])
    const last = weekReview(items, [run, meditate], logs, SUNDAY, ZONE, 'last')
    expect(last.cells.map((c) => c.value)).toEqual(['1', '99 min', '0 km', '0'])
    expect(last.range).toBe('30 November to 6 December')
  })

  it('counts practices per day, each habit once a day, leaving out rest days and archived habits', () => {
    const a = habit({ name: 'Meditate' })
    const b = habit({ name: 'Gratitude' })
    const gone = habit({ name: 'Old', archived_at: '2026-06-01T00:00:00Z' })
    const logs = [
      log(a, '2026-12-07'),
      log(a, '2026-12-07'),
      log(b, '2026-12-07'),
      log(b, '2026-12-08', { source: 'rest' }),
      log(gone, '2026-12-09'),
      log(a, '2026-12-13'),
      log(a, '2026-12-14'),
    ]
    const review = weekReview([], [b, a, gone], logs, SUNDAY, ZONE, 'this')
    expect(review.days.map((d) => d.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(review.days.map((d) => d.done.length)).toEqual([2, 0, 0, 0, 0, 0, 1])
    // In the habits' order, not the logs'.
    expect(review.days[0]!.done).toEqual(['Meditate', 'Gratitude'])
    expect(review.practiceTotal).toBe(3)
    expect(review.days.every((d) => !d.ahead)).toBe(true)
  })

  it('marks the days still to come when this week is not over', () => {
    const review = weekReview([], [], [], WEDNESDAY, ZONE, 'this')
    expect(review.days.map((d) => d.ahead)).toEqual([false, false, false, true, true, true, true])
    expect(review.to).toBe(SUNDAY)
    expect(review.range).toBe('7 to 13 December')
  })

  it('shows the three best streaks as they stood at the end of the week', () => {
    const a = habit({ name: 'A' })
    const b = habit({ name: 'B' })
    const c = habit({ name: 'C' })
    const d = habit({ name: 'D' })
    const never = habit({ name: 'Never' })
    const days = (h: HabitRow, from: string, count: number) => Array.from({ length: count }, (_, i) => log(h, addDays(from, i)))
    const logs = [
      ...days(a, '2026-12-01', 6), // 1 to 6 December: 6 days, ends on last Sunday
      ...days(b, '2026-12-04', 3), // 4 to 6 December
      ...days(c, '2026-11-01', 10), // a longest of 10, broken before the week
      ...days(d, '2026-12-06', 1),
      ...days(a, '2026-12-08', 6), // this week, ignored for last week
    ]
    const last = weekReview([], [a, b, c, d, never], logs, WEDNESDAY, ZONE, 'last')
    expect(last.streaks.map((s) => s.name)).toEqual(['A', 'B', 'D'])
    expect(last.streaks[0]!.text).toBe('6 days')

    const onlyBroken = weekReview([], [c, never], logs, WEDNESDAY, ZONE, 'last')
    expect(onlyBroken.streaks).toEqual([{ id: c.id, name: 'C', text: '0 days · longest 10' }])
  })

  it('gives weekly habits streaks in weeks', () => {
    const run = habit({ name: 'Run', cadence: 'weekly', weekly_target: 1 })
    const logs = [log(run, '2026-11-25'), log(run, '2026-12-02'), log(run, '2026-12-09')]
    const review = weekReview([], [run], logs, SUNDAY, ZONE, 'this')
    expect(review.streaks[0]!.text).toBe('3 weeks')
  })

  it('carries the prompt of its week', () => {
    expect(weekReview([], [], [], SUNDAY, ZONE, 'this').prompt).toBe(weekPrompt('2026-12-07'))
    expect(weekReview([], [], [], SUNDAY, ZONE, 'last').prompt).toBe(weekPrompt('2026-11-30'))
  })
})

describe('dismissing the Sunday card', () => {
  it('is per user and per week', () => {
    const store = memoryStore()
    expect(isReviewDismissed(store, 'u1', '2026-12-07')).toBe(false)
    dismissReview(store, 'u1', '2026-12-07')
    expect(isReviewDismissed(store, 'u1', '2026-12-07')).toBe(true)
    expect(isReviewDismissed(store, 'u2', '2026-12-07')).toBe(false)
    expect(isReviewDismissed(store, 'u1', '2026-12-14')).toBe(false)
    expect(store.map.get(reviewDismissKey('u1'))).toBe('2026-12-07')
  })

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('no')
      },
      setItem: () => {
        throw new Error('no')
      },
    }
    expect(() => dismissReview(broken, 'u', '2026-12-07')).not.toThrow()
    expect(isReviewDismissed(broken, 'u', '2026-12-07')).toBe(false)
  })
})

describe('handing a prompt to the journal', () => {
  it('opens the next entry with the prompt, that day only, for that user', () => {
    const store = memoryStore()
    handPrompt(store, 'u1', 'What went well this week, and why?', 'diary', SUNDAY)
    expect(handedPrompt(store, 'u1', SUNDAY)).toEqual({ prompt: 'What went well this week, and why?', form: 'diary' })
    expect(handedPrompt(store, 'u2', SUNDAY)).toBeNull()
    expect(handedPrompt(store, 'u1', '2026-12-14')).toBeNull()
    clearHandedPrompt(store, 'u1')
    expect(handedPrompt(store, 'u1', SUNDAY)).toBeNull()
  })

  it('ignores anything malformed', () => {
    const store = memoryStore()
    for (const raw of ['{', '{"prompt":"x","form":"poem","date":"2026-12-13"}', '{"prompt":"  ","form":"diary","date":"2026-12-13"}', '{"prompt":3}']) {
      store.setItem(handedPromptKey('u'), raw)
      expect(handedPrompt(store, 'u', SUNDAY)).toBeNull()
    }
  })

  it('keeps only the prompt, never any entry text', () => {
    const store = memoryStore()
    handPrompt(store, 'u', 'Prompt', 'free', SUNDAY)
    expect(JSON.parse(store.map.get(handedPromptKey('u'))!)).toEqual({ prompt: 'Prompt', form: 'free', date: SUNDAY })
  })
})
