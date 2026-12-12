import assert from 'node:assert/strict'
import type { LinkPreview } from '../../_shared/link-reader/types.ts'
import { CONTRACT } from '../contract.ts'
import { ProcessError } from '../errors.ts'
import { checkLength, type Deps, DUMP_LIMITS, processCapture, type SortRequest, type SortResult } from '../pipeline.ts'
import { parseSorterOutput } from '../result.ts'
import { loadSamples } from '../scripts/sample-context.ts'
import type { SorterOutput } from '../types.ts'
import { CAPTURE_ID, CATEGORIES, capture, FakeStore, itemRow, sequentialIds, sorterOutput, toWire } from './fakes.ts'

function setup(store: FakeStore, output: SorterOutput | Error = sorterOutput()) {
  const requests: SortRequest[] = []
  const deps: Deps = {
    store,
    contract: CONTRACT,
    dailyLimit: 20,
    timeZone: 'Europe/London',
    newId: sequentialIds('new'),
    now: () => new Date('2026-12-09T08:16:00.000Z'),
    sort: (request) => {
      requests.push(request)
      if (output instanceof Error) return Promise.reject(output)
      return Promise.resolve<SortResult>({ output, model: 'claude-opus-5-5', usage: {} })
    },
  }
  return { deps, requests }
}

const rejectsWith = async (promise: Promise<unknown>, code: string, status: number) => {
  await assert.rejects(promise, (e: unknown) => {
    assert.ok(e instanceof ProcessError, String(e))
    assert.equal(e.code, code)
    assert.equal(e.httpStatus, status)
    return true
  })
}

Deno.test('sorts a queued dump, saves items and links, and marks it done', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const { deps, requests } = setup(
    store,
    sorterOutput({ links: [{ from: 'n1', to: 'n2', reason: 'both tonight' }] }),
  )
  const result = await processCapture(deps, CAPTURE_ID)

  assert.equal(result.already_done, false)
  assert.equal(result.summary, 'You need to call your mum and buy milk.')
  assert.deepEqual(result.items.map((i) => [i.title, i.category_id, i.status, i.reviewed]), [
    ['Call mum', 'cat-others', 'open', false],
    ['Buy milk', 'cat-errands', 'open', false],
  ])
  assert.equal(result.links.length, 1)
  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'done')
  assert.equal(saved.summary, result.summary)
  assert.ok(saved.processed_at)

  assert.equal(requests.length, 1)
  assert.ok(requests[0].user.includes('call mum tonight, buy milk'))
  assert.ok(requests[0].user.includes("Today's date is 2026-12-09"))
})

Deno.test('a dump that is already done returns its items without calling the sorter', async () => {
  const store = new FakeStore({
    capture: capture({ status: 'done', summary: 'Done before.' }),
    categories: CATEGORIES,
    items: [itemRow({ id: 'old-1', title: 'Call mum', capture_id: CAPTURE_ID })],
  })
  const { deps, requests } = setup(store)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.already_done, true)
  assert.equal(result.summary, 'Done before.')
  assert.deepEqual(result.items.map((i) => i.id), ['old-1'])
  assert.equal(requests.length, 0)
  assert.ok(!store.calls.includes('claimCapture'))
})

Deno.test('a dump being sorted elsewhere is reported busy and left alone', async () => {
  const store = new FakeStore({
    capture: capture({ status: 'sorting', updated_at: '2026-12-09T08:15:30.000Z' }),
    categories: CATEGORIES,
  })
  const { deps, requests } = setup(store)
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'busy', 409)
  assert.equal(requests.length, 0)
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'sorting')
})

Deno.test('a dump stuck in sorting for too long is claimed again', async () => {
  const store = new FakeStore({
    capture: capture({ status: 'sorting', updated_at: '2026-12-09T07:00:00.000Z' }),
    categories: CATEGORIES,
  })
  const { deps } = setup(store)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.items.length, 2)
})

Deno.test('a missing dump (or another user\'s, hidden by RLS) is not found', async () => {
  const { deps } = setup(new FakeStore({ categories: CATEGORIES }))
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'not_found', 404)
})

Deno.test('a sorter failure marks the dump failed with a readable error and saves nothing', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const { deps } = setup(store, new ProcessError('The sorter is busy right now (rate limit).', 502, 'sorter_failed'))
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'sorter_failed', 502)
  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'failed')
  assert.equal(saved.error, 'The sorter is busy right now (rate limit).')
  assert.deepEqual(store.items, [])
})

Deno.test('an unexpected error is wrapped in a readable message', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const { deps } = setup(store, new Error('socket hang up'))
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'internal', 500)
  assert.equal(
    store.captures.get(CAPTURE_ID)!.error,
    'Something went wrong while sorting this dump: socket hang up',
  )
})

Deno.test('a save failure marks the dump failed, and a retry replaces the leftovers', async () => {
  const store = new FakeStore({
    capture: capture(),
    categories: CATEGORIES,
    items: [itemRow({ id: 'kept', title: 'Accepted earlier', capture_id: CAPTURE_ID, reviewed: true })],
  })
  store.failOn = 'insertLinks'
  const { deps } = setup(store, sorterOutput({ links: [{ from: 'n1', to: 'n2', reason: 'r' }] }))
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'save_failed', 500)
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'failed')
  assert.match(store.captures.get(CAPTURE_ID)!.error!, /saving the items failed: insertLinks exploded/)
  assert.equal(store.items.length, 3, 'items from the failed attempt are still there')

  store.failOn = null
  const retry = await processCapture(deps, CAPTURE_ID)
  assert.equal(retry.items.length, 2)
  assert.deepEqual(
    store.items.map((i) => i.title).sort(),
    ['Accepted earlier', 'Buy milk', 'Call mum'],
    'unreviewed leftovers replaced, accepted item kept',
  )
})

Deno.test('the first dump creates the default categories', async () => {
  const store = new FakeStore({ capture: capture() })
  const { deps, requests } = setup(store)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.deepEqual(
    store.categories.map((c) => [c.name, c.status]),
    CONTRACT.defaultCategories.map((c) => [c.name, 'active']),
  )
  assert.ok(requests[0].user.includes('- "For others":'))
  assert.ok(result.items.every((i) => i.category_id !== null))
})

Deno.test('new categories from the sorter are returned with the result', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const output = sorterOutput({
    items: [{ ...sorterOutput().items[0], category: 'Running' }],
    new_categories: [{ name: 'Running', scope: 'life', reason: 'Training for a 10k' }],
  })
  const { deps } = setup(store, output)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.deepEqual(result.new_categories.map((c) => [c.name, c.status]), [['Running', 'suggested']])
  assert.equal(result.items[0].category_id, result.new_categories[0].id)
})

Deno.test('existing open items are offered for linking; done ones and this dump\'s are not', async () => {
  const store = new FakeStore({
    capture: capture(),
    categories: CATEGORIES,
    items: [
      itemRow({ id: 'open-1', title: 'Send Q4 numbers to Hannah' }),
      itemRow({ id: 'done-1', title: 'Pay electricity bill', status: 'done' }),
      itemRow({ id: 'mine-1', title: 'From this dump', capture_id: CAPTURE_ID, reviewed: true }),
    ],
  })
  const { deps, requests } = setup(
    store,
    sorterOutput({
      links: [
        { from: 'n1', to: 'open-1', reason: 'known' },
        { from: 'n2', to: 'done-1', reason: 'not shown, so dropped' },
      ],
    }),
  )
  const result = await processCapture(deps, CAPTURE_ID)
  assert.ok(requests[0].user.includes('id open-1'))
  assert.ok(!requests[0].user.includes('done-1'))
  assert.ok(!requests[0].user.includes('mine-1'))
  assert.deepEqual(result.links.map((l) => l.to_item), ['open-1'])
})

Deno.test('voice dumps without a transcript fail clearly until phase 2', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'voice', raw_text: null, audio_path: 'user/clip.webm' }),
    categories: CATEGORIES,
  })
  const { deps, requests } = setup(store)
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'not_supported', 422)
  assert.equal(requests.length, 0)
  assert.match(store.captures.get(CAPTURE_ID)!.error!, /Voice dumps can't be sorted yet/)
})

Deno.test('the transcribe hook feeds voice dumps into the sorter', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'voice', raw_text: null, audio_path: 'user/clip.webm' }),
    categories: CATEGORIES,
  })
  const { deps, requests } = setup(store)
  deps.transcribe = () => Promise.resolve('um call mum tonight and uh buy milk')
  await processCapture(deps, CAPTURE_ID)
  assert.ok(requests[0].user.includes('<dump source="voice">\num call mum tonight'))
})

Deno.test('a link dump with no text still sorts, with the link in the prompt', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'link', raw_text: null, url: 'https://www.instagram.com/p/abc/' }),
    categories: CATEGORIES,
  })
  const { deps, requests } = setup(store)
  await processCapture(deps, CAPTURE_ID)
  assert.ok(requests[0].user.includes('Shared link: https://www.instagram.com/p/abc/'))
})

Deno.test('a link dump reads the page into the prompt and returns suggested reading categories', async () => {
  const url = 'https://example.substack.com/p/small-tools'
  const store = new FakeStore({
    capture: capture({ source: 'link', raw_text: null, url }),
    categories: CATEGORIES,
  })
  const output = sorterOutput({
    summary: 'You saved an article on durable personal software.',
    items: [
      {
        ref: 'n1',
        kind: 'article',
        title: 'Why small tools last',
        body: 'An essay on durable personal software.',
        category: 'Tech & AI',
        due_on: null,
        person: null,
        priority: 'normal',
        data: { url, site: 'Substack', author: 'Jane Doe' },
      },
    ],
    new_categories: [{ name: 'Tech & AI', scope: 'reading', reason: 'First article on technology' }],
  })
  const { deps, requests } = setup(store, output)
  const readUrls: string[] = []
  const page: LinkPreview = {
    url,
    finalUrl: url,
    status: 'read',
    reason: null,
    title: 'Why small tools last',
    description: 'Notes on durable personal software.',
    image: null,
    site: 'Substack',
    author: 'Jane Doe',
    publishedAt: null,
    text: 'Longer article text here.',
    job: null,
  }
  deps.readLink = (u) => {
    readUrls.push(u)
    return Promise.resolve(page)
  }

  const result = await processCapture(deps, CAPTURE_ID)
  assert.deepEqual(readUrls, [url])
  assert.deepEqual(store.relatedTexts, ['Why small tools last\nNotes on durable personal software.'])
  assert.ok(requests[0].user.includes('<page>\nTitle: Why small tools last'))
  assert.ok(requests[0].user.includes('Longer article text here.'))
  assert.deepEqual(
    result.new_categories.map((c) => [c.name, c.scope, c.status]),
    [['Tech & AI', 'reading', 'suggested']],
  )
  assert.equal(result.items[0].kind, 'article')
  assert.equal(result.items[0].category_id, result.new_categories[0].id)
})

Deno.test('a link dump still sorts when reading the page throws or is unavailable', async () => {
  const url = 'https://www.instagram.com/p/blocked/'
  const store = new FakeStore({
    capture: capture({ source: 'link', raw_text: 'cool design idea', url }),
    categories: CATEGORIES,
  })
  const { deps, requests } = setup(store)
  deps.readLink = () => Promise.reject(new Error('network exploded'))

  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.status, 'done')
  assert.ok(requests[0].user.includes(`Shared link: ${url}`))
  assert.ok(!requests[0].user.includes('<page>'))
})

Deno.test('a plain text dump does not call readLink', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const { deps } = setup(store)
  let called = false
  deps.readLink = () => {
    called = true
    return Promise.reject(new Error('should not be called'))
  }
  await processCapture(deps, CAPTURE_ID)
  assert.equal(called, false)
})

Deno.test('past the daily limit a dump stays queued with a plain note, and the sorter is not called', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  store.sortsToday = 20
  const { deps, requests } = setup(store)
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'daily_limit', 429)
  assert.equal(requests.length, 0)
  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'queued')
  assert.match(saved.error!, /today's limit of 20 sorts.*saved.*tomorrow/)

  store.sortsToday = 0 // the next day
  assert.equal((await processCapture(deps, CAPTURE_ID)).status, 'done')
  assert.equal(store.captures.get(CAPTURE_ID)!.error, null)
})

Deno.test('a recording that failed sorts once its words are typed in', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'voice', raw_text: null, audio_path: 'user/clip.webm' }),
    categories: CATEGORIES,
  })
  await rejectsWith(processCapture(setup(store).deps, CAPTURE_ID), 'not_supported', 422)
  // What the app saves when the user types what was said.
  const failed = store.captures.get(CAPTURE_ID)!
  store.captures.set(CAPTURE_ID, { ...failed, transcript: 'call mum tonight', status: 'queued', error: null })
  const { deps, requests } = setup(store)
  const result = await processCapture(deps, CAPTURE_ID)
  assert.equal(result.status, 'done')
  assert.ok(requests[0].user.includes('<dump source="voice">\ncall mum tonight'))
})

Deno.test('failed attempts use up the daily limit; a dump already sorted does not', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  await assert.rejects(processCapture(setup(store, new Error('down')).deps, CAPTURE_ID))
  assert.equal(store.sortsToday, 1)
  const { deps } = setup(store)
  await processCapture(deps, CAPTURE_ID)
  await processCapture(deps, CAPTURE_ID)
  assert.equal(store.sortsToday, 2)
})

Deno.test('a recording with no words does not use up the daily limit', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'voice', raw_text: null, audio_path: 'user/clip.webm' }),
    categories: CATEGORIES,
  })
  await rejectsWith(processCapture(setup(store).deps, CAPTURE_ID), 'not_supported', 422)
  assert.equal(store.sortsToday, 0)
})

Deno.test('if the limit cannot be checked, the sorter is not called', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  store.failOn = 'takeSortSlot'
  const { deps, requests } = setup(store)
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'internal', 500)
  assert.equal(requests.length, 0)
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'failed')
})

Deno.test('related items come first in the prompt, once each, and can be linked to', async () => {
  const store = new FakeStore({
    capture: capture(),
    categories: CATEGORIES,
    items: [itemRow({ id: 'recent-1', title: 'Recent' }), itemRow({ id: 'both-1', title: 'Recent and related' })],
  })
  store.related = [
    { id: 'old-1', kind: 'idea', title: 'Old but related', category_id: null },
    { id: 'both-1', kind: 'task', title: 'Recent and related', category_id: null },
  ]
  const { deps, requests } = setup(store, sorterOutput({ links: [{ from: 'n1', to: 'old-1', reason: 'same idea' }] }))
  const result = await processCapture(deps, CAPTURE_ID)
  const ids = [...requests[0].user.matchAll(/- id (\S+):/g)].map((m) => m[1])
  assert.deepEqual(ids, ['old-1', 'both-1', 'recent-1'])
  assert.deepEqual(result.links.map((l) => l.to_item), ['old-1'])
  assert.deepEqual(store.relatedTexts, ['call mum tonight, buy milk'])
})

Deno.test('a dump still sorts when related items cannot be found', async () => {
  const store = new FakeStore({ capture: capture(), categories: CATEGORIES })
  store.failOn = 'relatedItems'
  const result = await processCapture(setup(store).deps, CAPTURE_ID)
  assert.equal(result.status, 'done')
  assert.equal(result.items.length, 2)
})

Deno.test('a bare link with no page behind it is not searched for related items', async () => {
  const store = new FakeStore({
    capture: capture({ source: 'link', raw_text: null, url: 'https://example.com/a' }),
    categories: CATEGORIES,
  })
  await processCapture(setup(store).deps, CAPTURE_ID)
  assert.deepEqual(store.relatedTexts, [])
})

Deno.test('a pasted to-do list keeps ticked items as done, with done_at set', async () => {
  const [paste] = await loadSamples(['11-old-tasks-paste'])
  const store = new FakeStore({ capture: capture({ raw_text: paste.text }), categories: CATEGORIES })
  const base = sorterOutput().items[1]
  // Read back the way a real answer is, so leftover markers are cleaned up.
  const answer = sorterOutput({
    items: [
      { ...base, ref: 'n1', title: '[ ] Fix website contact form' },
      { ...base, ref: 'n2', title: 'Pay electricity bill', done: true },
      { ...base, ref: 'n3', title: '[x] Get bike serviced' },
    ],
  })
  const { deps } = setup(store, parseSorterOutput(JSON.stringify(toWire(answer)), CONTRACT))
  const result = await processCapture(deps, CAPTURE_ID)
  assert.deepEqual(result.items.map((i) => [i.title, i.status, i.done_at]), [
    ['Fix website contact form', 'open', null],
    ['Pay electricity bill', 'done', '2026-12-09T08:16:00.000Z'],
    ['Get bike serviced', 'done', '2026-12-09T08:16:00.000Z'],
  ])
})

Deno.test('a paste too long for one sort fails before using a sort, and says to split it', async () => {
  const list = Array.from({ length: DUMP_LIMITS.lines + 1 }, (_, i) => `[ ] Old task ${i + 1}`).join('\n')
  const store = new FakeStore({ capture: capture({ raw_text: list }), categories: CATEGORIES })
  const { deps, requests } = setup(store)
  await rejectsWith(processCapture(deps, CAPTURE_ID), 'bad_request', 422)
  assert.equal(requests.length, 0)
  assert.equal(store.sortsToday, 0)
  assert.ok(!store.calls.includes('takeSortSlot'))
  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'failed')
  assert.match(saved.error!, /too long to sort in one go \(151 lines; one sort takes up to 150\)/)
  assert.match(saved.error!, /no sort was used: split the list into a few smaller dumps/)
  assert.equal(saved.raw_text, list)

  // Long by characters alone, too.
  assert.throws(
    () => checkLength({ source: 'text', text: 'x'.repeat(DUMP_LIMITS.chars + 1), url: null }),
    /\(20,001 characters; one sort takes up to 20,000\)/,
  )
})

Deno.test('every sample dump is short enough to sort in one go', async () => {
  for (const sample of await loadSamples()) {
    checkLength({ source: 'text', text: sample.text, url: null })
  }
  // Exactly at the limit is still fine.
  checkLength({ source: 'text', text: Array(DUMP_LIMITS.lines).fill('a task').join('\n'), url: null })
})
