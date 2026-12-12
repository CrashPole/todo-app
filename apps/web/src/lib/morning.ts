// Morning picks and encouragement for Today (E1): the article of the day from the reading
// list, the encouragement line made from the owner's real numbers and their own quotes,
// and "This week in numbers". Pure: no Supabase or React in here.
//
// Privacy: only counts go in. Gratitude lines and journal text are never read here; the
// gratitude and journal habits are counted by their logs (days), like every other habit.
import {
  addDays,
  dayNumber,
  habitStreak,
  localDate,
  logsFor,
  monthKey,
  totalBetween,
  weekStart,
  type DateOnly,
  type HabitLogRow,
  type HabitRow,
  type ItemRow,
  type RoutinePart,
} from '@kuteos/core'
import { readingStatus } from './logic.ts'
import { doneDay, formatNumber, measuresValue, sumInto, type Bucket } from './numbers.ts'
import { isArchivedQuote, isQuote, quoteCredit, quoteText, SHORT_QUOTE_CHARS } from './quotes.ts'

// ---------------------------------------------------------------------------
// A number fixed by the day and an id
// ---------------------------------------------------------------------------

/** FNV-1a of a string, as an unsigned 32-bit number. */
function hashText(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * A number in [0, 1) fixed by the day and the id. Picking the lowest of these is stable:
 * adding or removing another item never changes the pick unless that item wins.
 */
export function dayScore(day: DateOnly, id: string): number {
  // murmur3's finaliser spreads the hash of "day:id" evenly over 32 bits.
  let h = hashText(`${dayNumber(day)}:${id}`)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function lowestOf<T>(list: readonly T[], score: (x: T) => number): T | null {
  let best: T | null = null
  let bestScore = Infinity
  for (const x of list) {
    const s = score(x)
    if (s < bestScore) {
      best = x
      bestScore = s
    }
  }
  return best
}

const safeLocalDate = (instant: string, timeZone: string): DateOnly | null => {
  try {
    return localDate(instant, timeZone)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Article of the day
// ---------------------------------------------------------------------------

type ArticleLike = Pick<ItemRow, 'id' | 'kind' | 'status' | 'created_at'>

/**
 * The article of the day for `today` (the owner's local date): one unread article from the
 * reading list, the same on every device all day. An article saved today joins tomorrow,
 * unless nothing older is unread. Marking the pick read moves on to the next one; reading
 * or saving any other article leaves the pick alone.
 */
export function articleOfTheDay<T extends ArticleLike>(items: readonly T[], today: DateOnly, timeZone: string): T | null {
  const unread = items.filter((i) => i.kind === 'article' && readingStatus(i) === 'unread')
  if (!unread.length) return null
  const end = dayNumber(today)
  const older = unread.filter((i) => {
    const saved = safeLocalDate(i.created_at, timeZone)
    return !saved || dayNumber(saved) < end
  })
  return lowestOf(older.length ? older : unread, (i) => dayScore(today, i.id))
}

// ---------------------------------------------------------------------------
// This week in numbers
// ---------------------------------------------------------------------------

export interface WeekNumbers {
  /** Monday of this week, and today. */
  from: DateOnly
  to: DateOnly
  tasksDone: number
  minutesMeditated: number
  /** Null when there is no Run habit, or it isn't measured in km. */
  kmRun: number | null
  articlesRead: number
}

/** Monday to today as one bucket, for numbers.ts' sums. */
export function weekBucket(today: DateOnly): Bucket {
  return { from: weekStart(today), to: today, label: 'Week', long: 'This week' }
}

const habitByKey = (habits: readonly HabitRow[], key: string) => habits.find((h) => h.key === key && !h.archived_at)

/** This week so far (Monday to today): tasks done, minutes meditated, km run, articles read. */
export function weekNumbers(
  items: readonly ItemRow[],
  habits: readonly HabitRow[],
  logs: readonly HabitLogRow[],
  today: DateOnly,
  timeZone: string,
): WeekNumbers {
  const bucket = weekBucket(today)
  const buckets = [bucket]
  const tasks: { date: DateOnly; value: number }[] = []
  const reads: { date: DateOnly; value: number }[] = []
  for (const item of items) {
    const date = doneDay(item, timeZone)
    if (!date) continue
    if (item.kind === 'task' && item.status === 'done') tasks.push({ date, value: 1 })
    else if (item.kind === 'article' && item.status === 'read') reads.push({ date, value: 1 })
  }
  const habitSum = (habit: HabitRow | undefined) =>
    habit
      ? sumInto(
          logsFor(habit.id, logs)
            .filter((l) => l.source !== 'rest')
            .map((l) => ({ date: l.local_date, value: l.value })),
          buckets,
        )[0]!
      : 0
  const meditate = habitByKey(habits, 'meditate')
  const run = habitByKey(habits, 'run')
  const runsKm = run && measuresValue(run) && run.unit?.trim().toLowerCase() === 'km'
  return {
    from: bucket.from,
    to: bucket.to,
    tasksDone: sumInto(tasks, buckets)[0]!,
    minutesMeditated: Math.round(habitSum(meditate)),
    kmRun: runsKm ? habitSum(run) : null,
    articlesRead: sumInto(reads, buckets)[0]!,
  }
}

export interface WeekCell {
  label: string
  value: string
}

/** The cells of the week card. Km only when there is a Run habit in km. */
export function weekCells(week: WeekNumbers): WeekCell[] {
  return [
    { label: week.tasksDone === 1 ? 'Task done' : 'Tasks done', value: formatNumber(week.tasksDone) },
    { label: 'Meditated', value: `${formatNumber(week.minutesMeditated)} min` },
    ...(week.kmRun !== null ? [{ label: 'Run', value: `${formatNumber(week.kmRun)} km` }] : []),
    { label: week.articlesRead === 1 ? 'Article read' : 'Articles read', value: formatNumber(week.articlesRead) },
  ]
}

// ---------------------------------------------------------------------------
// Encouragement
// ---------------------------------------------------------------------------

/** What a fact is about, for tests and for picking. */
export type FactKind = 'record' | 'streak' | 'routine' | 'minutes' | 'tasks' | 'run' | 'comeback'

export interface Fact {
  kind: FactKind
  /** The sentence, plain and specific. */
  text: string
  /** Higher is stronger; a record beats everything. */
  weight: number
}

/** "meditation", "gratitude": how a built-in reads inside a sentence. */
const STREAK_NOUN: Partial<Record<string, string>> = {
  meditate: 'meditation',
  gratitude: 'gratitude',
  journal: 'journalling',
  read: 'reading',
  run: 'running',
}

const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`

const MONTH_NAMES = [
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

export interface EncouragementInput {
  items: readonly ItemRow[]
  habits: readonly HabitRow[]
  logs: readonly HabitLogRow[]
  today: DateOnly
  timeZone: string
  /** How far today's routine has got, from @kuteos/core dayProgress. */
  progress: { part: RoutinePart; done: number; total: number }
}

/** The shortest streak worth saying out loud. */
export const MIN_STREAK = 2

/**
 * Every true, specific thing worth saying today, from the owner's numbers: streaks (and
 * records), a routine finished, minutes meditated this month, tasks done and km run this
 * week, and a kind nudge when a long streak has lapsed.
 */
export function encouragementFacts(input: EncouragementInput): Fact[] {
  const { items, habits, logs, today, timeZone, progress } = input
  const facts: Fact[] = []

  for (const habit of habits) {
    if (habit.archived_at) continue
    const own = logsFor(habit.id, logs)
    const streak = habitStreak(habit, own, today)
    const noun = (habit.key && STREAK_NOUN[habit.key]) || habit.name
    const unit = habit.cadence === 'weekly' ? 'week' : 'day'
    if (streak.current >= MIN_STREAK) {
      const lead = `${plural(streak.current, unit)} of ${noun} in a row`
      const record = streak.current >= streak.longest && streak.current >= 3
      facts.push(
        record
          ? { kind: 'record', text: `${lead}, your longest yet.`, weight: 4 + streak.current / 1000 }
          : { kind: 'streak', text: `${lead}.`, weight: 2 + streak.current / 1000 },
      )
    } else if (streak.current === 0 && streak.longest >= 5 && habit.key && habit.key !== 'run') {
      facts.push({
        kind: 'comeback',
        text: `Your longest stretch of ${noun} is ${plural(streak.longest, unit)}. Today can be day one again.`,
        weight: 0.5,
      })
    }
  }

  if (progress.part !== 'day' && progress.total >= 2 && progress.done === progress.total) {
    facts.push({ kind: 'routine', text: `All ${progress.total} ${progress.part} practices done.`, weight: 3 })
  }

  const meditate = habitByKey(habits, 'meditate')
  if (meditate) {
    const month = monthKey(today)
    const minutes = Math.round(totalBetween(logsFor(meditate.id, logs), `${month}-01`, today).value)
    if (minutes >= 10) {
      const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1]
      facts.push({ kind: 'minutes', text: `${plural(minutes, 'minute')} of meditation so far in ${name}.`, weight: 1 })
    }
  }

  const week = weekNumbers(items, habits, logs, today, timeZone)
  if (week.tasksDone >= 3) {
    facts.push({ kind: 'tasks', text: `${plural(week.tasksDone, 'task')} done this week.`, weight: 1 })
  }
  if (week.kmRun !== null && week.kmRun > 0) {
    facts.push({ kind: 'run', text: `${formatNumber(week.kmRun)} km run this week.`, weight: 1 })
  }

  return facts
}

export interface Encouragement {
  text: string
  /** One of the owner's own short quotes, or null. */
  quote: { id: string; text: string; credit: string | null } | null
}

/**
 * The encouragement line for today: the strongest fact (a record first), and otherwise one
 * of the strongest kind picked by the day so it changes from day to day; with a second,
 * different fact when there is one. Then one of the owner's own short quotes, never the
 * quote of the day. Null when there is nothing true to say yet: no generic praise.
 */
export function encouragement(
  input: EncouragementInput,
  quoteOfTheDayId: string | null = null,
): Encouragement | null {
  const facts = encouragementFacts(input)
  if (!facts.length) return null
  const top = Math.floor(Math.max(...facts.map((f) => f.weight)))
  const strongest = facts.filter((f) => Math.floor(f.weight) === top)
  const first = lowestOf(strongest, (f) => dayScore(input.today, f.text))!
  const rest = facts.filter((f) => f !== first && f.kind !== first.kind && f.kind !== 'comeback')
  const second = first.kind === 'comeback' ? null : lowestOf(rest, (f) => dayScore(addDays(input.today, 1), f.text))
  const text = second ? `${first.text} ${second.text}` : first.text

  const quotes = input.items.filter(
    (i) => isQuote(i) && !isArchivedQuote(i) && i.id !== quoteOfTheDayId && quoteText(i).length <= SHORT_QUOTE_CHARS,
  )
  const pick = lowestOf(quotes, (q) => dayScore(input.today, q.id))
  return {
    text,
    quote: pick ? { id: pick.id, text: quoteText(pick), credit: quoteCredit(pick) } : null,
  }
}
