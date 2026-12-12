// Gratitude: the pure parts. The card keeps up to three short lines; past entries are read
// back grouped by week. Nothing here touches the network: entries are private.
import { weekStart, type DateOnly, type GratitudeRow } from '@kuteos/core'

export const MAX_LINES = 3
export const MAX_LINE_LENGTH = 280
/** The habit log source and the days of entries kept in memory. */
export const GRATITUDE_SOURCE = 'gratitude'
export const GRATITUDE_DAYS = 400

/** Trims, drops empty lines, cuts each to the limit and keeps the first three. */
export function cleanLines(raw: readonly string[]): string[] {
  const out: string[] = []
  for (const line of raw) {
    const text = line.replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_LENGTH).trim()
    if (text) out.push(text)
    if (out.length === MAX_LINES) break
  }
  return out
}

/** The three input boxes for an entry: its lines, padded with empty ones. */
export function inputsFor(entry: Pick<GratitudeRow, 'lines'> | null | undefined): string[] {
  const lines = entry?.lines ?? []
  return Array.from({ length: MAX_LINES }, (_, i) => lines[i] ?? '')
}

/** Whether saving would change nothing (same cleaned lines as the entry). */
export function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((l, i) => l === b[i])
}

export interface GratitudeWeek {
  /** The Monday of the week. */
  start: DateOnly
  /** Newest day first. */
  entries: GratitudeRow[]
}

/** Entries grouped by ISO week, newest week first and newest day first inside it. */
export function groupByWeek(entries: readonly GratitudeRow[]): GratitudeWeek[] {
  const sorted = [...entries].sort((a, b) => (a.local_date < b.local_date ? 1 : a.local_date > b.local_date ? -1 : 0))
  const weeks: GratitudeWeek[] = []
  for (const entry of sorted) {
    const start = weekStart(entry.local_date)
    const last = weeks[weeks.length - 1]
    if (last && last.start === start) last.entries.push(entry)
    else weeks.push({ start, entries: [entry] })
  }
  return weeks
}

/** "This week", "Last week", or "Week of 7 Dec" (the Monday), from the owner's `today`. */
export function weekLabel(start: DateOnly, today: DateOnly): string {
  const current = weekStart(today)
  if (start === current) return 'This week'
  const last = new Date(`${current}T12:00:00Z`)
  last.setUTCDate(last.getUTCDate() - 7)
  if (start === last.toISOString().slice(0, 10)) return 'Last week'
  const text = new Date(`${start}T12:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
  return `Week of ${text}`
}

/** One entry from before the last week, for Today now and then; null if there is none. */
export function pickOlder(entries: readonly GratitudeRow[], today: DateOnly, random: () => number = Math.random): GratitudeRow | null {
  const cutoff = weekStart(today)
  const older = entries.filter((e) => e.local_date < cutoff)
  if (!older.length) return null
  return older[Math.min(older.length - 1, Math.floor(random() * older.length))]
}

/** Entries as habit-log-like days, for the streak when the Gratitude habit is missing. */
export const entryDays = (entries: readonly Pick<GratitudeRow, 'local_date'>[]) =>
  entries.map((e) => ({ local_date: e.local_date, value: 1, source: GRATITUDE_SOURCE }))
