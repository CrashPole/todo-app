import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import {
  DIMENSIONS,
  embedPending,
  embedText,
  type EmbeddingStore,
  gteSmall,
  itemText,
  type PendingItem,
  SupabaseEmbeddingStore,
} from '../embed.ts'

const item = (id: string, body: string | null = null): PendingItem => ({
  id,
  title: `Title ${id}`,
  body,
  updated_at: '2026-12-10T10:00:00.123456+00:00',
})
const vector = () => Array.from({ length: DIMENSIONS }, () => 0.5)

class FakeEmbeddingStore implements EmbeddingStore {
  saved = new Map<string, number[]>()
  /** Items edited while being embedded. */
  changed = new Set<string>()
  constructor(private readonly items: PendingItem[]) {}
  pending(limit: number) {
    const left = this.items.filter((i) => !this.saved.has(i.id))
    return Promise.resolve({ items: left.slice(0, limit), total: left.length })
  }
  save(i: PendingItem, embedding: number[]) {
    if (this.changed.has(i.id)) return Promise.resolve(false)
    this.saved.set(i.id, embedding)
    return Promise.resolve(true)
  }
}

Deno.test('an item is embedded from its title and body, cut to what the model reads', () => {
  assert.equal(itemText(item('a')), 'Title a')
  assert.equal(itemText(item('a', ' Some notes ')), 'Title a\nSome notes')
  assert.equal(itemText(item('a', 'x'.repeat(5000))).length, 2000)
})

Deno.test('items are embedded a batch at a time until none are left', async () => {
  const store = new FakeEmbeddingStore([item('a'), item('b'), item('c')])
  const texts: string[] = []
  const embed = (text: string) => {
    texts.push(text)
    return Promise.resolve(vector())
  }
  assert.deepEqual(await embedPending(store, embed, 2), { embedded: 2, remaining: 1 })
  assert.deepEqual(await embedPending(store, embed, 2), { embedded: 1, remaining: 0 })
  assert.deepEqual(await embedPending(store, embed, 2), { embedded: 0, remaining: 0 })
  assert.deepEqual(texts, ['Title a', 'Title b', 'Title c'])
})

Deno.test('an item edited meanwhile is left for the next run', async () => {
  const store = new FakeEmbeddingStore([item('a'), item('b')])
  store.changed.add('a')
  assert.deepEqual(await embedPending(store, () => Promise.resolve(vector())), { embedded: 1, remaining: 1 })
})

Deno.test('an answer of the wrong shape is not saved', async () => {
  for (const bad of [[], [1, 2, 3], [...vector().slice(1), NaN]]) {
    const store = new FakeEmbeddingStore([item('a')])
    await assert.rejects(embedPending(store, () => Promise.resolve(bad)), /wrong shape/)
    assert.equal(store.saved.size, 0)
  }
})

Deno.test('the database is asked as the user, and only unchanged items are written', async () => {
  const requests: { method: string; url: URL; body: unknown; auth: string | null }[] = []
  const db = createClient('https://example.supabase.co', 'anon-key', {
    global: {
      headers: { Authorization: 'Bearer user-token' },
      fetch: async (input: string | URL | Request, init?: RequestInit) => {
        const request = new Request(input, init)
        const method = request.method
        requests.push({
          method,
          url: new URL(request.url),
          body: request.body ? await request.json() : null,
          auth: request.headers.get('Authorization'),
        })
        const reply = method === 'GET' ? [item('a')] : [{ id: 'a' }]
        return new Response(JSON.stringify(reply), {
          headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/7' },
        })
      },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const store = new SupabaseEmbeddingStore(db)
  assert.deepEqual(await embedPending(store, () => Promise.resolve(vector()), 1), { embedded: 1, remaining: 6 })

  const [read, write] = requests
  assert.equal(read.url.searchParams.get('embedding'), 'is.null')
  assert.equal(read.url.searchParams.get('limit'), '1')
  assert.equal(write.method, 'PATCH')
  assert.equal(write.url.searchParams.get('id'), 'eq.a')
  assert.equal(write.url.searchParams.get('updated_at'), `eq.${item('a').updated_at}`)
  assert.deepEqual(write.body, { embedding: JSON.stringify(vector()) })
  assert.ok(requests.every((r) => r.auth === 'Bearer user-token'))
})

Deno.test('the built-in model is loaded once and asked for one normalised vector', async () => {
  await assert.rejects(gteSmall('x'), /only available in an Edge Function/)
  const calls: unknown[] = []
  let loaded = 0
  const globals = globalThis as { Supabase?: unknown }
  globals.Supabase = {
    ai: {
      Session: class {
        constructor(model: string) {
          loaded++
          assert.equal(model, 'gte-small')
        }
        run(text: string, options: unknown) {
          calls.push([text, options])
          return Promise.resolve(new Float32Array(DIMENSIONS))
        }
      },
    },
  }
  try {
    assert.equal((await gteSmall('one')).length, DIMENSIONS)
    await gteSmall('two')
  } finally {
    delete globals.Supabase
  }
  assert.equal(loaded, 1)
  assert.deepEqual(calls[0], ['one', { mean_pool: true, normalize: true }])
})

Deno.test('a piece of text is cut to what the model reads, and a wrong-shaped answer is refused', async () => {
  let seen = ''
  const embed = (text: string) => {
    seen = text
    return Promise.resolve(vector())
  }
  assert.equal((await embedText(embed, ` ${'x'.repeat(5000)}`)).length, DIMENSIONS)
  assert.equal(seen.length, 2000)
  await assert.rejects(embedText(() => Promise.resolve([1]), 'a'), /wrong shape/)
})
