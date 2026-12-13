// The idea map's content and shape: open ideas grouped by category (each with what they link
// to), the best connected first, and the curve drawn between two linked cards. The cards are
// ordinary page elements, so text wraps and sizes itself; only the links are drawn on top.
import type { CategoryRow, ItemLinkRow, ItemRow } from '@kuteos/core'
import { activeCategories, byNewest, categoryKey, isDone, UNFILED } from './logic.ts'

export interface MapGroup {
  key: string
  label: string
  colour: string | null
  /** The category to file a new idea under; null for Unfiled. */
  categoryId: string | null
  items: ItemRow[]
}

export interface IdeaMap {
  groups: MapGroup[]
  links: ItemLinkRow[]
  /** How many links each item on the map has. */
  linkCount: Map<string, number>
}

/** Open ideas, the open items they link to, and the links between those. */
export function mapContent(
  items: readonly ItemRow[],
  links: readonly ItemLinkRow[],
): { items: ItemRow[]; links: ItemLinkRow[] } {
  const open = items.filter((i) => !isDone(i))
  const shown = new Set(open.filter((i) => i.kind === 'idea').map((i) => i.id))
  const ideas = new Set(shown)
  for (const l of links) {
    if (ideas.has(l.from_item)) shown.add(l.to_item)
    if (ideas.has(l.to_item)) shown.add(l.from_item)
  }
  const kept = open.filter((i) => shown.has(i.id))
  const ids = new Set(kept.map((i) => i.id))
  return { items: kept, links: links.filter((l) => ids.has(l.from_item) && ids.has(l.to_item)) }
}

/** Plain words to match an idea against a search: title, notes and next step, any case or accent. */
export function ideaMatches(item: ItemRow, query: string): boolean {
  const q = fold(query.trim())
  if (!q) return true
  const step = (item.data as { next_step?: unknown } | null)?.next_step
  const text = fold([item.title, item.body ?? '', typeof step === 'string' ? step : ''].join(' '))
  return q.split(/\s+/).every((word) => text.includes(word))
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ı/g, 'i')

/**
 * The map in groups, one per category with something on it, in the categories' own order and
 * Unfiled last. Within a group the best connected come first, then ideas before other kinds,
 * then the newest. A search keeps the matching items and what they link to.
 */
export function groupMap(
  content: { items: readonly ItemRow[]; links: readonly ItemLinkRow[] },
  categories: readonly CategoryRow[],
  query = '',
): IdeaMap {
  let items = content.items
  if (query.trim()) {
    const hits = new Set(items.filter((i) => ideaMatches(i, query)).map((i) => i.id))
    const near = new Set(hits)
    for (const l of content.links) {
      if (hits.has(l.from_item)) near.add(l.to_item)
      if (hits.has(l.to_item)) near.add(l.from_item)
    }
    items = items.filter((i) => near.has(i.id))
  }
  const ids = new Set(items.map((i) => i.id))
  const links = content.links.filter((l) => ids.has(l.from_item) && ids.has(l.to_item))
  const linkCount = new Map<string, number>()
  for (const l of links) for (const id of [l.from_item, l.to_item]) linkCount.set(id, (linkCount.get(id) ?? 0) + 1)
  const count = (i: ItemRow) => linkCount.get(i.id) ?? 0

  const active = activeCategories(categories)
  const activeIds = new Set(active.map((c) => c.id))
  const byKey = new Map<string, ItemRow[]>()
  for (const item of items) {
    const key = categoryKey(item, activeIds)
    byKey.set(key, [...(byKey.get(key) ?? []), item])
  }
  const all = [
    ...active.map((c) => ({ key: c.id, label: c.name, colour: c.colour, categoryId: c.id as string | null })),
    { key: UNFILED, label: 'Unfiled', colour: null, categoryId: null },
  ]
  const groups: MapGroup[] = []
  for (const g of all) {
    const list = byKey.get(g.key)
    if (!list) continue
    list.sort((a, b) => count(b) - count(a) || Number(b.kind === 'idea') - Number(a.kind === 'idea') || byNewest(a, b))
    groups.push({ ...g, items: list })
  }
  return { groups, links, linkCount }
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}

/**
 * The curve for a link between two cards. Side by side, it runs from the facing edges; one
 * above the other (as on a phone, or in the same category), it bows out to the right.
 */
export function connectorPath(a: Box, b: Box): string {
  const r = (n: number) => Math.round(n * 10) / 10
  const ay = a.top + a.height / 2
  const by = b.top + b.height / 2
  if (a.left + a.width <= b.left || b.left + b.width <= a.left) {
    const [from, to, fy, ty] = a.left < b.left ? [a, b, ay, by] : [b, a, by, ay]
    const x1 = from.left + from.width
    const x2 = to.left
    const pull = Math.max(24, (x2 - x1) / 2)
    return `M ${r(x1)} ${r(fy)} C ${r(x1 + pull)} ${r(fy)} ${r(x2 - pull)} ${r(ty)} ${r(x2)} ${r(ty)}`
  }
  const x1 = a.left + a.width
  const x2 = b.left + b.width
  const bow = Math.min(64, 18 + Math.abs(by - ay) / 6)
  const out = Math.max(x1, x2) + bow
  return `M ${r(x1)} ${r(ay)} C ${r(out)} ${r(ay)} ${r(out)} ${r(by)} ${r(x2)} ${r(by)}`
}
