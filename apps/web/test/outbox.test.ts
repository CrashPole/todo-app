import type { CaptureRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  errorMessage,
  flushEntries,
  isConnectionError,
  isDuplicate,
  outboxLabel,
  retryDelay,
  summarize,
  waitingLabel,
  type OutboxEntry,
} from '../src/lib/outbox.ts'

function entry(over: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    client_id: 'c1',
    user_id: 'u',
    source: 'text',
    text: 'buy milk',
    created_at: '2026-12-09T10:00:00.000Z',
    attempts: 0,
    ...over,
  }
}

const row = (e: OutboxEntry) => ({ id: `capture-${e.client_id}`, client_id: e.client_id }) as unknown as CaptureRow

/** A fake outbox store that records what flushEntries does. */
function fakeDeps(fail: Record<string, unknown> = {}) {
  const uploaded: string[] = []
  const removed: string[] = []
  const saved: OutboxEntry[] = []
  return {
    uploaded,
    removed,
    saved,
    deps: {
      upload: async (e: OutboxEntry) => {
        uploaded.push(e.client_id)
        if (e.client_id in fail) throw fail[e.client_id]
        return row(e)
      },
      remove: async (id: string) => {
        removed.push(id)
      },
      save: async (e: OutboxEntry) => {
        saved.push(e)
      },
    },
  }
}

describe('flushEntries', () => {
  it('uploads oldest first and removes each uploaded dump', async () => {
    const f = fakeDeps()
    const result = await flushEntries(
      [entry({ client_id: 'b', created_at: '2026-12-09T11:00:00Z' }), entry({ client_id: 'a', created_at: '2026-12-09T09:00:00Z' })],
      f.deps,
    )
    expect(f.uploaded).toEqual(['a', 'b'])
    expect(f.removed).toEqual(['a', 'b'])
    expect(result).toMatchObject({ failed: 0, offline: false })
    expect(result.uploaded.map((c) => c.client_id)).toEqual(['a', 'b'])
  })

  it('keeps a failed dump with its attempt count and error, and carries on', async () => {
    const f = fakeDeps({ a: { code: '22P02', message: 'invalid input' } })
    const result = await flushEntries(
      [entry({ client_id: 'a', attempts: 2 }), entry({ client_id: 'b', created_at: '2026-12-09T12:00:00Z' })],
      f.deps,
    )
    expect(f.uploaded).toEqual(['a', 'b'])
    expect(f.removed).toEqual(['b'])
    expect(f.saved).toEqual([expect.objectContaining({ client_id: 'a', attempts: 3, last_error: 'invalid input' })])
    expect(result).toMatchObject({ failed: 1, offline: false })
  })

  it('stops at the first connection error', async () => {
    const f = fakeDeps({ a: new TypeError('Failed to fetch') })
    const result = await flushEntries(
      [entry({ client_id: 'a' }), entry({ client_id: 'b', created_at: '2026-12-09T12:00:00Z' })],
      f.deps,
    )
    expect(f.uploaded).toEqual(['a'])
    expect(f.removed).toEqual([])
    expect(result).toMatchObject({ failed: 1, offline: true })
  })
})

describe('outbox helpers', () => {
  it('recognises the unique client_id violation', () => {
    expect(isDuplicate({ code: '23505', message: 'duplicate key' })).toBe(true)
    expect(isDuplicate({ code: '42501' })).toBe(false)
    expect(isDuplicate(null)).toBe(false)
  })

  it('tells connection errors from others', () => {
    expect(isConnectionError(new TypeError('Failed to fetch'), true)).toBe(true)
    expect(isConnectionError({ message: 'TypeError: Load failed' }, true)).toBe(true)
    expect(isConnectionError({ message: 'NetworkError when attempting to fetch resource.' }, true)).toBe(true)
    expect(isConnectionError({ message: 'new row violates row-level security policy' }, true)).toBe(false)
    expect(isConnectionError({ message: 'anything' }, false)).toBe(true)
  })

  it('backs off between retries, up to 10 minutes', () => {
    expect(retryDelay(0)).toBe(30_000)
    expect(retryDelay(1)).toBe(30_000)
    expect(retryDelay(2)).toBe(60_000)
    expect(retryDelay(3)).toBe(120_000)
    expect(retryDelay(20)).toBe(600_000)
  })

  it('summarises an entry without its audio', () => {
    const audio = new Blob(['x'])
    expect(summarize(entry({ source: 'voice', text: '  call mum  ', audio, last_error: 'offline' }))).toEqual({
      client_id: 'c1',
      source: 'voice',
      preview: 'call mum',
      photos: 0,
      created_at: '2026-12-09T10:00:00.000Z',
      attempts: 0,
      last_error: 'offline',
    })
  })

  it('summarises a link entry, falling back to its url when text is blank', () => {
    expect(summarize(entry({ source: 'link', text: '', url: 'https://example.com/post' }))).toMatchObject({
      source: 'link',
      preview: 'https://example.com/post',
    })
  })

  it('summarises a photo entry without its photos, counting them', () => {
    const photos = [new Blob(['a'], { type: 'image/jpeg' }), new Blob(['b'], { type: 'image/jpeg' })]
    const summary = summarize(entry({ source: 'photo', text: '', photos, capture_id: 'cap' }))
    expect(summary).toMatchObject({ source: 'photo', preview: '', photos: 2 })
    expect(summary).not.toHaveProperty('capture_id')
    expect(JSON.stringify(summary)).not.toContain('Blob')
  })

  it('names a waiting dump by its words, or by what it holds', () => {
    const label = (over: Partial<OutboxEntry>) => outboxLabel(summarize(entry(over)))
    expect(label({ source: 'photo', text: 'shopping list', photos: [new Blob(['a'])] })).toBe('shopping list')
    expect(label({ source: 'photo', text: '', photos: [new Blob(['a'])] })).toBe('Photo dump')
    expect(label({ source: 'photo', text: ' ', photos: [new Blob(['a']), new Blob(['b']), new Blob(['c'])] })).toBe(
      'Photo dump · 3 photos',
    )
    expect(label({ source: 'voice', text: '', audio: new Blob(['x']) })).toBe('Voice dump')
    expect(label({ source: 'share', text: '', url: null })).toBe('Link dump')
    expect(label({ source: 'text', text: '' })).toBe('Dump')
  })

  it('keeps a photo dump, photos and capture id included, when its upload fails offline', async () => {
    const photos = [new Blob(['a'], { type: 'image/jpeg' })]
    const waiting = entry({ client_id: 'p1', source: 'photo', text: '', photos, capture_id: 'cap-1' })
    const { deps, saved, removed } = fakeDeps({ p1: new TypeError('Failed to fetch') })
    const result = await flushEntries([waiting], deps)
    expect(result).toMatchObject({ failed: 1, offline: true })
    expect(removed).toEqual([])
    expect(saved).toHaveLength(1)
    // The retry uploads the same photos to the same paths.
    expect(saved[0]).toMatchObject({ client_id: 'p1', capture_id: 'cap-1', attempts: 1, last_error: 'Failed to fetch' })
    expect(saved[0].photos).toBe(photos)
  })

  it('uploads a waiting photo dump on reconnect and clears it from the outbox', async () => {
    const waiting = entry({ client_id: 'p2', source: 'photo', text: '', photos: [new Blob(['a'])], capture_id: 'cap-2' })
    const { deps, uploaded, removed } = fakeDeps()
    const result = await flushEntries([waiting], deps)
    expect(uploaded).toEqual(['p2'])
    expect(removed).toEqual(['p2'])
    expect(result.uploaded).toHaveLength(1)
  })

  it('labels the waiting count and reads error messages', () => {
    expect(waitingLabel(1)).toBe('1 dump waiting to upload')
    expect(waitingLabel(3)).toBe('3 dumps waiting to upload')
    expect(errorMessage('plain')).toBe('plain')
    expect(errorMessage({})).toBe('Unknown error')
  })
})
