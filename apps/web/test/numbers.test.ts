import type { CategoryRow, HabitLogRow, HabitRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  areaCharts,
  chartSummary,
  csvCell,
  CSV_COLUMNS,
  csvFileName,
  daysInto,
  doneDay,
  habitChart,
  isRange,
  logsCsv,
  measuresValue,
  rangeBuckets,
  readingCharts,
  sumInto,
} from '../src/lib/numbers.ts'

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

function category(over: Partial<CategoryRow> = {}): CategoryRow {
  n++
  return {
    id: `c${n}`,
    user_id: 'u',
    name: `Area ${n}`,
    colour: '#4B709C',
    icon: null,
    scope: 'life',
    status: 'active',
    sort: n,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...over,
  }
}

describe('rangeBuckets', () => {
  it('gives the last 7 days, ending today, labelled by weekday', () => {
    const b = rangeBuckets('7d', TODAY)
    expect(b).toHaveLength(7)
    expect(b[0]).toMatchObject({ from: '2026-12-03', to: '2026-12-03', label: 'Thu', long: 'Thu 3 Dec' })
    expect(b[6]).toMatchObject({ from: TODAY, label: 'Wed', long: 'Wed 9 Dec' })
  })

  it('gives 30 days labelled by day of month, across a month end', () => {
    const b = rangeBuckets('30d', TODAY)
    expect(b).toHaveLength(30)
    expect(b[0]!.from).toBe('2026-11-10')
    expect(b[0]!.label).toBe('10')
    expect(b[29]!.label).toBe('9')
  })

  it('gives 12 whole months up to this one, across a year end', () => {
    const b = rangeBuckets('12m', TODAY)
    expect(b).toHaveLength(12)
    expect(b[0]).toEqual({ from: '2026-01-01', to: '2026-01-31', label: 'Jan', long: 'January 2026' })
    expect(b[11]).toEqual({ from: '2026-12-01', to: '2026-12-31', label: 'Dec', long: 'December 2026' })
    const march = rangeBuckets('12m', '2027-03-01')
    expect(march[0]!.from).toBe('2026-04-01')
    expect(march[10]).toMatchObject({ from: '2027-02-01', to: '2027-02-28' })
  })

  it('knows its ranges', () => {
    expect(isRange('30d')).toBe(true)
    expect(isRange('1y')).toBe(false)
  })
})

describe('sumInto and daysInto', () => {
  const week = rangeBuckets('7d', TODAY)

  it('adds values per bucket and drops dates outside the range', () => {
    const v = sumInto(
      [
        { date: TODAY, value: 10 },
        { date: TODAY, value: 5.25 },
        { date: '2026-12-03', value: 2 },
        { date: '2026-12-02', value: 99 },
        { date: '2026-12-10', value: 99 },
      ],
      week,
    )
    expect(v).toEqual([2, 0, 0, 0, 0, 0, 15.3])
  })

  it('ignores bad dates and values', () => {
    expect(sumInto([{ date: 'nope', value: 3 }, { date: TODAY, value: Number.NaN }], week)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('counts different days, not logs', () => {
    const months = rangeBuckets('12m', TODAY)
    const v = daysInto(['2026-12-01', '2026-12-01', '2026-12-02', '2026-11-30', '2025-12-31'], months)
    expect(v[11]).toBe(2)
    expect(v[10]).toBe(1)
    expect(v.reduce((a, b) => a + b, 0)).toBe(3)
  })
})

describe('habitChart', () => {
  it('charts meditation minutes, leaving rest days out', () => {
    const h = habit({ key: 'meditate', name: 'Meditate', unit: 'minutes' })
    const other = habit()
    const logs = [
      log(h, TODAY, { value: 10, source: 'meditation' }),
      log(h, TODAY, { value: 5, source: 'meditation' }),
      log(h, '2026-12-08', { value: 0, source: 'rest' }),
      log(h, '2026-12-05', { value: 20 }),
      log(other, TODAY, { value: 100 }),
    ]
    const c = habitChart(h, logs, '7d', TODAY)
    expect(c.title).toBe('Minutes meditated')
    expect(c.unit).toBe('minutes')
    expect(c.values).toEqual([0, 0, 20, 0, 0, 0, 15])
    expect(c.total).toBe(35)
    expect(c.summary).toBe(
      'Minutes meditated, the last 7 days: 35 minutes in all, on 2 of 7 days. Most: 20 minutes in Sat 5 Dec.',
    )
  })

  it('charts a tick habit by days done', () => {
    const h = habit({ name: 'Stretch' })
    const c = habitChart(h, [log(h, TODAY), log(h, TODAY), log(h, '2026-12-01')], '12m', TODAY)
    expect(c.unit).toBe('days')
    expect(c.values[11]).toBe(2)
    expect(c.title).toBe('Stretch')
  })

  it('charts gratitude and journal as days', () => {
    const g = habit({ key: 'gratitude', name: 'Gratitude', unit: 'entries' })
    const c = habitChart(g, [log(g, TODAY, { source: 'gratitude' })], '7d', TODAY)
    expect(c.title).toBe('Gratitude days')
    expect(c.unit).toBe('days')
    expect(c.summary).toContain('1 day in all')
  })

  it('charts km run as a sum', () => {
    const r = habit({ key: 'run', name: 'Run', unit: 'km', cadence: 'weekly', weekly_target: 1 })
    const c = habitChart(r, [log(r, TODAY, { value: 6.2 }), log(r, '2026-12-07', { value: 5.4 })], '30d', TODAY)
    expect(c.title).toBe('Kilometres run')
    expect(c.total).toBe(11.6)
    expect(c.summary).toContain('11.6 km in all, on 2 of 30 days')
  })

  it('says so when there is nothing yet', () => {
    const h = habit({ name: 'Walk' })
    expect(habitChart(h, [], '30d', TODAY).summary).toBe('Walk, the last 30 days: nothing yet.')
  })
})

describe('measuresValue', () => {
  it('sums minutes, km and sum-measured habits; counts the rest', () => {
    expect(measuresValue({ unit: 'minutes', weekly_measure: 'count' })).toBe(true)
    expect(measuresValue({ unit: 'km', weekly_measure: 'count' })).toBe(true)
    expect(measuresValue({ unit: 'entries', weekly_measure: 'count' })).toBe(false)
    expect(measuresValue({ unit: null, weekly_measure: 'count' })).toBe(false)
    expect(measuresValue({ unit: null, weekly_measure: 'sum' })).toBe(true)
  })
})

describe('chartSummary', () => {
  it('speaks of months in the 12-month range', () => {
    const buckets = rangeBuckets('12m', TODAY)
    const values = buckets.map((_, i) => (i === 3 ? 4 : i === 11 ? 1 : 0))
    expect(chartSummary({ title: 'Tasks done', unit: 'tasks', unitOne: 'task', buckets, values }, '12m')).toBe(
      'Tasks done, the last 12 months: 5 tasks in all, on 2 of 12 months. Most: 4 tasks in April 2026.',
    )
  })
})

describe('doneDay', () => {
  it("is the owner's local day of done_at", () => {
    const i = item({ status: 'done', done_at: '2026-12-08T23:30:00Z' })
    expect(doneDay(i, 'Europe/Amsterdam')).toBe(TODAY)
    expect(doneDay(i, 'UTC')).toBe('2026-12-08')
  })

  it('is null for open items and bad times', () => {
    expect(doneDay(item({ done_at: '2026-12-08T10:00:00Z' }), 'UTC')).toBeNull()
    expect(doneDay(item({ status: 'done', done_at: 'garbage' }), 'UTC')).toBeNull()
  })
})

describe('areaCharts', () => {
  it('charts all tasks, then each life area with tasks done, then the rest', () => {
    const home = category({ name: 'Home', sort: 2 })
    const work = category({ name: 'Work', sort: 1 })
    const empty = category({ name: 'Garden', sort: 3 })
    const books = category({ name: 'Books', scope: 'reading' })
    const done = (c: CategoryRow | null, at: string, over: Partial<ItemRow> = {}) =>
      item({ status: 'done', done_at: at, category_id: c?.id ?? null, ...over })
    const items = [
      done(home, '2026-12-09T09:00:00Z'),
      done(home, '2026-12-09T10:00:00Z'),
      done(work, '2026-12-04T09:00:00Z'),
      done(null, '2026-12-08T09:00:00Z'),
      done(home, '2026-12-09T09:00:00Z', { status: 'dropped' }),
      done(home, '2026-12-09T09:00:00Z', { kind: 'idea' }),
      done(books, '2026-12-09T09:00:00Z'),
      item({ category_id: home.id }),
    ]
    const charts = areaCharts(items, [home, work, empty, books], '7d', TODAY, 'UTC')
    expect(charts.map((c) => c.title)).toEqual(['Tasks done', 'Work', 'Home', 'Other'])
    expect(charts[0]!.values).toEqual([0, 1, 0, 0, 0, 1, 3])
    expect(charts[2]!.colour).toBe('#4B709C')
    expect(charts[2]!.total).toBe(2)
    expect(charts[3]!.total).toBe(2) // no area, and the reading category
  })

  it('keeps an area chart in a range where it has nothing, if it had tasks this year', () => {
    const home = category({ name: 'Home' })
    const items = [item({ status: 'done', done_at: '2026-03-02T09:00:00Z', category_id: home.id })]
    const charts = areaCharts(items, [home], '7d', TODAY, 'UTC')
    expect(charts.map((c) => c.title)).toEqual(['Tasks done', 'Home'])
    expect(charts[1]!.total).toBe(0)
  })

  it('gives only the all-tasks chart when nothing has an area', () => {
    const charts = areaCharts([item({ status: 'done', done_at: '2026-12-09T09:00:00Z' })], [], '7d', TODAY, 'UTC')
    expect(charts.map((c) => c.title)).toEqual(['Tasks done'])
  })
})

describe('readingCharts', () => {
  it('counts articles read and quotes saved', () => {
    const items = [
      item({ kind: 'article', status: 'read', done_at: '2026-12-09T09:00:00Z' }),
      item({ kind: 'article', status: 'archived', done_at: '2026-12-09T09:00:00Z' }),
      item({ kind: 'article', status: 'unread' }),
      item({ kind: 'quote', status: 'saved', created_at: '2026-12-07T09:00:00Z' }),
    ]
    const [articles, quotes] = readingCharts(items, '7d', TODAY, 'UTC')
    expect(articles!.total).toBe(1)
    expect(quotes!.values).toEqual([0, 0, 0, 0, 1, 0, 0])
    expect(quotes!.summary).toContain('1 quote in all')
  })
})

describe('csvCell', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain')
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('two\nlines')).toBe('"two\nlines"')
  })

  it('defuses formulas but leaves numbers alone', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(csvCell('@cmd')).toBe("'@cmd")
    expect(csvCell('-1+1')).toBe("'-1+1")
    expect(csvCell(-2.5)).toBe('-2.5')
    expect(csvCell(Number.NaN)).toBe('')
    expect(csvCell(null)).toBe('')
  })
})

describe('logsCsv', () => {
  const med = habit({ key: 'meditate', name: 'Meditate', unit: 'minutes' })
  const home = category({ name: 'Home, garden' })
  const csv = logsCsv({
    habits: [med],
    habitLogs: [
      log(med, TODAY, { value: 12, source: 'meditation', note: 'secret note' }),
      log(med, '2026-12-01', { value: 0, source: 'rest' }),
      { ...log(med, '2026-11-30'), habit_id: 'gone' },
    ],
    items: [
      item({ title: 'Fix the gate', status: 'done', done_at: '2026-12-05T09:00:00Z', category_id: home.id }),
      item({ title: 'Still open' }),
      item({ kind: 'quote', title: 'Be here now', status: 'saved', created_at: '2026-12-02T09:00:00Z' }),
    ],
    categories: [home],
    gratitude: [{ local_date: '2026-12-03', lines: ['private one', 'private two'] }],
    journal: [{ local_date: '2026-12-04', form: 'diary', word_count: 120 }],
    timeZone: 'UTC',
  })
  const lines = csv.trimEnd().split('\r\n')

  it('has a header and one row per log, oldest first', () => {
    expect(lines[0]).toBe(CSV_COLUMNS.join(','))
    expect(lines.slice(1)).toEqual([
      'habit,2026-11-30,Removed habit,,1,,manual,',
      'habit,2026-12-01,Meditate,,0,minutes,rest,',
      'saved,2026-12-02,Be here now,,1,quote,,saved',
      'gratitude,2026-12-03,,,2,lines,,',
      'journal,2026-12-04,Diary,,120,words,,',
      'done,2026-12-05,Fix the gate,"Home, garden",1,task,,done',
      'habit,2026-12-09,Meditate,,12,minutes,meditation,',
    ])
  })

  it('never holds gratitude lines, journal text or habit notes', () => {
    expect(csv).not.toContain('private')
    expect(csv).not.toContain('secret')
    expect(csv).not.toContain('Still open')
  })

  it('names the file by date', () => {
    expect(csvFileName(TODAY)).toBe('kuteos-logs-2026-12-09.csv')
  })
})
