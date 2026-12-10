import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { SupabaseStore } from '../store.ts'
import { CAPTURE_ID, USER_ID } from './fakes.ts'

/** A SupabaseStore whose HTTP calls are recorded and answered with `reply`. */
function recordingStore(reply: unknown = []) {
  const requests: { method: string; url: URL; body: unknown; headers: Headers }[] = []
  const fetch = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    requests.push({
      method: request.method,
      url: new URL(request.url),
      body: request.body ? await request.json() : null,
      headers: request.headers,
    })
    return new Response(JSON.stringify(reply), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  const db = createClient('https://example.supabase.co', 'anon-key', {
    global: { fetch, headers: { Authorization: 'Bearer user-token' } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  return { store: new SupabaseStore(db, USER_ID), requests }
}

Deno.test('claiming a capture is one conditional update, sent with the user token', async () => {
  const { store, requests } = recordingStore(null)
  await store.claimCapture(CAPTURE_ID, '2026-12-09T08:06:00.000Z')
  const [req] = requests
  assert.equal(req.method, 'PATCH')
  assert.equal(req.url.pathname, '/rest/v1/captures')
  assert.equal(req.url.searchParams.get('id'), `eq.${CAPTURE_ID}`)
  assert.equal(
    req.url.searchParams.get('or'),
    '(status.in.(queued,failed),and(status.in.(sorting,transcribing),updated_at.lt."2026-12-09T08:06:00.000Z"))',
  )
  assert.deepEqual(req.body, { status: 'sorting', error: null })
  assert.equal(req.headers.get('Authorization'), 'Bearer user-token')
})

Deno.test('open items leave out finished statuses and this capture', async () => {
  const { store, requests } = recordingStore([])
  await store.recentOpenItems(30, ['done', 'dropped', 'archived'], CAPTURE_ID)
  const params = requests[0].url.searchParams
  assert.equal(params.get('select'), 'id,kind,title,category_id')
  assert.equal(params.get('or'), `(capture_id.is.null,capture_id.neq.${CAPTURE_ID})`)
  assert.equal(params.get('status'), 'not.in.(done,dropped,archived)')
  assert.equal(params.get('order'), 'created_at.desc')
  assert.equal(params.get('limit'), '30')
})

Deno.test('items are inserted without the embedding and come back in the sorter order', async () => {
  const rows = [
    { id: 'b', title: 'Second' },
    { id: 'a', title: 'First' },
  ]
  const { store, requests } = recordingStore([rows[1], rows[0]])
  // deno-lint-ignore no-explicit-any
  const saved = await store.insertItems(rows as any)
  assert.deepEqual(saved.map((r) => r.id), ['b', 'a'])
  assert.equal(requests[0].method, 'POST')
  assert.ok(!requests[0].url.searchParams.get('select')!.includes('embedding'))
})

Deno.test('a sort slot is taken in the database, as the user', async () => {
  const { store, requests } = recordingStore(true)
  assert.equal(await store.takeSortSlot(20), true)
  assert.equal(requests[0].method, 'POST')
  assert.equal(requests[0].url.pathname, '/rest/v1/rpc/take_sort_slot')
  assert.deepEqual(requests[0].body, { daily_limit: 20 })
  assert.equal(requests[0].headers.get('Authorization'), 'Bearer user-token')
  assert.equal(await recordingStore(false).store.takeSortSlot(20), false)
})
