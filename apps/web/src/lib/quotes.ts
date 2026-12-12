// Pure helpers for quotes: reading a pasted "text — Author" line, splitting a quote into an
// item's title and body, and picking the quote of the day. No Supabase or React in here.
import { addDays, dayNumber, localDate, type DateOnly, type ItemRow } from '@kuteos/core'

export interface ParsedQuote {
  text: string
  author: string | null
  source: string | null
}

/** Opening and closing quotation marks that may wrap a pasted quote. */
const QUOTE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['"', '"'],
  ['“', '”'],
  ['„', '“'],
  ['«', '»'],
  ['‘', '’'],
  ["'", "'"],
]

const clean = (s: string | null | undefined): string | null => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim()
  return t ? t : null
}

/** Removes one pair of quotation marks around the whole text, if there is one. */
export function unquote(text: string): string {
  const t = text.trim()
  for (const [open, close] of QUOTE_PAIRS) {
    if (t.length > open.length + close.length && t.startsWith(open) && t.endsWith(close)) {
      return t.slice(open.length, t.length - close.length).trim()
    }
  }
  return t
}

const stripMarks = (s: string) => s.replace(/^[*_"“”'‘’«»]+|[*_"“”'‘’«»]+$/g, '').trim()

/** "Seneca, Letters from a Stoic" or "Seneca (Letters)" → author and source. */
function splitAttribution(raw: string): { author: string | null; source: string | null } {
  const text = raw.trim().replace(/[.;]$/, '')
  const paren = /^(.*?)\s*\(([^()]+)\)$/.exec(text)
  if (paren && paren[1].trim()) return { author: clean(stripMarks(paren[1])), source: clean(stripMarks(paren[2])) }
  const comma = text.indexOf(',')
  if (comma > 0) {
    return { author: clean(stripMarks(text.slice(0, comma))), source: clean(stripMarks(text.slice(comma + 1))) }
  }
  return { author: clean(stripMarks(text)), source: null }
}

/**
 * Does this look like an attribution rather than more of the quote? Short, on one line,
 * starting with a capital letter (a name), and not a sentence of its own.
 */
function looksLikeAttribution(s: string): boolean {
  const t = s.trim()
  if (!t || t.length > 100 || /\n/.test(t)) return false
  if (!/^[\p{Lu}\d*_"“'‘«]/u.test(t)) return false
  const beforeSource = t.split(/[,(]/)[0]
  return beforeSource.trim().split(/\s+/).length <= 6
}

// A dash before the attribution: an em dash, en dash, horizontal bar or "--" anywhere, a
// tilde, or a plain hyphen with a space or a new line before it (so "well-known" never splits).
const SEPARATOR = /\s*[—–―]\s*|\s*--\s*|\s+~\s*|\s+-\s+|\n-\s*/gu

/**
 * Reads a pasted quote. Understands "text — Author", "text - Author, Source",
 * "“text” Author", the attribution on its own line, and plain text with no author.
 * The words of the quote itself are kept exactly, only the outer quotation marks go.
 */
export function parseQuote(raw: string): ParsedQuote {
  const input = raw.replace(/\r\n?/g, '\n').trim()
  if (!input) return { text: '', author: null, source: null }

  // The last dash that is followed by something name-like is the attribution.
  const dashes = [...input.matchAll(SEPARATOR)].filter((m) => m.index > 0)
  for (const dash of dashes.reverse()) {
    const after = input.slice(dash.index + dash[0].length)
    if (!looksLikeAttribution(after)) continue
    const text = unquote(input.slice(0, dash.index))
    if (text) return { text, ...splitAttribution(after) }
  }

  // "“The obstacle is the way” Marcus Aurelius": a closing mark, then a short name.
  for (const [open, close] of QUOTE_PAIRS) {
    if (!input.startsWith(open)) continue
    const end = input.lastIndexOf(close)
    if (end <= open.length) continue
    const after = input.slice(end + close.length).trim()
    if (after && looksLikeAttribution(after)) {
      const text = input.slice(open.length, end).trim()
      if (text) return { text, ...splitAttribution(after) }
    }
  }

  return { text: unquote(input), author: null, source: null }
}

/** Up to this many words (and characters), a quote is its own title. */
export const SHORT_QUOTE_WORDS = 15
export const SHORT_QUOTE_CHARS = 120
const TITLE_WORDS = 8

/**
 * How a quote is stored on an item: a short one is the title with no body; a longer one
 * keeps its full words in the body and its first few words, with "…", as the title. The
 * sorter is asked to do the same.
 */
export function quoteFields(text: string): { title: string; body: string | null } {
  const t = text.trim()
  const words = t.split(/\s+/)
  if (words.length <= SHORT_QUOTE_WORDS && t.length <= SHORT_QUOTE_CHARS) return { title: t, body: null }
  let title = words.slice(0, TITLE_WORDS).join(' ')
  if (title.length > SHORT_QUOTE_CHARS) title = title.slice(0, SHORT_QUOTE_CHARS).trimEnd()
  return { title: `${title.replace(/[\s,.;:!?…-]+$/, '')}…`, body: t }
}

/** The full words of a quote item: the body when there is one, the title otherwise. */
export function quoteText(item: Pick<ItemRow, 'title' | 'body'>): string {
  return item.body?.trim() || item.title
}

const textField = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** "Seneca · Letters from a Stoic", or null when neither is known. */
export function quoteCredit(item: Pick<ItemRow, 'data'>): string | null {
  const parts = [textField(item.data?.author), textField(item.data?.source)].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

export const isFavourite = (item: Pick<ItemRow, 'data'>) => item.data?.favourite === true

export const isQuote = (item: Pick<ItemRow, 'kind'>) => item.kind === 'quote'

export const isArchivedQuote = (item: Pick<ItemRow, 'status'>) => item.status === 'archived'

/** Saved quotes first, favourites at the top, newest first within each. */
export function sortQuotes<T extends Pick<ItemRow, 'data' | 'created_at' | 'id'>>(quotes: readonly T[]): T[] {
  return [...quotes].sort(
    (a, b) =>
      Number(isFavourite(b)) - Number(isFavourite(a)) ||
      b.created_at.localeCompare(a.created_at) ||
      a.id.localeCompare(b.id),
  )
}

// ---------------------------------------------------------------------------
// Quote of the day
// ---------------------------------------------------------------------------

/** A favourite is this many times as likely to be picked. */
export const FAVOURITE_WEIGHT = 3
/** How many days back the picks are replayed to know what was shown recently. */
export const QUOTE_LOOKBACK_DAYS = 21

/** A number in [0, 1) that depends only on the day (mulberry32 of the day number). */
export function dayRandom(day: number): number {
  let t = (day * 0x9e3779b1 + 0x6d2b79f5) | 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

type QuoteLike = Pick<ItemRow, 'id' | 'kind' | 'status' | 'data' | 'created_at'>

/**
 * The quote of the day for `today` (the owner's local date), from their saved quotes.
 *
 * It needs no table: every device has the same quotes, so it replays the last
 * QUOTE_LOOKBACK_DAYS days of picks from the same rules and gets the same answer. Each day
 * a quote is drawn by a random number fixed by the date, weighted so favourites come up
 * FAVOURITE_WEIGHT times as often and a quote shown recently is much less likely until
 * about as many days have passed as there are quotes. A quote added today joins from
 * tomorrow, so today's pick doesn't change under the owner (unless it's the only one).
 */
export function quoteOfTheDay<T extends QuoteLike>(
  items: readonly T[],
  today: DateOnly,
  timeZone: string,
  lookback = QUOTE_LOOKBACK_DAYS,
): T | null {
  const all = items
    .filter((i) => isQuote(i) && !isArchivedQuote(i))
    .map((item) => ({ item, from: dayNumber(localDate(item.created_at, timeZone)) + 1 }))
    .sort((a, b) => (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0))
  if (!all.length) return null

  const end = dayNumber(today)
  const lastShown = new Map<string, number>()
  let pick: T | null = null
  for (let day = dayNumber(addDays(today, -lookback)); day <= end; day++) {
    let pool = all.filter((q) => q.from <= day)
    if (!pool.length && day === end) pool = all
    if (!pool.length) continue
    const cooldown = Math.min(lookback, pool.length)
    const weights = pool.map(({ item }) => {
      const last = lastShown.get(item.id)
      const rest = last === undefined ? 1 : Math.min(1, (day - last) / cooldown) ** 2
      return (isFavourite(item) ? FAVOURITE_WEIGHT : 1) * rest
    })
    const total = weights.reduce((a, b) => a + b, 0)
    let r = dayRandom(day) * total
    let index = pool.length - 1
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i]
      if (r < 0) {
        index = i
        break
      }
    }
    pick = pool[index].item
    lastShown.set(pick.id, day)
  }
  return pick
}
