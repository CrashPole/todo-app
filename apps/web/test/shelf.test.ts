import type { ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  bookAuthor,
  bookFormat,
  bookStatus,
  bookUrl,
  creditLine,
  onShelf,
  parseBookLine,
  readPick,
  shelfCounts,
  shelfList,
  statusLabel,
} from '../src/lib/shelf.ts'

let n = 0
const book = (title: string, over: Partial<ItemRow> = {}): ItemRow => ({
  id: `b${++n}`,
  user_id: 'u',
  capture_id: null,
  kind: 'book',
  title,
  body: null,
  category_id: null,
  status: 'want',
  due_on: null,
  person: null,
  priority: 'normal',
  data: { format: 'book', author: null, url: null },
  reviewed: true,
  pinned: false,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  done_at: null,
  ...over,
})

describe('parseBookLine', () => {
  it('reads "Title — Author" with any dash, and "Title by Full Name"', () => {
    expect(parseBookLine('Dune — Frank Herbert')).toEqual({ title: 'Dune', author: 'Frank Herbert' })
    expect(parseBookLine('Dune – Frank Herbert')).toEqual({ title: 'Dune', author: 'Frank Herbert' })
    expect(parseBookLine('  Hardcore History - Dan Carlin ')).toEqual({ title: 'Hardcore History', author: 'Dan Carlin' })
    expect(parseBookLine('The Left Hand of Darkness by Ursula K. Le Guin')).toEqual({
      title: 'The Left Hand of Darkness',
      author: 'Ursula K. Le Guin',
    })
  })

  it('keeps titles that only look like they have an author', () => {
    expect(parseBookLine('Stand by Me')).toEqual({ title: 'Stand by Me', author: null })
    expect(parseBookLine('Spider-Man')).toEqual({ title: 'Spider-Man', author: null })
    expect(parseBookLine('')).toEqual({ title: '', author: null })
  })
})

describe('book fields', () => {
  it('falls back to a book that is wanted, and reads author and link safely', () => {
    expect(bookFormat(book('x', { data: { format: 'podcast' } }))).toBe('podcast')
    expect(bookFormat(book('x', { data: { format: 'film' } }))).toBe('book')
    expect(bookFormat(book('x', { data: {} }))).toBe('book')
    expect(bookStatus(book('x', { status: 'odd' }))).toBe('want')
    expect(bookStatus(book('x', { status: 'done' }))).toBe('done')
    expect(bookAuthor(book('x', { data: { author: '  Seneca ' } }))).toBe('Seneca')
    expect(bookUrl(book('x', { data: { url: 'javascript:alert(1)' } }))).toBeNull()
    expect(bookUrl(book('x', { data: { url: 'https://openlibrary.org/works/OL1W' } }))).toBe('https://openlibrary.org/works/OL1W')
  })

  it('says "by" for books and "with" for podcasts, and "Listening" for audio under way', () => {
    expect(creditLine('book', 'Frank Herbert')).toBe('by Frank Herbert')
    expect(creditLine('podcast', 'Dan Carlin')).toBe('with Dan Carlin')
    expect(creditLine('audiobook', null)).toBeNull()
    expect(statusLabel('reading', 'podcast')).toBe('Listening')
    expect(statusLabel('reading', 'audiobook')).toBe('Listening')
    expect(statusLabel('reading', 'book')).toBe('Reading')
    expect(statusLabel('done')).toBe('Done')
  })
})

describe('shelf lists', () => {
  const items: ItemRow[] = [
    book('Old want', { updated_at: '2026-11-01T00:00:00Z' }),
    book('New want', { updated_at: '2026-12-10T00:00:00Z' }),
    book('Podcast', { status: 'reading', data: { format: 'podcast' } }),
    book('Finished first', { status: 'done', done_at: '2026-10-01T00:00:00Z' }),
    book('Finished last', { status: 'done', done_at: '2026-12-01T00:00:00Z' }),
    { ...book('A quote'), kind: 'quote', status: 'saved' },
  ]

  it('groups by status, newest first, finished by when they were finished', () => {
    expect(shelfList(items, 'want').map((i) => i.title)).toEqual(['New want', 'Old want'])
    expect(shelfList(items, 'done').map((i) => i.title)).toEqual(['Finished last', 'Finished first'])
    expect(shelfList(items, 'reading', 'book')).toEqual([])
    expect(shelfList(items, 'reading', 'podcast').map((i) => i.title)).toEqual(['Podcast'])
    expect(shelfCounts(items)).toEqual({ want: 2, reading: 1, done: 2 })
  })

  it('knows a title is on the shelf whatever its case, accents or subtitle', () => {
    const shelf = [book('The Obstacle Is the Way: The Timeless Art'), book('Café Society')]
    expect(onShelf(shelf, 'obstacle is the way')).toBe(true)
    expect(onShelf(shelf, 'Cafe society')).toBe(true)
    expect(onShelf(shelf, 'Dune')).toBe(false)
    expect(onShelf(shelf, '  ')).toBe(false)
  })
})

describe('readPick', () => {
  const pick = {
    id: 'p1',
    week: '2026-12-07',
    format: 'book',
    title: 'Dune Messiah',
    creator: 'Frank Herbert',
    reason: 'You finished Dune; this is another by Frank Herbert.',
    source: 'openlibrary',
    url: 'https://openlibrary.org/works/OL893502W',
    cover_url: null,
  }

  it('reads a well-formed pick', () => {
    expect(readPick({ pick })).toEqual(pick)
    expect(readPick({ pick: { ...pick, cover_url: 'https://covers.openlibrary.org/b/id/1-M.jpg' } })?.cover_url).toBe(
      'https://covers.openlibrary.org/b/id/1-M.jpg',
    )
  })

  it('refuses anything without a real https link, a known format or a known source', () => {
    expect(readPick({ pick: null })).toBeNull()
    expect(readPick(null)).toBeNull()
    expect(readPick({ pick: { ...pick, url: 'http://openlibrary.org/x' } })).toBeNull()
    expect(readPick({ pick: { ...pick, url: 'javascript:alert(1)' } })).toBeNull()
    expect(readPick({ pick: { ...pick, format: 'film' } })).toBeNull()
    expect(readPick({ pick: { ...pick, source: 'made-up' } })).toBeNull()
    expect(readPick({ pick: { ...pick, title: ' ' } })).toBeNull()
    expect(readPick({ pick: { ...pick, cover_url: 'data:image/png;base64,x' } })?.cover_url).toBeNull()
  })
})

describe('finding it on Spotify', () => {
  it('searches for the title and creator, safely encoded', async () => {
    const { spotifySearchUrl } = await import('../src/lib/shelf.ts')
    expect(spotifySearchUrl('Thinking, Fast and Slow', 'Daniel Kahneman')).toBe(
      'https://open.spotify.com/search/Thinking%2C%20Fast%20and%20Slow%20Daniel%20Kahneman',
    )
    expect(spotifySearchUrl('  Hard   Fork ', null)).toBe('https://open.spotify.com/search/Hard%20Fork')
    expect(spotifySearchUrl('a/b?c#d', '')).toBe('https://open.spotify.com/search/a%2Fb%3Fc%23d')
  })
})
