// The idea map: which items are on it and where they go. No React in here, so it is easy
// to test. Positions are worked out from the data alone, so the map looks the same every
// time it opens.
import type { CategoryRow, ItemLinkRow, ItemRow } from '@kuteos/core'
import { activeCategories, byNewest, categoryKey, isDone, UNFILED } from './logic.ts'

export interface MapCluster {
  key: string
  label: string
  colour: string | null
  x: number
  y: number
  w: number
  h: number
}

export interface MapNode {
  item: ItemRow
  colour: string | null
  x: number
  y: number
  w: number
  h: number
  /** The title, cut into lines that fit. */
  lines: string[]
}

export interface MapEdge {
  link: ItemLinkRow
  /** An SVG path between the middles of the two nodes. */
  path: string
}

export interface IdeaMap {
  width: number
  height: number
  clusters: MapCluster[]
  nodes: MapNode[]
  edges: MapEdge[]
}

/** Open ideas, and open items of any other kind linked to one, with the links between them. */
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

const CLUSTER_MIN_W = 320
const CLUSTER_GAP = 16
const PAD = 14
const HEADER_H = 34
const NODE_MIN_W = 135
const NODE_H = 46
const NODE_GAP_X = 18
const NODE_GAP_Y = 26
/** Every other node sits a little lower, so links have room to show. */
const STAGGER = 18
/** Rough width of one letter of a node's title, for wrapping. */
const CHAR_W = 7
const TEXT_PAD = 10

/** Cuts a title into at most `maxLines` lines of `maxChars`, ending in "…" if it doesn't fit. */
export function wrapTitle(title: string, maxChars: number, maxLines = 2): string[] {
  const lines: string[] = ['']
  for (const word of title.trim().split(/\s+/)) {
    const current = lines[lines.length - 1]
    const joined = current ? `${current} ${word}` : word
    if (joined.length <= maxChars || !current) lines[lines.length - 1] = joined
    else lines.push(word)
  }
  const shown = lines.slice(0, maxLines)
  const last = shown.length - 1
  if (lines.length > maxLines) shown[last] = `${shown[last]}…`
  // A cut-off end, or a single word that is too long.
  return shown.map((line) => (line.length > maxChars ? `${line.slice(0, maxChars - 1).trimEnd()}…` : line))
}

/** A gentle curve, so two links between the same places don't lie on top of each other. */
function curve(from: MapNode, to: MapNode): string {
  const ax = from.x + from.w / 2
  const ay = from.y + from.h / 2
  const bx = to.x + to.w / 2
  const by = to.y + to.h / 2
  const cx = (ax + bx) / 2 - (by - ay) * 0.14
  const cy = (ay + by) / 2 + (bx - ax) * 0.14
  return `M ${round(ax)} ${round(ay)} Q ${round(cx)} ${round(cy)} ${round(bx)} ${round(by)}`
}

const round = (n: number) => Math.round(n * 10) / 10

/** Lays the map out for a space `width` pixels wide: a box per category, its items inside. */
export function layoutMap(
  content: { items: readonly ItemRow[]; links: readonly ItemLinkRow[] },
  categories: readonly CategoryRow[],
  width: number,
): IdeaMap {
  const active = activeCategories(categories)
  const activeIds = new Set(active.map((c) => c.id))
  const linkCount = new Map<string, number>()
  for (const l of content.links) {
    for (const id of [l.from_item, l.to_item]) linkCount.set(id, (linkCount.get(id) ?? 0) + 1)
  }
  const count = (i: ItemRow) => linkCount.get(i.id) ?? 0

  const byCategory = new Map<string, ItemRow[]>()
  for (const item of content.items) {
    const key = categoryKey(item, activeIds)
    byCategory.set(key, [...(byCategory.get(key) ?? []), item])
  }

  const columns = Math.max(1, Math.floor((width + CLUSTER_GAP) / (CLUSTER_MIN_W + CLUSTER_GAP)))
  const used = Math.min(columns, Math.max(1, byCategory.size))
  const clusterW = (width - CLUSTER_GAP * (used - 1)) / used
  const inner = clusterW - PAD * 2
  const perRow = Math.max(1, Math.floor((inner + NODE_GAP_X) / (NODE_MIN_W + NODE_GAP_X)))
  const nodeW = (inner - NODE_GAP_X * (perRow - 1)) / perRow
  const maxChars = Math.max(6, Math.floor((nodeW - TEXT_PAD * 2) / CHAR_W))

  const clusters: MapCluster[] = []
  const nodes: MapNode[] = []
  const bottoms = new Array<number>(used).fill(0)
  const all = [...active.map((c) => ({ key: c.id, label: c.name, colour: c.colour })), { key: UNFILED, label: 'Unfiled', colour: null }]
  for (const { key, label, colour } of all) {
    const list = byCategory.get(key)
    if (!list) continue
    // The best connected come first, then the newest.
    list.sort((a, b) => count(b) - count(a) || byNewest(a, b))
    // The next box goes in the shortest column.
    const column = bottoms.indexOf(Math.min(...bottoms))
    const x = column * (clusterW + CLUSTER_GAP)
    const y = bottoms[column]
    list.forEach((item, i) => {
      const col = i % perRow
      nodes.push({
        item,
        colour,
        x: x + PAD + col * (nodeW + NODE_GAP_X),
        y: y + HEADER_H + PAD + Math.floor(i / perRow) * (NODE_H + NODE_GAP_Y) + (col % 2) * STAGGER,
        w: nodeW,
        h: NODE_H,
        lines: wrapTitle(item.title, maxChars),
      })
    })
    const rows = Math.ceil(list.length / perRow)
    const h = HEADER_H + PAD * 2 + rows * NODE_H + (rows - 1) * NODE_GAP_Y + (list.length > 1 && perRow > 1 ? STAGGER : 0)
    clusters.push({ key, label, colour, x, y, w: clusterW, h })
    bottoms[column] = y + h + CLUSTER_GAP
  }

  const byId = new Map(nodes.map((n) => [n.item.id, n]))
  const edges = content.links.flatMap((link) => {
    const from = byId.get(link.from_item)
    const to = byId.get(link.to_item)
    return from && to ? [{ link, path: curve(from, to) }] : []
  })
  return { width, height: Math.max(0, Math.max(...bottoms) - CLUSTER_GAP), clusters, nodes, edges }
}
