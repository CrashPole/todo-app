import type { CaptureRow, CategoryRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { itemDestination, searchAll } from '../src/lib/search.ts'

let n = 0

function category(over: Partial<CategoryRow> = {}): CategoryRow {
  n++
  return {
    id: `c-${n}`,
    user_id: 'u',
    name: `Category ${n}`,
    colour: '#3a6653',
    icon: null,
    scope: 'life',
    status: 'active',
    sort: n,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
    ...over,
  }
}

function item(over: Partial<ItemRow> = {}): ItemRow {
  n++
  return {
    id: `i-${n}`,
    user_id: 'u',
    capture_id: null,
    kind: 'task',
    title: `Item ${n}`,
    body: null,
    category_id: null,
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    done_at: null,
    ...over,
  }
}

function capture(over: Partial<CaptureRow> = {}): CaptureRow {
  n++
  return {
    id: `cap-${n}`,
    user_id: 'u',
    client_id: null,
    source: 'text',
    raw_text: null,
    url: null,
    audio_path: null,
    image_paths: null,
    transcript: null,
    summary: null,
    status: 'done',
    error: null,
    created_at: '2026-12-09T10:00:00Z',
    updated_at: '2026-12-09T10:00:00Z',
    processed_at: '2026-12-09T10:00:05Z',
    ...over,
  }
}

describe('itemDestination', () => {
  it('routes every item kind to its right view', () => {
    const activeIds = new Set(['cat-home'])
    expect(itemDestination(item({ kind: 'article', status: 'unread' }), activeIds)).toBe('#reading')
    expect(itemDestination(item({ kind: 'article', status: 'read' }), activeIds)).toBe('#reading/read')
    expect(itemDestination(item({ kind: 'article', status: 'archived' }), activeIds)).toBe('#reading/archived')
    expect(itemDestination(item({ kind: 'quote' }), activeIds)).toBe('#quotes')
    expect(itemDestination(item({ kind: 'book' }), activeIds)).toBe('#shelf')
    expect(itemDestination(item({ kind: 'job' }), activeIds)).toBe('#jobs')
    expect(itemDestination(item({ kind: 'idea', category_id: null }), activeIds)).toBe('#ideas')
    expect(itemDestination(item({ kind: 'idea', category_id: 'cat-home' }), activeIds)).toBe('#categories/cat-home')
    expect(itemDestination(item({ kind: 'task', category_id: 'cat-home' }), activeIds)).toBe('#categories/cat-home')
    expect(itemDestination(item({ kind: 'task', category_id: null, status: 'open' }), activeIds)).toBe('#now')
    expect(itemDestination(item({ kind: 'task', category_id: null, status: 'done' }), activeIds)).toBe('#categories/unfiled')
  })
})

describe('searchAll', () => {
  it('returns quick-jump pages and recent open items (pinned first) when query is empty', () => {
    const pinned = item({ title: 'Call dentist', pinned: true, updated_at: '2026-12-01T10:00:00Z' })
    const recent = item({ title: 'Buy coffee', updated_at: '2026-12-10T10:00:00Z' })
    const done = item({ title: 'Finished task', status: 'done', updated_at: '2026-12-11T10:00:00Z' })

    const res = searchAll('   ', { items: [done, recent, pinned], categories: [], captures: [] })
    expect(res.emptyQuery).toBe(true)
    expect(res.pages.length).toBeGreaterThan(0)
    expect(res.items.map((h) => h.item.title)).toEqual(['Call dentist', 'Buy coffee'])
    expect(res.categories).toEqual([])
    expect(res.captures).toEqual([])
  })

  it('ranks open items ahead of done items and title prefix matches highest', () => {
    const doneExact = item({ title: 'Book flight', status: 'done' })
    const openBody = item({ title: 'Holiday prep', body: 'Need to book flight to Lisbon' })
    const openPrefix = item({ title: 'Book flight to Lisbon', status: 'open' })

    const res = searchAll('book flight', { items: [doneExact, openBody, openPrefix], categories: [], captures: [] })
    expect(res.items.map((h) => h.item.title)).toEqual([
      'Book flight to Lisbon',
      'Book flight',
      'Holiday prep',
    ])
  })

  it('matches diacritic-insensitively across data fields, categories, pages, and captures', () => {
    const work = category({ id: 'c-work', name: 'Work' })
    const archived = category({ id: 'c-old', name: 'Work Old', status: 'archived' })
    const job = item({
      kind: 'job',
      title: 'Staff Engineer',
      data: { company: 'Café Labs', url: 'https://example.com/jobs/1' },
      category_id: work.id,
    })
    const dump = capture({ summary: 'Notes from Café Labs interview', source: 'voice' })

    const cafeRes = searchAll('cafe labs', { items: [job], categories: [work, archived], captures: [dump] })
    expect(cafeRes.items[0]?.item.id).toBe(job.id)
    expect(cafeRes.items[0]?.subtitle).toBe('Café Labs')
    expect(cafeRes.items[0]?.url).toBe('https://example.com/jobs/1')
    expect(cafeRes.captures[0]?.capture.id).toBe(dump.id)

    const catRes = searchAll('work', { items: [job], categories: [work, archived], captures: [] })
    expect(catRes.categories.map((c) => c.category.id)).toEqual(['c-work'])
    expect(catRes.categories[0]?.openCount).toBe(1)

    const pageRes = searchAll('radar', { items: [], categories: [], captures: [] })
    expect(pageRes.pages.map((p) => p.href)).toContain('#weather')
  })
})
