import type { CategoryRow, ItemLinkRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { layoutMap, mapContent, wrapTitle } from '../src/lib/map.ts'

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

describe('the layout', () => {
  const many = [
    ...Array.from({ length: 7 }, (_, i) => item(`w${i}`)),
    ...Array.from({ length: 3 }, (_, i) => item(`h${i}`, { category_id: 'home' })),
    item('u', { category_id: null }),
  ]
  const links = [link('w0', 'h2'), link('w0', 'w6'), link('u', 'gone')]

  it('gives each category with ideas a box, Unfiled last', () => {
    const map = layoutMap({ items: many, links }, [...categories, category('empty', 2)], 360)
    expect(map.clusters.map((c) => c.label)).toEqual(['work', 'home', 'Unfiled'])
  })

  it.each([300, 360, 700, 1200])('keeps everything inside its box without overlaps at %i px', (width) => {
    const map = layoutMap({ items: many, links }, categories, width)
    expect(map.nodes).toHaveLength(many.length)
    const inside = (n: { x: number; y: number; w: number; h: number }, o: { x: number; y: number; w: number; h: number }) =>
      n.x >= o.x && n.y >= o.y && n.x + n.w <= o.x + o.w + 0.01 && n.y + n.h <= o.y + o.h + 0.01
    const overlap = (a: (typeof map.nodes)[number], b: (typeof map.nodes)[number]) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    for (const n of map.nodes) {
      const label = { work: 'work', home: 'home' }[n.item.category_id ?? ''] ?? 'Unfiled'
      expect(inside(n, map.clusters.find((c) => c.label === label)!)).toBe(true)
      expect(map.nodes.some((o) => o !== n && overlap(n, o))).toBe(false)
    }
    for (const c of map.clusters) expect(inside(c, { x: 0, y: 0, w: map.width, h: map.height })).toBe(true)
  })

  it('puts the best connected first and draws only links with both ends on the map', () => {
    const map = layoutMap({ items: many, links }, categories, 360)
    expect(map.nodes.slice(0, 2).map((n) => n.item.id)).toEqual(['w0', 'w6'])
    expect(map.edges.map((e) => e.link.id)).toEqual(['w0-h2', 'w0-w6'])
    expect(map.edges[0].path).toMatch(/^M [\d.-]+ [\d.-]+ Q /)
  })

  it('copes with nothing to show', () => {
    expect(layoutMap({ items: [], links: [] }, categories, 360)).toMatchObject({ height: 0, nodes: [], edges: [] })
  })
})

describe('wrapping a title', () => {
  it('breaks between words and marks what was cut', () => {
    expect(wrapTitle('Plant app', 12)).toEqual(['Plant app'])
    expect(wrapTitle('An app for plants', 10)).toEqual(['An app for', 'plants'])
    expect(wrapTitle('An app that waters plants on time', 10)).toEqual(['An app', 'that…'])
    expect(wrapTitle('Supercalifragilistic', 10)).toEqual(['Supercali…'])
  })
})
