// Numbers: the charts' buckets and series, their text summaries, and the CSV export of
// every log. Pure, so the view only draws what these return.
//
// Privacy: the CSV holds dates, counts and names only. Gratitude lines and journal titles,
// bodies and prompts never go into it; habit-log notes are left out too.
import {
  dayNumber,
  fromDayNumber,
  isDoneStatus,
  localDate,
  logsFor,
  monthKey,
  type CategoryRow,
  type DateOnly,
  type GratitudeRow,
  type HabitLogRow,
  type HabitRow,
  type ItemRow,
  type JournalRow,
} from '@kuteos/core'
import { FORM_LABELS } from './journal.ts'
import { monthEnd, shiftMonth } from './meditate.ts'

export type Range = '7d' | '30d' | '12m'

export const RANGES: readonly { id: Range; label: string; text: string }[] = [
  { id: '7d', label: '7 days', text: 'the last 7 days' },
  { id: '30d', label: '30 days', text: 'the last 30 days' },
  { id: '12m', label: '12 months', text: 'the last 12 months' },
]

export const isRange = (v: unknown): v is Range => RANGES.some((r) => r.id === v)

/** One bar: a day, or a month for the 12-month range. Both ends included. */
export interface Bucket {
  from: DateOnly
  to: DateOnly
  /** Short axis label: "Mon", "9", "Dec". */
  label: string
  /** For summaries and tooltips: "Wed 9 Dec", "December 2026". */
  long: string
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

const weekday = (date: DateOnly) => WEEKDAYS[(((dayNumber(date) + 3) % 7) + 7) % 7]!

function dayLabel(date: DateOnly): string {
  return `${weekday(date)} ${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`
}

/** The bars for a range ending today: 7 or 30 days, or the 12 months up to this one. */
export function rangeBuckets(range: Range, today: DateOnly): Bucket[] {
  if (range === '12m') {
    const out: Bucket[] = []
    for (let i = 11; i >= 0; i--) {
      const month = shiftMonth(monthKey(today), -i)
      const m = Number(month.slice(5, 7)) - 1
      out.push({ from: `${month}-01`, to: monthEnd(month), label: MONTHS[m]!, long: `${MONTHS_LONG[m]} ${month.slice(0, 4)}` })
    }
    return out
  }
  const days = range === '7d' ? 7 : 30
  const end = dayNumber(today)
  const out: Bucket[] = []
  for (let n = end - days + 1; n <= end; n++) {
    const date = fromDayNumber(n)
    out.push({ from: date, to: date, label: range === '7d' ? weekday(date) : String(Number(date.slice(8, 10))), long: dayLabel(date) })
  }
  return out
}

/** Which bucket a date falls in, or -1. */
function bucketIndex(buckets: readonly Bucket[], date: DateOnly): number {
  let n: number
  try {
    n = dayNumber(date)
  } catch {
    return -1
  }
  for (let i = 0; i < buckets.length; i++) {
    const b = buckets[i]!
    if (n >= dayNumber(b.from) && n <= dayNumber(b.to)) return i
  }
  return -1
}

export interface Point {
  date: DateOnly
  value: number
}

/** The sum of the points' values in each bucket. */
export function sumInto(points: readonly Point[], buckets: readonly Bucket[]): number[] {
  const out = buckets.map(() => 0)
  for (const p of points) {
    const i = bucketIndex(buckets, p.date)
    const v = Number(p.value)
    if (i >= 0 && Number.isFinite(v)) out[i]! += v
  }
  return out.map(round1)
}

/** How many different days in each bucket have at least one date. */
export function daysInto(dates: readonly DateOnly[], buckets: readonly Bucket[]): number[] {
  const seen = buckets.map(() => new Set<DateOnly>())
  for (const d of dates) {
    const i = bucketIndex(buckets, d)
    if (i >= 0) seen[i]!.add(d)
  }
  return seen.map((s) => s.size)
}

const round1 = (n: number) => Math.round(n * 10) / 10

/** "12", "18.4", "1,200". */
export function formatNumber(n: number): string {
  return round1(n).toLocaleString('en-GB', { maximumFractionDigits: 1 })
}

export type ChartGroup = 'habit' | 'area' | 'reading'

export interface Chart {
  id: string
  group: ChartGroup
  title: string
  /** What a bar counts, plural: "minutes", "km", "days", "tasks". */
  unit: string
  /** Singular, for "1 day". */
  unitOne: string
  buckets: Bucket[]
  values: number[]
  total: number
  /** A category's colour, for area charts. */
  colour: string | null
  /** The text alternative for the chart. */
  summary: string
}

const withUnit = (n: number, unit: string, unitOne: string) => `${formatNumber(n)} ${n === 1 ? unitOne : unit}`

/** "35 minutes", "1 task". */
export const totalText = (chart: Pick<Chart, 'total' | 'unit' | 'unitOne'>) => withUnit(chart.total, chart.unit, chart.unitOne)

/** A plain sentence that says what the chart shows. */
export function chartSummary(
  chart: Pick<Chart, 'title' | 'unit' | 'unitOne' | 'buckets' | 'values'>,
  range: Range,
): string {
  const text = RANGES.find((r) => r.id === range)!.text
  const total = round1(chart.values.reduce((a, b) => a + b, 0))
  if (total === 0) return `${chart.title}, ${text}: nothing yet.`
  let best = 0
  for (let i = 1; i < chart.values.length; i++) if (chart.values[i]! > chart.values[best]!) best = i
  const active = chart.values.filter((v) => v > 0).length
  const per = range === '12m' ? 'month' : 'day'
  const of = `${active} of ${chart.values.length} ${per}s`
  return (
    `${chart.title}, ${text}: ${withUnit(total, chart.unit, chart.unitOne)} in all, on ${of}. ` +
    `Most: ${withUnit(chart.values[best]!, chart.unit, chart.unitOne)} in ${chart.buckets[best]!.long}.`
  )
}

function makeChart(
  base: Omit<Chart, 'summary' | 'total' | 'values' | 'buckets'>,
  buckets: Bucket[],
  values: number[],
  range: Range,
): Chart {
  const chart = { ...base, buckets, values, total: round1(values.reduce((a, b) => a + b, 0)) }
  return { ...chart, summary: chartSummary(chart, range) }
}

/** Whether a habit is charted by the sum of its values (minutes, km) rather than days done. */
export function measuresValue(habit: Pick<HabitRow, 'unit' | 'weekly_measure'>): boolean {
  const unit = habit.unit?.trim().toLowerCase() ?? ''
  if (unit === '' || unit === 'entries' || unit === 'times') return habit.weekly_measure === 'sum'
  return true
}

const HABIT_TITLES: Partial<Record<string, string>> = {
  meditate: 'Minutes meditated',
  run: 'Kilometres run',
  gratitude: 'Gratitude days',
  journal: 'Journal days',
  read: 'Reading days',
}

/** One habit's chart: the sum of its values per bar, or the days it was done. Rest days count for nothing. */
export function habitChart(habit: HabitRow, logs: readonly HabitLogRow[], range: Range, today: DateOnly): Chart {
  const own = logsFor(habit.id, logs).filter((l) => l.source !== 'rest')
  const buckets = rangeBuckets(range, today)
  const byValue = measuresValue(habit)
  const unit = byValue ? habit.unit!.trim() || 'times' : 'days'
  const unitOne = byValue ? singular(unit) : 'day'
  const values = byValue
    ? sumInto(
        own.map((l) => ({ date: l.local_date, value: l.value })),
        buckets,
      )
    : daysInto(
        own.map((l) => l.local_date),
        buckets,
      )
  const title = (habit.key && HABIT_TITLES[habit.key]) || habit.name
  return makeChart({ id: `habit:${habit.id}`, group: 'habit', title, unit, unitOne, colour: null }, buckets, values, range)
}

function singular(unit: string): string {
  if (unit === 'minutes') return 'minute'
  if (unit === 'km') return 'km'
  if (unit.endsWith('ies')) return `${unit.slice(0, -3)}y`
  if (unit.endsWith('s')) return unit.slice(0, -1)
  return unit
}

/** The owner's day an item was finished on, or null if it isn't (or has no time). */
export function doneDay(item: Pick<ItemRow, 'kind' | 'status' | 'done_at'>, timeZone: string): DateOnly | null {
  if (!item.done_at || !isDoneStatus(item.kind, item.status)) return null
  try {
    return localDate(item.done_at, timeZone)
  } catch {
    return null
  }
}

/** Tasks that were done (not dropped). */
const doneTask = (item: Pick<ItemRow, 'kind' | 'status'>) => item.kind === 'task' && item.status === 'done'

/**
 * One chart for all tasks done, then one per life area (category) with a task done in the
 * last 12 months, in the categories' order; "Other" (no area, or a reading one) last.
 */
export function areaCharts(
  items: readonly ItemRow[],
  categories: readonly CategoryRow[],
  range: Range,
  today: DateOnly,
  timeZone: string,
): Chart[] {
  const buckets = rangeBuckets(range, today)
  const yearFrom = dayNumber(rangeBuckets('12m', today)[0]!.from)
  const done: { date: DateOnly; category: string | null }[] = []
  for (const item of items) {
    if (!doneTask(item)) continue
    const date = doneDay(item, timeZone)
    if (date && dayNumber(date) >= yearFrom) done.push({ date, category: item.category_id })
  }
  const count = (rows: typeof done) => sumInto(rows.map((r) => ({ date: r.date, value: 1 })), buckets)
  const base = { group: 'area' as const, unit: 'tasks', unitOne: 'task' }
  const out = [makeChart({ ...base, id: 'area:all', title: 'Tasks done', colour: null }, buckets, count(done), range)]
  const known = new Set<string>()
  const ordered = [...categories]
    .filter((c) => c.scope === 'life' && c.status !== 'suggested')
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
  for (const c of ordered) {
    known.add(c.id)
    const rows = done.filter((r) => r.category === c.id)
    if (rows.length === 0) continue
    out.push(makeChart({ ...base, id: `area:${c.id}`, title: c.name, colour: c.colour }, buckets, count(rows), range))
  }
  const loose = done.filter((r) => !r.category || !known.has(r.category))
  if (loose.length > 0 && loose.length < done.length) {
    out.push(makeChart({ ...base, id: 'area:none', title: 'Other', colour: null }, buckets, count(loose), range))
  }
  return out
}

/** Articles read and quotes saved. */
export function readingCharts(items: readonly ItemRow[], range: Range, today: DateOnly, timeZone: string): Chart[] {
  const buckets = rangeBuckets(range, today)
  const read: Point[] = []
  const quotes: Point[] = []
  for (const item of items) {
    if (item.kind === 'article' && item.status === 'read') {
      const date = doneDay(item, timeZone)
      if (date) read.push({ date, value: 1 })
    } else if (item.kind === 'quote') {
      const date = safeLocalDate(item.created_at, timeZone)
      if (date) quotes.push({ date, value: 1 })
    }
  }
  return [
    makeChart(
      { id: 'reading:articles', group: 'reading', title: 'Articles read', unit: 'articles', unitOne: 'article', colour: null },
      buckets,
      sumInto(read, buckets),
      range,
    ),
    makeChart(
      { id: 'reading:quotes', group: 'reading', title: 'Quotes saved', unit: 'quotes', unitOne: 'quote', colour: null },
      buckets,
      sumInto(quotes, buckets),
      range,
    ),
  ]
}

function safeLocalDate(instant: string, timeZone: string): DateOnly | null {
  try {
    return localDate(instant, timeZone)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// CSV export
// ---------------------------------------------------------------------------

export const CSV_COLUMNS = ['log', 'date', 'name', 'area', 'value', 'unit', 'source', 'status'] as const
type CsvRow = Record<(typeof CSV_COLUMNS)[number], string | number>

/**
 * One CSV cell. Text is quoted when it holds a comma, quote or line break, and text that a
 * spreadsheet would run as a formula (= + - @, tab, return) gets a leading apostrophe.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  let text = value
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export interface CsvInput {
  habits: readonly HabitRow[]
  habitLogs: readonly HabitLogRow[]
  items: readonly ItemRow[]
  categories: readonly CategoryRow[]
  gratitude: readonly Pick<GratitudeRow, 'local_date' | 'lines'>[]
  journal: readonly Pick<JournalRow, 'local_date' | 'form' | 'word_count'>[]
  timeZone: string
}

/**
 * Every log as CSV, oldest first: habit logs (meditation sessions, runs, ticks, rest days),
 * gratitude and journal days (counts only), finished items and saved quotes.
 */
export function logsCsv(input: CsvInput): string {
  const habitById = new Map(input.habits.map((h) => [h.id, h]))
  const areaById = new Map(input.categories.map((c) => [c.id, c.name]))
  const rows: CsvRow[] = []
  const empty = { name: '', area: '', unit: '', source: '', status: '' }

  for (const log of input.habitLogs) {
    const habit = habitById.get(log.habit_id)
    rows.push({
      ...empty,
      log: 'habit',
      date: log.local_date,
      name: habit?.name ?? 'Removed habit',
      value: Number(log.value),
      unit: habit?.unit ?? '',
      source: log.source,
    })
  }
  for (const g of input.gratitude) {
    rows.push({ ...empty, log: 'gratitude', date: g.local_date, value: g.lines.length, unit: 'lines' })
  }
  for (const j of input.journal) {
    rows.push({ ...empty, log: 'journal', date: j.local_date, name: FORM_LABELS[j.form] ?? j.form, value: j.word_count, unit: 'words' })
  }
  for (const item of input.items) {
    const area = item.category_id ? (areaById.get(item.category_id) ?? '') : ''
    const date = doneDay(item, input.timeZone)
    if (date) rows.push({ ...empty, log: 'done', date, name: item.title, area, value: 1, unit: item.kind, status: item.status })
    if (item.kind === 'quote') {
      const saved = safeLocalDate(item.created_at, input.timeZone)
      if (saved) rows.push({ ...empty, log: 'saved', date: saved, name: item.title, area, value: 1, unit: 'quote', status: item.status })
    }
  }

  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  const lines = [CSV_COLUMNS.join(','), ...rows.map((r) => CSV_COLUMNS.map((c) => csvCell(r[c])).join(','))]
  return `${lines.join('\r\n')}\r\n`
}

export const csvFileName = (today: DateOnly) => `kuteos-logs-${today}.csv`
