import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { type PlanInput, planSave } from '../plan.ts'
import type { SorterItem, SorterOutput } from '../types.ts'
import { CAPTURE_ID, CATEGORIES, category, sequentialIds, sorterOutput, USER_ID } from './fakes.ts'

const item = (extra: Partial<SorterItem>): SorterItem => ({ ...sorterOutput().items[0], ...extra })

const plan = (output: SorterOutput, extra: Partial<PlanInput> = {}) =>
  planSave(
    {
      output,
      userId: USER_ID,
      captureId: CAPTURE_ID,
      categories: CATEGORIES,
      knownItemIds: new Set(),
      newId: sequentialIds(),
      ...extra,
    },
    CONTRACT,
  )

Deno.test('items become rows: first status of their kind, unreviewed, data as returned', () => {
  const result = plan(
    sorterOutput({
      items: [
        item({ ref: 'n1', kind: 'task' }),
        item({ ref: 'n2', kind: 'idea', title: 'Tutor admin tool', category: 'Business ideas', data: { next_step: 'Talk to 5 tutors' } }),
        item({ ref: 'n3', kind: 'job', title: 'ML engineer at Fernbank', category: 'Work', data: { url: 'https://x.test/j', company: 'Fernbank', role: 'ML engineer', location: 'remote', salary: null } }),
        item({ ref: 'n4', kind: 'note', title: 'Focus time works', category: 'Work', data: {} }),
      ],
    }),
  )
  assert.deepEqual(
    plan(sorterOutput()).items[0],
    {
      id: 'id-1',
      user_id: USER_ID,
      capture_id: CAPTURE_ID,
      kind: 'task',
      title: 'Call mum',
      body: null,
      category_id: 'cat-others',
      status: 'open',
      due_on: '2026-12-09',
      person: 'Mum',
      priority: 'normal',
      data: { effort: 'quick', recurring: null, url: null },
      reviewed: false,
      done_at: null,
    },
  )
  assert.deepEqual(result.items.map((i) => [i.kind, i.status]), [
    ['task', 'open'],
    ['idea', 'new'],
    ['job', 'saved'],
    ['note', 'open'],
  ])
  assert.deepEqual(result.items[1].data, { next_step: 'Talk to 5 tutors' })
  assert.deepEqual(result.refToId, { n1: 'id-1', n2: 'id-2', n3: 'id-3', n4: 'id-4' })
  assert.deepEqual(result.newCategories, [])
})

Deno.test('category names match case- and space-insensitively', () => {
  const result = plan(sorterOutput({ items: [item({ category: 'for  AYSEGUL ' })] }))
  assert.equal(result.items[0].category_id, 'cat-aysegul')
  assert.deepEqual(result.newCategories, [])
})

Deno.test('new_categories are created as suggested and items are filed under them', () => {
  const result = plan(
    sorterOutput({
      items: [
        item({ ref: 'n1', category: 'House move' }),
        item({ ref: 'n2', kind: 'article', title: 'Boring business playbook', category: 'Tech & business', data: { url: 'https://q.substack.com/p/x', site: 'Substack', author: null } }),
      ],
      new_categories: [
        { name: 'House move', scope: 'life', reason: 'Moving in spring' },
        { name: 'Tech & business', scope: 'reading', reason: 'No reading categories yet' },
      ],
    }),
  )
  assert.deepEqual(
    result.newCategories.map((c) => [c.id, c.name, c.scope, c.status, c.user_id]),
    [
      ['id-1', 'House move', 'life', 'suggested', USER_ID],
      ['id-2', 'Tech & business', 'reading', 'suggested', USER_ID],
    ],
  )
  assert.equal(result.newCategories[0].sort, 6, 'after the existing categories')
  assert.equal(result.items[0].category_id, 'id-1')
  assert.equal(result.items[1].category_id, 'id-2')
})

Deno.test('a suggested category that already exists is reused, not duplicated', () => {
  const result = plan(
    sorterOutput({
      items: [item({ category: 'wedding' })],
      new_categories: [{ name: 'Wedding', scope: 'life', reason: 'again' }],
    }),
    { categories: [...CATEGORIES, category('cat-wedding', 'Wedding', { status: 'suggested' })] },
  )
  assert.deepEqual(result.newCategories, [])
  assert.equal(result.items[0].category_id, 'cat-wedding')
})

Deno.test('an archived category used again is revived rather than recreated', () => {
  const result = plan(sorterOutput({ items: [item({ category: 'Garden' })] }), {
    categories: [...CATEGORIES, category('cat-garden', 'Garden', { status: 'archived' })],
  })
  assert.deepEqual(result.newCategories, [])
  assert.deepEqual(result.reviveCategoryIds, ['cat-garden'])
  assert.equal(result.items[0].category_id, 'cat-garden')
})

Deno.test('an unlisted category name becomes a suggested category in the kind scope', () => {
  const result = plan(
    sorterOutput({
      items: [
        item({ category: 'Health' }),
        item({ ref: 'n2', category: 'health' }),
        // Academia exists, but only as a life category; an article needs a reading one.
        item({ ref: 'n3', kind: 'article', category: 'Academia', data: { url: null, site: null, author: null } }),
      ],
    }),
  )
  assert.deepEqual(
    result.newCategories.map((c) => [c.name, c.scope]),
    [
      ['Health', 'life'],
      ['Academia', 'reading'],
    ],
  )
  assert.equal(result.items[0].category_id, result.items[1].category_id)
  assert.notEqual(result.items[2].category_id, 'cat-acad')
})

Deno.test('links map refs to new ids and accept only known existing ids', () => {
  const result = plan(
    sorterOutput({
      items: [item({ ref: 'n1' }), item({ ref: 'n2', title: 'Buy milk' })],
      links: [
        { from: 'n1', to: 'n2', reason: 'same trip' },
        { from: 'n2', to: 'existing-1', reason: 'follows up' },
        { from: 'n1', to: 'someone-elses-item', reason: 'nope' },
        { from: 'n9', to: 'n1', reason: 'no such ref' },
        { from: 'n1', to: 'n1', reason: 'self' },
        { from: 'n2', to: 'n1', reason: 'same pair reversed' },
        { from: 'existing-1', to: 'existing-2', reason: 'both old' },
      ],
    }),
    { knownItemIds: new Set(['existing-1', 'existing-2']) },
  )
  assert.deepEqual(result.links, [
    { user_id: USER_ID, from_item: 'id-1', to_item: 'id-2', reason: 'same trip', source: 'ai' },
    { user_id: USER_ID, from_item: 'id-2', to_item: 'existing-1', reason: 'follows up', source: 'ai' },
  ])
  assert.deepEqual(
    result.droppedLinks.map((l) => l.why),
    ['unknown item', 'unknown item', 'links an item to itself', 'duplicate', 'neither item is new'],
  )
})

Deno.test('an empty dump result plans nothing', () => {
  const result = plan(sorterOutput({ items: [], links: [] }))
  assert.deepEqual(result.items, [])
  assert.deepEqual(result.links, [])
  assert.deepEqual(result.newCategories, [])
})

Deno.test('items ticked off in a pasted list are saved finished, with their kind\'s done status', () => {
  const now = new Date('2026-12-09T08:16:00.000Z')
  const result = plan(
    sorterOutput({
      items: [
        item({ ref: 'n1', kind: 'task', title: 'Pay electricity bill', done: true }),
        item({ ref: 'n2', kind: 'task', title: 'Fix website contact form', done: false }),
        item({ ref: 'n3', kind: 'idea', title: 'Language exchange walks', category: 'Business ideas', data: { next_step: null }, done: true }),
        item({ ref: 'n4', kind: 'note', title: 'Focus time works', category: 'Work', data: {}, done: true }),
        item({ ref: 'n5', kind: 'task', title: 'Call grandma' }),
      ],
    }),
    { now },
  )
  assert.deepEqual(result.items.map((i) => [i.title, i.status, i.done_at]), [
    ['Pay electricity bill', 'done', now.toISOString()],
    ['Fix website contact form', 'open', null],
    ['Language exchange walks', 'done', now.toISOString()],
    ['Focus time works', 'archived', now.toISOString()],
    ['Call grandma', 'open', null],
  ])
  // Still unreviewed: the user sees them in "Just sorted" like everything else.
  assert.ok(result.items.every((i) => i.reviewed === false))
  for (const i of result.items) {
    const kind = CONTRACT.kinds.find((k) => k.id === i.kind)!
    assert.equal(kind.doneStatuses.includes(i.status), i.done_at !== null, i.title)
  }
})
