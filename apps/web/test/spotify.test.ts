import type { ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { booksKey, CACHE_MS, episodeMeta, listenBooks, MAX_BOOKS, readCache, readListen, writeCache } from '../src/lib/spotify.ts'

const book = (id: string, title: string, over: Partial<ItemRow> = {}): ItemRow =>
  ({
    id,
    kind: 'book',
    title,
    body: null,
    status: 'want',
    data: { author: 'Some Author' },
    created_at: `2026-12-0${id.length}T10:00:00Z`,
    ...over,
  }) as unknown as ItemRow

describe('which books go to Spotify', () => {
  it('takes books being read first, then wanted ones, newest first, never done ones or podcasts', () => {
    const items = [
      book('a', 'Wanted old', { created_at: '2026-01-01T00:00:00Z' }),
      book('b', 'Wanted new', { created_at: '2026-06-01T00:00:00Z' }),
      book('c', 'Reading', { status: 'reading' }),
      book('d', 'Finished', { status: 'done' }),
      book('e', 'A podcast', { data: { format: 'podcast' } }),
      { ...book('f', 'Not a book'), kind: 'task' } as ItemRow,
    ]
    expect(listenBooks(items).map((b) => b.title)).toEqual(['Reading', 'Wanted new', 'Wanted old'])
    expect(listenBooks(items)[0]).toEqual({ id: 'c', title: 'Reading', author: 'Some Author' })
    const many = Array.from({ length: 9 }, (_, i) => book(`id${i}`, `Book ${i}`))
    expect(listenBooks(many)).toHaveLength(MAX_BOOKS)
  })

  it('keys change with the books or interests asked about', () => {
    const one = listenBooks([book('a', 'Dune')])
    expect(booksKey(one)).toBe(booksKey(listenBooks([book('a', 'Dune', { body: 'notes' })])))
    expect(booksKey(one)).not.toBe(booksKey(listenBooks([book('a', 'Dune Messiah')])))
    expect(booksKey(one, 'stoicism')).not.toBe(booksKey(one, 'military psychology'))
    expect(booksKey(one, '  stoicism ')).toBe(booksKey(one, 'stoicism'))
  })
})

describe("reading the function's answer", () => {
  it('knows not set up and not connected', () => {
    expect(readListen({ configured: false, connected: false })).toEqual({ configured: false, connected: false })
    expect(readListen({ configured: true, connected: false })).toEqual({ configured: true, connected: false })
    expect(readListen(null)).toBeNull()
    expect(readListen({ error: 'x' })).toBeNull()
  })

  it('keeps only Spotify links and well-formed entries', () => {
    const out = readListen({
      configured: true,
      connected: true,
      books: [
        {
          id: 'a',
          audiobook: { name: 'Dune', by: 'Frank Herbert', url: 'https://open.spotify.com/audiobook/1', image: 'javascript:alert(1)' },
          episodes: [
            { name: 'On Dune', url: 'https://open.spotify.com/episode/2', minutes: 52.4, date: '2024-03-05' },
            { name: 'Elsewhere', url: 'https://evil.example/episode' },
          ],
        },
        { audiobook: null, episodes: [] },
      ],
      shows: [
        { id: 's', name: 'Philosophize This', url: 'https://open.spotify.com/show/s', topic: 'stoicism', about: 'Ideas.', image: 'https://i.scdn.co/x' },
        { id: 't', name: 'No topic', url: 'https://open.spotify.com/show/t' },
      ],
    })
    expect(out).toEqual({
      configured: true,
      connected: true,
      failed: 0,
      reason: null,
      books: [
        {
          id: 'a',
          audiobook: { name: 'Dune', by: 'Frank Herbert', url: 'https://open.spotify.com/audiobook/1', image: null },
          episodes: [{ name: 'On Dune', url: 'https://open.spotify.com/episode/2', image: null, minutes: 52, date: '2024-03-05' }],
        },
      ],
      shows: [{ id: 's', name: 'Philosophize This', url: 'https://open.spotify.com/show/s', topic: 'stoicism', about: 'Ideas.', image: 'https://i.scdn.co/x' }],
    })
  })

  it('counts the searches Spotify turned down', () => {
    const out = readListen({ configured: true, connected: true, books: [], shows: [], checked: { calls: 9, failed: { '403': 2, '429': 1, bad: 'x' }, reason: '403: Forbidden.' } })
    expect(out).toMatchObject({ connected: true, failed: 3, reason: '403: Forbidden.' })
  })

  it('describes episodes briefly', () => {
    const e = { name: 'x', url: 'u', image: null }
    expect(episodeMeta({ ...e, minutes: 52, date: '2024-03-05' })).toBe('52 min · Mar 2024')
    expect(episodeMeta({ ...e, minutes: 125, date: null })).toBe('2 h 5 min')
    expect(episodeMeta({ ...e, minutes: 60, date: '2023' })).toBe('1 h · 2023')
    expect(episodeMeta({ ...e, minutes: null, date: null })).toBe('')
  })
})

describe('the answer kept on the device', () => {
  const show = { id: 's', name: 'Show', url: 'https://open.spotify.com/show/s', topic: 't', about: null, image: null }
  const data = { configured: true as const, connected: true as const, books: [], shows: [show], failed: 0, reason: null }
  it('keeps only answers that found something without refused searches', () => {
    expect(readCache(writeCache('k', { ...data, shows: [] }, 1000), 'k', 2000)).toBeNull()
    expect(readCache(writeCache('k', { ...data, failed: 1 }, 1000), 'k', 2000)).toBeNull()
    expect(readCache(writeCache('k', data, 1000), 'k', 2000)).toEqual(data)
  })

  it('is used for the same books within half a day', () => {
    const raw = writeCache('k', data, 1000)
    expect(readCache(raw, 'k', 1000 + CACHE_MS - 1)).toEqual(data)
    expect(readCache(raw, 'k', 1000 + CACHE_MS + 1)).toBeNull()
    expect(readCache(raw, 'other', 2000)).toBeNull()
    expect(readCache('not json', 'k')).toBeNull()
    expect(readCache(null, 'k')).toBeNull()
    expect(readCache(writeCache('k', { configured: true, connected: false }, 1000), 'k', 2000)).toBeNull()
  })
})
