import type { CaptureRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  errorMessage,
  flushEntries,
  isConnectionError,
  isDuplicate,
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

  it('labels the waiting count and reads error messages', () => {
    expect(waitingLabel(1)).toBe('1 dump waiting to upload')
    expect(waitingLabel(3)).toBe('3 dumps waiting to upload')
    expect(errorMessage('plain')).toBe('plain')
    expect(errorMessage({})).toBe('Unknown error')
  })
})
