// Spotify on the Shelf: what the `spotify` function answers, checked, and which books to ask about.
// Only the titles and authors of books on the shelf (and the interests in Settings, read by the
// function) go to Spotify; journal, gratitude and everything else stay in Kuteos.

import type { ItemRow } from '@kuteos/core'
import { bookAuthor, bookFormat, bookStatus } from './shelf.ts'

export const MAX_BOOKS = 6
// v2: answers kept before long interests were searched by key words found nothing; start afresh.
export const CACHE_KEY = 'kuteos.spotify.listen.v2'
export const CACHE_MS = 12 * 3600_000

export interface ListenAudiobook {
  name: string
  by: string | null
  url: string
  image: string | null
}

export interface ListenEpisode {
  name: string
  url: string
  image: string | null
  date: string | null
  minutes: number | null
}

export interface ListenShow {
  id: string
  name: string
  about: string | null
  url: string
  image: string | null
  topic: string
}

export interface ListenBook {
  id: string
  audiobook: ListenAudiobook | null
  episodes: ListenEpisode[]
}

export type Listen =
  | { configured: false; connected: false }
  | { configured: true; connected: false }
  | { configured: true; connected: true; books: ListenBook[]; shows: ListenShow[]; failed: number; reason: string | null }

export interface BookQuery {
  id: string
  title: string
  author: string | null
}

/** Books worth looking up: printed books and audiobooks you're on or want, reading first, newest first. */
export function listenBooks(items: readonly ItemRow[]): BookQuery[] {
  const rank = (i: ItemRow) => (bookStatus(i) === 'reading' ? 0 : 1)
  return items
    .filter((i) => i.kind === 'book' && bookStatus(i) !== 'done' && bookFormat(i) !== 'podcast' && i.title.trim())
    .sort((a, b) => rank(a) - rank(b) || b.created_at.localeCompare(a.created_at))
    .slice(0, MAX_BOOKS)
    .map((i) => ({ id: i.id, title: i.title.trim(), author: bookAuthor(i) }))
}

/** One string that changes when the books or interests asked about change. */
export const booksKey = (books: readonly BookQuery[], interests = '') => {
  const base = books.map((b) => `${b.id}:${b.title}:${b.author ?? ''}`).join('|')
  const topic = interests.trim()
  return topic ? `${base}::${topic}` : base
}

type Raw = Record<string, unknown>
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const spotifyUrl = (v: unknown) => {
  const u = text(v)
  return u && /^https:\/\/open\.spotify\.com\/\S+$/.test(u) ? u : null
}
const imageUrl = (v: unknown) => {
  const u = text(v)
  return u && /^https:\/\/\S+$/.test(u) ? u : null
}
const objects = (v: unknown): Raw[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Raw[]) : [])

function readAudiobook(v: unknown): ListenAudiobook | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Raw
  const name = text(a.name)
  const url = spotifyUrl(a.url)
  return name && url ? { name, by: text(a.by), url, image: imageUrl(a.image) } : null
}

function readEpisode(e: Raw): ListenEpisode | null {
  const name = text(e.name)
  const url = spotifyUrl(e.url)
  if (!name || !url) return null
  const minutes = typeof e.minutes === 'number' && Number.isFinite(e.minutes) && e.minutes > 0 ? Math.round(e.minutes) : null
  const date = text(e.date)
  return { name, url, image: imageUrl(e.image), date: date && /^\d{4}(-\d{2}){0,2}$/.test(date) ? date : null, minutes }
}

function readShow(s: Raw): ListenShow | null {
  const id = text(s.id)
  const name = text(s.name)
  const url = spotifyUrl(s.url)
  const topic = text(s.topic)
  return id && name && url && topic ? { id, name, url, topic, about: text(s.about), image: imageUrl(s.image) } : null
}

/** The function's answer, or null when it isn't one. */
export function readListen(value: unknown): Listen | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Raw
  if (v.configured === false) return { configured: false, connected: false }
  if (v.connected === false) return { configured: true, connected: false }
  if (v.connected !== true) return null
  const books = objects(v.books).flatMap((b): ListenBook[] => {
    const id = text(b.id)
    if (!id) return []
    return [{ id, audiobook: readAudiobook(b.audiobook), episodes: objects(b.episodes).map(readEpisode).filter((e): e is ListenEpisode => !!e) }]
  })
  const shows = objects(v.shows).map(readShow).filter((s): s is ListenShow => !!s)
  // Searches Spotify turned down (rate limits, a lapsed Premium): said on the card.
  const counts = (v.checked as { failed?: unknown } | undefined)?.failed
  // (A kept answer carries the total as `failed`.)
  const failed =
    typeof v.failed === 'number' && v.failed >= 0
      ? v.failed
      : counts && typeof counts === 'object'
      ? Object.values(counts as Record<string, unknown>).reduce<number>((n, c) => n + (typeof c === 'number' && c > 0 ? c : 0), 0)
      : 0
  const said = (v.checked as { reason?: unknown } | undefined)?.reason ?? v.reason
  const reason = typeof said === 'string' && said.trim() ? said.trim().slice(0, 200) : null
  return { configured: true, connected: true, books, shows, failed, reason }
}

/** Episode details for a line: "52 min · Mar 2024". */
export function episodeMeta(e: ListenEpisode): string {
  const parts: string[] = []
  if (e.minutes) parts.push(e.minutes >= 60 ? `${Math.floor(e.minutes / 60)} h ${e.minutes % 60 ? `${e.minutes % 60} min` : ''}`.trim() : `${e.minutes} min`)
  if (e.date) {
    const [y, m] = e.date.split('-')
    parts.push(m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1] ?? ''} ${y}`.trim() : y)
  }
  return parts.join(' · ')
}

interface Cached {
  key: string
  at: number
  data: Listen
}

/** The last answer for these books, if it is recent. */
export function readCache(raw: string | null, key: string, now = Date.now()): Listen | null {
  if (!raw) return null
  try {
    const c = JSON.parse(raw) as Cached
    if (c.key !== key || typeof c.at !== 'number' || now - c.at > CACHE_MS || now < c.at) return null
    const data = readListen(c.data)
    return data?.connected && worthKeeping(data) ? data : null
  } catch {
    return null
  }
}

/** An answer that found something and had no refused searches; an empty one is asked again next time. */
export function worthKeeping(data: Listen): boolean {
  if (!data.connected) return false
  const found = data.shows.length > 0 || data.books.some((b) => b.audiobook || b.episodes.length > 0)
  return found && data.failed === 0
}

export const writeCache = (key: string, data: Listen, now = Date.now()) => JSON.stringify({ key, at: now, data } satisfies Cached)
