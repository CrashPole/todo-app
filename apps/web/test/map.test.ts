import type { CategoryRow, ItemLinkRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { connectorPath, groupMap, ideaMatches, mapContent } from '../src/lib/map.ts'

const at = '2026-12-01T10:00:00.000Z'

function item(id: string, extra: Partial<ItemRow> = {}): ItemRow {
  return {
    id,
    user_id: 'u1',
    capture_id: null,
    kind: 'idea',
    title: `Idea ${id}`,
    body: null,
    category_id: 'work',
    status: 'open',
    due_on: null,
    person: null,
    priority: 'normal',
    data: {},
    reviewed: true,
    pinned: false,
    created_at: at,
    updated_at: at,
    done_at: null,
    ...extra,
  }
}

function category(id: string, sort: number, extra: Partial<CategoryRow> = {}): CategoryRow {
  return { id, user_id: 'u1', name: id, colour: '#123456', icon: null, scope: 'life', status: 'active', sort, created_at: at, updated_at: at, ...extra }
}

function link(from_item: string, to_item: string): ItemLinkRow {
  return { id: `${from_item}-${to_item}`, user_id: 'u1', from_item, to_item, reason: null, source: 'ai', created_at: at }
}

const categories = [category('work', 0), category('home', 1)]

describe('what is on the map', () => {
  it('is open ideas, what they link to, and the links between those', () => {
    const items = [
      item('a'),
      item('b'),
      item('old', { status: 'done' }),
      item('task', { kind: 'task' }),
      item('task2', { kind: 'task' }),
      item('lone', { kind: 'task' }),
      item('finished', { kind: 'task', status: 'done' }),
    ]
    const links = [link('a', 'b'), link('task', 'a'), link('task', 'task2'), link('a', 'finished'), link('b', 'old')]
    const content = mapContent(items, links)
    expect(content.items.map((i) => i.id)).toEqual(['a', 'b', 'task'])
    expect(content.links.map((l) => l.id)).toEqual(['a-b', 'task-a'])
  })
})

describe('the map in groups', () => {
  const many = [
    ...Array.from({ length: 4 }, (_, i) => item(`w${i}`, { created_at: `2026-12-0${i + 1}T10:00:00.000Z` })),
    item('t', { kind: 'task', title: 'Call the bank' }),
    ...Array.from({ length: 2 }, (_, i) => item(`h${i}`, { category_id: 'home' })),
    item('u', { category_id: null, title: 'Café on wheels', body: 'Sell coffee at markets' }),
    item('gone-cat', { category_id: 'archived' }),
  ]
  const links = [link('w0', 'h1'), link('w0', 'w2'), link('t', 'w2'), link('u', 'missing')]
  const cats = [...categories, category('empty', 2), category('archived', 3, { status: 'archived' })]

  it('gives each category with something on it a group, Unfiled last', () => {
    const map = groupMap({ items: many, links }, cats)
    expect(map.groups.map((g) => g.label)).toEqual(['work', 'home', 'Unfiled'])
    expect(map.groups.map((g) => g.categoryId)).toEqual(['work', 'home', null])
    expect(map.groups[2].items.map((i) => i.id).sort()).toEqual(['gone-cat', 'u'])
  })

  it('puts the best connected first, ideas before other kinds, then the newest', () => {
    const map = groupMap({ items: many, links }, cats)
    expect(map.groups[0].items.map((i) => i.id)).toEqual(['w2', 'w0', 't', 'w3', 'w1'])
    expect(map.linkCount.get('w2')).toBe(2)
    expect(map.links.map((l) => l.id)).toEqual(['w0-h1', 'w0-w2', 't-w2'])
  })

  it('narrows to what matches a search, with what those link to', () => {
    const map = groupMap({ items: many, links }, cats, 'cafe')
    expect(map.groups.flatMap((g) => g.items.map((i) => i.id))).toEqual(['u'])
    const bank = groupMap({ items: many, links }, cats, 'BANK')
    expect(bank.groups.flatMap((g) => g.items.map((i) => i.id)).sort()).toEqual(['t', 'w2'])
    expect(bank.links.map((l) => l.id)).toEqual(['t-w2'])
    expect(groupMap({ items: many, links }, cats, 'nothing like this').groups).toEqual([])
  })

  it('copes with nothing to show', () => {
    expect(groupMap({ items: [], links: [] }, categories)).toMatchObject({ groups: [], links: [] })
  })
})

describe('searching ideas', () => {
  it('matches every word in the title, notes or next step, any case or accent', () => {
    const idea = item('x', { title: 'Plant app', body: 'Reminds you to water', data: { next_step: 'Sketch the screens' } })
    expect(ideaMatches(idea, '')).toBe(true)
    expect(ideaMatches(idea, 'plant WATER')).toBe(true)
    expect(ideaMatches(idea, 'sketch')).toBe(true)
    expect(ideaMatches(idea, 'plant bike')).toBe(false)
    expect(ideaMatches(item('y', { title: 'Çiçek dükkânı' }), 'cicek dukkani')).toBe(true)
  })
})

describe('the line between two linked cards', () => {
  const box = (left: number, top: number) => ({ left, top, width: 200, height: 60 })

  it('runs between the facing edges when the cards are side by side', () => {
    expect(connectorPath(box(0, 0), box(300, 100))).toBe('M 200 30 C 250 30 250 130 300 130')
    // The same line whichever end it starts from.
    expect(connectorPath(box(300, 100), box(0, 0))).toBe('M 200 30 C 250 30 250 130 300 130')
  })

  it('bows out to the right when one card is above the other', () => {
    expect(connectorPath(box(0, 0), box(0, 240))).toBe('M 200 30 C 258 30 258 270 200 270')
    expect(connectorPath(box(0, 0), box(0, 2000))).toContain('C 264 30 264 2030')
  })
})
