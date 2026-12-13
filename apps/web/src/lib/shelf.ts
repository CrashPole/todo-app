// Pure helpers for the Shelf: books, podcasts and audiobooks (items of kind `book`), the quick
// add line, and the suggestion of the week as the shelf-suggest Edge Function returns it.
// No Supabase or React in here.
import { BOOK_FORMATS, type BookFormat, type ItemRow } from '@kuteos/core'

export type ShelfStatus = 'want' | 'reading' | 'done'

export const SHELF_STATUSES: readonly ShelfStatus[] = ['want', 'reading', 'done']

export const STATUS_LABELS: Record<ShelfStatus, string> = {
  want: 'Want',
  reading: 'Reading',
  done: 'Done',
}

export const FORMAT_LABELS: Record<BookFormat, string> = {
  book: 'Book',
  podcast: 'Podcast',
  audiobook: 'Audiobook',
}

export { BOOK_FORMATS }
export type { BookFormat }

export const isBook = (item: Pick<ItemRow, 'kind'>) => item.kind === 'book'

export function bookFormat(item: Pick<ItemRow, 'data'>): BookFormat {
  const f = item.data?.format
  return f === 'podcast' || f === 'audiobook' ? f : 'book'
}

export function bookStatus(item: Pick<ItemRow, 'status'>): ShelfStatus {
  return item.status === 'reading' || item.status === 'done' ? item.status : 'want'
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

export const bookAuthor = (item: Pick<ItemRow, 'data'>) => text(item.data?.author)

export function bookUrl(item: Pick<ItemRow, 'data'>): string | null {
  const url = text(item.data?.url)
  return url && /^https?:\/\//i.test(url) ? url : null
}

/** "by Frank Herbert", "with Dan Carlin" for a podcast; null when no one is given. */
export function creditLine(format: BookFormat, author: string | null): string | null {
  if (!author) return null
  return format === 'podcast' ? `with ${author}` : `by ${author}`
}

/** What "now" means for a status on the page: "Listening" for podcasts and audiobooks. */
export function statusLabel(status: ShelfStatus, format?: BookFormat): string {
  if (status === 'reading' && (format === 'podcast' || format === 'audiobook')) return 'Listening'
  return STATUS_LABELS[status]
}

/**
 * Reads a quick-add line: "Dune — Frank Herbert", "Dune by Frank Herbert" or "Dune - Frank
 * Herbert" give a title and an author; anything else is just the title.
 */
export function parseBookLine(line: string): { title: string; author: string | null } {
  const t = line.replace(/\s+/g, ' ').trim()
  const dash = /^(.+?)\s+[—–-]\s+(.+)$/.exec(t)
  // "by" only before what looks like a full name, so "Stand by Me" stays a title.
  const by = /^(.+)\s+by\s+(\p{Lu}[\p{L}.'-]*(?:\s+\p{Lu}[\p{L}.'-]*){1,3})$/u.exec(t)
  const match = dash ?? by
  if (match && match[1].trim() && match[2].trim()) return { title: match[1].trim(), author: match[2].trim() }
  return { title: t, author: null }
}

const byNewest = (a: ItemRow, b: ItemRow) => (b.updated_at || b.created_at).localeCompare(a.updated_at || a.created_at)

/** The shelf under one status, optionally one format; finished ones by when they were finished. */
export function shelfList(items: readonly ItemRow[], status: ShelfStatus, format: BookFormat | 'all' = 'all'): ItemRow[] {
  const list = items.filter(
    (i) => isBook(i) && bookStatus(i) === status && (format === 'all' || bookFormat(i) === format),
  )
  if (status === 'done') return list.sort((a, b) => (b.done_at ?? b.created_at).localeCompare(a.done_at ?? a.created_at))
  return list.sort(byNewest)
}

export function shelfCounts(items: readonly ItemRow[]): Record<ShelfStatus, number> {
  const counts: Record<ShelfStatus, number> = { want: 0, reading: 0, done: 0 }
  for (const i of items) if (isBook(i)) counts[bookStatus(i)]++
  return counts
}

/** Is this title already on the shelf (ignoring case, accents and punctuation)? */
export function onShelf(items: readonly ItemRow[], title: string): boolean {
  const key = normal(title)
  return Boolean(key) && items.some((i) => isBook(i) && normal(i.title) === key)
}

const normal = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[:(]/)[0]
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '')

// ---------------------------------------------------------------------------
// The suggestion of the week
// ---------------------------------------------------------------------------

export interface ShelfPick {
  id: string
  week: string
  format: BookFormat
  title: string
  creator: string | null
  reason: string
  source: 'openlibrary' | 'itunes'
  url: string
  cover_url: string | null
}

export const SOURCE_LABELS: Record<ShelfPick['source'], string> = {
  openlibrary: 'Open Library',
  itunes: 'Apple Podcasts',
}

const https = (v: unknown): v is string => typeof v === 'string' && /^https:\/\/\S+$/.test(v)

/** The function's answer as a pick, or null when it is missing or not well formed. */
export function readPick(value: unknown): ShelfPick | null {
  const p = (value as { pick?: unknown } | null)?.pick as Record<string, unknown> | null | undefined
  if (!p || typeof p !== 'object') return null
  if (typeof p.id !== 'string' || typeof p.week !== 'string') return null
  if (!(BOOK_FORMATS as readonly unknown[]).includes(p.format)) return null
  if (typeof p.title !== 'string' || !p.title.trim() || typeof p.reason !== 'string') return null
  if (p.source !== 'openlibrary' && p.source !== 'itunes') return null
  if (!https(p.url)) return null
  return {
    id: p.id,
    week: p.week,
    format: p.format as BookFormat,
    title: p.title,
    creator: text(p.creator),
    reason: p.reason,
    source: p.source,
    url: p.url,
    cover_url: https(p.cover_url) ? p.cover_url : null,
  }
}

/**
 * A Spotify search for a book, podcast or audiobook by its title and creator. It opens the
 * Spotify app where it is installed, and the web player elsewhere. Nothing is sent to Spotify
 * until the owner taps it.
 */
export function spotifySearchUrl(title: string, creator: string | null = null): string {
  const q = [title, creator]
    .filter((s): s is string => !!s && !!s.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
  return `https://open.spotify.com/search/${encodeURIComponent(q)}`
}
