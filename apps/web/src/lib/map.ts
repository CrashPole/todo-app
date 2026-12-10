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
export const NODE_FONT_SIZE = 13
const TEXT_PAD = 10

export type MeasureText = (text: string) => number

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('en', { granularity: 'grapheme' })
    : null

function graphemes(text: string): string[] {
  if (graphemeSegmenter) return Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
  return Array.from(text)
}

const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u20E3/u
const EAST_ASIAN_WIDE =
  /[\u1100-\u115F\u2329\u232A\u2E80-\u303E\u3040-\u33FF\u3400-\u4DBF\u4E00-\uA4CF\uA960-\uA97C\uAC00-\uD7A3\uF900-\uFAFF\uFE10-\uFE19\uFE30-\uFE6F\uFF01-\uFF60\uFFE0-\uFFE6\u{1B000}-\u{1B16F}\u{1F200}-\u{1F2FF}\u{20000}-\u{3FFFD}]/u
const BREAKABLE_CHAR =
  /[\u2E80-\u303E\u3040-\u33FF\u3400-\u4DBF\u4E00-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\u{1B000}-\u{1B16F}\u{20000}-\u{3FFFD}]/u
const CLOSING_PUNCT = /^[。、，．！？：；」』】）》〉\]\)\}.,!?;:…]+$/

function baseCharWidth(ch: string): number {
  if (ch === ' ') return 4
  if (ch === '…') return 11.5
  if (ch === '—') return 13
  if (EAST_ASIAN_WIDE.test(ch)) return 14

  const stripped = ch.normalize('NFD').replace(/\p{M}+/gu, '') || ch
  const base = stripped[0]

  if ("ilIjı!|',.:;`’‘".includes(base)) return 4.5
  if ('tfrJ()[]{}/\\-–"“”'.includes(base)) return 5.5
  if ('WMÆŒ@'.includes(base)) return 12.5
  if ('wmæœ%‰'.includes(base)) return 11
  if ('GOQDHNUĐØ'.includes(base)) return 10.2
  if ('&€£¥№'.includes(base)) return 9.5

  if (/\p{Script=Latin}/u.test(ch)) return /\p{Lu}/u.test(ch) ? 9.2 : 7.8
  if (/\p{Script=Cyrillic}/u.test(ch)) {
    if ('ЖШЩЮЫФМДЉЊЏ'.includes(base)) return 13
    if ('жшщюыфмдљњџ'.includes(base)) return 11
    return /\p{Lu}/u.test(ch) ? 9.8 : 8.2
  }
  if (/\p{Script=Greek}/u.test(ch)) {
    if ('ΩΨΜΦΘΠ'.includes(base)) return 11.5
    if ('ωψμφθ'.includes(base)) return 9.8
    return /\p{Lu}/u.test(ch) ? 9.5 : 8
  }
  if (/[0-9]/.test(base)) return 7.6
  if (/[\x20-\x7E]/.test(base)) return 7.8

  // Other non-Latin scripts (Arabic, Hebrew, Devanagari, Thai, etc.): err slightly wide.
  return 10
}

function graphemeWidth(g: string): number {
  if (EMOJI.test(g)) return 16
  if (EAST_ASIAN_WIDE.test(g)) return 14
  const bases = Array.from(g.normalize('NFD').replace(/\p{M}+/gu, ''))
  if (bases.length > 1) return bases.reduce((sum, ch) => sum + baseCharWidth(ch), 0)
  return baseCharWidth(g)
}

/** Conservative width estimate in pixels for 13px sans-serif text, used when browser font metrics are absent. */
export function estimateTextWidth(text: string): number {
  let width = 0
  for (const g of graphemes(text)) width += graphemeWidth(g)
  return width
}

interface Token {
  text: string
  spaced: boolean
}

function tokenizeTitle(cleaned: string): Token[] {
  const tokens: Token[] = []
  const words = cleaned.split(' ')
  words.forEach((word, wordIndex) => {
    const pieces: string[] = []
    let buf = ''
    for (const g of graphemes(word)) {
      if (CLOSING_PUNCT.test(g) && (buf || pieces.length > 0)) {
        if (buf) buf += g
        else pieces[pieces.length - 1] += g
      } else if (BREAKABLE_CHAR.test(g)) {
        if (buf) {
          pieces.push(buf)
          buf = ''
        }
        pieces.push(g)
      } else {
        buf += g
      }
    }
    if (buf) pieces.push(buf)
    pieces.forEach((piece, pieceIndex) => {
      tokens.push({ text: piece, spaced: wordIndex > 0 && pieceIndex === 0 })
    })
  })
  return tokens
}

function fitPrefix(text: string, maxWidth: number, measure: MeasureText): { head: string; rest: string } {
  const chars = graphemes(text)
  let count = 0
  let built = ''
  while (count < chars.length) {
    const next = built + chars[count]
    if (measure(next) > maxWidth) break
    built = next
    count++
  }
  if (count === 0 && chars.length > 0) {
    return { head: chars[0], rest: chars.slice(1).join('') }
  }
  return { head: built, rest: chars.slice(count).join('') }
}

function truncateLine(line: string, maxWidth: number, measure: MeasureText): string {
  const chars = graphemes(line.trimEnd())
  while (chars.length > 0) {
    const candidate = `${chars.join('').trimEnd()}…`
    if (measure(candidate) <= maxWidth) return candidate
    chars.pop()
  }
  return measure('…') <= maxWidth ? '…' : ''
}

/** Cuts a title into at most `maxLines` lines that fit inside `maxWidth` pixels, ending in "…" if cut. */
export function wrapTitle(
  title: string,
  maxWidth: number,
  maxLines = 2,
  measure: MeasureText = estimateTextWidth,
): string[] {
  const cleaned = title.trim().replace(/\s+/g, ' ')
  if (!cleaned || maxLines <= 0 || maxWidth <= 0) return ['']

  const queue = tokenizeTitle(cleaned)
  const lines: string[] = ['']
  let truncated = false

  for (let i = 0; i < queue.length; i++) {
    const token = queue[i]
    const current = lines[lines.length - 1]
    const candidate = current ? `${current}${token.spaced ? ' ' : ''}${token.text}` : token.text

    if (measure(candidate) <= maxWidth) {
      lines[lines.length - 1] = candidate
      continue
    }

    if (current) {
      if (lines.length < maxLines) {
        lines.push('')
        queue[i] = { text: token.text, spaced: false }
        i--
        continue
      }
      truncated = true
      break
    }

    if (lines.length < maxLines) {
      const { head, rest } = fitPrefix(token.text, maxWidth, measure)
      lines[lines.length - 1] = head
      if (rest) {
        lines.push('')
        queue[i] = { text: rest, spaced: false }
        i--
      }
      continue
    }

    lines[lines.length - 1] = token.text
    truncated = true
    break
  }

  if (truncated) {
    lines[lines.length - 1] = truncateLine(lines[lines.length - 1], maxWidth, measure)
  }

  return lines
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
  measure: MeasureText = estimateTextWidth,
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
  const maxTextW = Math.max(0, nodeW - TEXT_PAD * 2)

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
        lines: wrapTitle(item.title, maxTextW, 2, measure),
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
