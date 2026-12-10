import type { ItemLinkRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { linkedItems, otherEnd, RELATED_LIMIT, samePair, searchItems, suggestedItems } from '../src/lib/related.ts'

function item(id: string, extra: Partial<ItemRow> = {}): ItemRow {
  return {
    id,
    user_id: 'u1',
    capture_id: null,
    kind: 'idea',
    title: `Item ${id}`,
    body: null,
    category_id: null,
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    done_at: null,
    ...extra,
  }
}

function link(from_item: string, to_item: string): ItemLinkRow {
  return {
    id: `${from_item}-${to_item}`,
    user_id: 'u1',
    from_item,
    to_item,
    reason: null,
    source: 'ai',
    created_at: '2026-12-01T10:00:00.000Z',
  }
}

const items = [item('a'), item('b'), item('c'), item('d')]

describe('links', () => {
  it('work from either end', () => {
    expect(otherEnd(link('a', 'b'), 'a')).toBe('b')
    expect(otherEnd(link('a', 'b'), 'b')).toBe('a')
    expect(otherEnd(link('a', 'b'), 'c')).toBeNull()
    expect(samePair(link('a', 'b'), link('b', 'a'))).toBe(true)
    expect(samePair(link('a', 'b'), link('a', 'c'))).toBe(false)
  })

  it('list what an item is linked to, leaving out items that are gone', () => {
    const links = [link('a', 'b'), link('c', 'a'), link('a', 'gone'), link('b', 'd')]
    expect(linkedItems('a', links, items).map((l) => [l.item.id, l.link.id])).toEqual([
      ['b', 'a-b'],
      ['c', 'c-a'],
    ])
    expect(linkedItems('a', [], items)).toEqual([])
  })
})

describe('suggestions', () => {
  it('keep the closest first, without the item itself, linked items or unknown ones', () => {
    const matches = ['a', 'd', 'unknown', 'b', 'c']
    expect(suggestedItems('a', matches, [link('b', 'a')], items).map((i) => i.id)).toEqual(['d', 'c'])
  })

  it('stop at a handful', () => {
    const many = Array.from({ length: 10 }, (_, i) => item(`m${i}`))
    const ids = many.map((i) => i.id)
    expect(suggestedItems('a', ids, [], many)).toHaveLength(RELATED_LIMIT)
  })
})

describe('searching for an item to link', () => {
  const list = [
    item('a', { title: 'Garden app' }),
    item('old', { title: 'Plant watering', body: 'For the GARDEN', created_at: '2026-11-01T10:00:00.000Z' }),
    item('new', { title: 'Garden shed' }),
    item('linked', { title: 'Garden party' }),
  ]

  it('matches every word in the title or notes, newest first', () => {
    const links = [link('a', 'linked')]
    expect(searchItems('a', 'garden', links, list).map((i) => i.id)).toEqual(['new', 'old'])
    expect(searchItems('a', ' Garden  plant ', links, list).map((i) => i.id)).toEqual(['old'])
  })

  it('finds nothing for an empty search', () => {
    expect(searchItems('a', '  ', [], list)).toEqual([])
  })
})
