import type { CategoryRow, ItemLinkRow, ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import { estimateTextWidth, layoutMap, mapContent, wrapTitle } from '../src/lib/map.ts'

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
  const fixed10 = (text: string) => Array.from(text).length * 10

  it('breaks between words and marks what was cut', () => {
    expect(wrapTitle('Plant app', 120, 2, fixed10)).toEqual(['Plant app'])
    expect(wrapTitle('An app for plants', 100, 2, fixed10)).toEqual(['An app for', 'plants'])
    expect(wrapTitle('An app that waters plants on time', 100, 2, fixed10)).toEqual(['An app', 'that…'])
    expect(wrapTitle('Supercalifragilistic', 100, 1, fixed10)).toEqual(['Supercali…'])
    expect(wrapTitle('Supercalifragilistic', 100, 2, fixed10)).toEqual(['Supercalif', 'ragilistic'])
    expect(wrapTitle('   ', 100, 2, fixed10)).toEqual([''])
  })

  it('gives wide letters more room than narrow ones so every line fits', () => {
    const maxWidth = 115
    const narrow = wrapTitle('iiiiiiiiiiiiiiiiiiii', maxWidth)
    const wide = wrapTitle('WWWWWWWWWWWWWWWWWWWW', maxWidth)
    expect(narrow).toEqual(['iiiiiiiiiiiiiiiiiiii'])
    expect(wide.length).toBe(2)
    expect(wide[1].endsWith('…')).toBe(true)
    for (const line of wide) expect(estimateTextWidth(line)).toBeLessThanOrEqual(maxWidth)
    expect(wide[0].length).toBeLessThan(narrow[0].length)
  })

  it('fits non-Latin scripts, CJK without spaces, combining marks, and emoji', () => {
    const maxWidth = 115
    const titles = [
      'Железничка станица у Београду и Новом Саду',
      'ЖШЩЮЫФМДЉЊЏЖШЩЮЫФМДЉЊЏ',
      'Šta ćeš đe ćeš čuvati žuti kišobran',
      `C\u030Cu\u0301v\u030Ca\u0301t\u030Ci\u0301 `.repeat(6),
      '植物に自動で水をやるアプリのアイデア。',
      '한국어 아이디어 지도 테스트 제목입니다',
      'Μαθηματικά και Φιλοσοφία Ωμέγα Ψυχή',
      'تطبيق لتنظيم الأفكار والملاحظات اليومية',
      '🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱🌱',
      '👨‍👩‍👧‍👦🇷🇸👨‍👩‍👧‍👦🇷🇸👨‍👩‍👧‍👦🇷🇸👨‍👩‍👧‍👦🇷🇸👨‍👩‍👧‍👦🇷🇸',
    ]

    for (const title of titles) {
      const lines = wrapTitle(title, maxWidth)
      expect(lines.length).toBeGreaterThanOrEqual(1)
      expect(lines.length).toBeLessThanOrEqual(2)
      for (const line of lines) {
        expect(estimateTextWidth(line)).toBeLessThanOrEqual(maxWidth)
        // No broken UTF-16 surrogate halves.
        expect(line).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
      }
    }

    // CJK without spaces wraps onto two lines instead of leaving the second line empty.
    const cjk = wrapTitle('植物に自動で水をやるアプリのアイデア。', maxWidth)
    expect(cjk).toHaveLength(2)
    expect(cjk[1].endsWith('…')).toBe(true)

    // Hangul syllables count as one wide glyph each, not three decomposed Jamo.
    expect(estimateTextWidth('한국어')).toBe(42)
  })

  it('trims the last line when adding an ellipsis would overflow', () => {
    // 10 chars at 10px each fills maxWidth exactly; adding "…" requires trimming one char.
    expect(wrapTitle('firstline secondline third', 100, 2, fixed10)).toEqual(['firstline', 'secondlin…'])
    // Trailing spaces before the ellipsis are stripped (5 chars 'd e f' -> pop 'f' -> 'd e ' -> 'd e…').
    expect(wrapTitle('a b c d e f g', 50, 2, fixed10)).toEqual(['a b c', 'd e…'])
    // Combining marks stay attached to their base letter when truncating.
    const nfd = wrapTitle('a\u0301b\u0301c\u0301d\u0301e\u0301', 40, 1, (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length * 10)
    expect(nfd).toEqual(['a\u0301b\u0301c\u0301…'])
  })

  it('keeps every node title inside its box in layoutMap with default and custom measurers', () => {
    const tricky = [
      item('caps', { title: 'WWWWWW MMMMMM ALL CAPS TITLE' }),
      item('cyr', { title: 'ЖШЩЮЫФ ЉЊЏ Широка ћирилица' }),
      item('cjk', { title: '植物に自動で水をやるアプリのアイデア' }),
      item('emoji', { title: '🌱🪴🌿🌻🌼🌷🌸🌺🍄🌵🌴🌳🌲' }),
    ]
    const heavy = (text: string) => Array.from(text).length * 14
    for (const width of [300, 360, 700]) {
      const mapDefault = layoutMap({ items: tricky, links: [] }, categories, width)
      for (const node of mapDefault.nodes) {
        for (const line of node.lines) {
          expect(estimateTextWidth(line)).toBeLessThanOrEqual(node.w - 20)
        }
      }
      const mapCustom = layoutMap({ items: tricky, links: [] }, categories, width, heavy)
      for (const node of mapCustom.nodes) {
        for (const line of node.lines) {
          expect(heavy(line)).toBeLessThanOrEqual(node.w - 20)
        }
      }
    }
  })
})
