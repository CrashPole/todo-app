// Connections between items: the links that exist, and what else might be worth linking.
// No Supabase or React in here, so it is easy to test.
import type { ItemLinkRow, ItemRow } from '@kuteos/core'
import { byNewest } from './logic.ts'

/** How close in meaning two items must be to be suggested. gte-small scores even unrelated texts around 0.7. */
export const RELATED_SIMILARITY = 0.8
export const RELATED_LIMIT = 4
const SEARCH_LIMIT = 6

export interface LinkedItem {
  link: ItemLinkRow
  item: ItemRow
}

type LinkEnds = Pick<ItemLinkRow, 'from_item' | 'to_item'>

/** The other end of a link, or null if the link isn't this item's. */
export function otherEnd(link: LinkEnds, itemId: string): string | null {
  if (link.from_item === itemId) return link.to_item
  if (link.to_item === itemId) return link.from_item
  return null
}

/** One link per pair, whichever way round it was made (the database allows no more). */
export function samePair(a: LinkEnds, b: LinkEnds): boolean {
  return otherEnd(a, b.from_item) === b.to_item
}

/** What an item is linked to. Links to items that are gone are left out. */
export function linkedItems(itemId: string, links: readonly ItemLinkRow[], items: readonly ItemRow[]): LinkedItem[] {
  const ends = new Map<string, ItemLinkRow>()
  for (const link of links) {
    const other = otherEnd(link, itemId)
    if (other) ends.set(other, link)
  }
  if (!ends.size) return []
  return items.filter((i) => ends.has(i.id)).map((item) => ({ item, link: ends.get(item.id)! }))
}

/** Items that could be linked to this one: not itself, not linked already. */
function linkable(itemId: string, links: readonly ItemLinkRow[], items: readonly ItemRow[]): ItemRow[] {
  const taken = new Set([itemId, ...links.map((l) => otherEnd(l, itemId))])
  return items.filter((i) => !taken.has(i.id))
}

/** The closest matches (ids, closest first) that could be linked to this item. */
export function suggestedItems(
  itemId: string,
  matches: readonly string[],
  links: readonly ItemLinkRow[],
  items: readonly ItemRow[],
): ItemRow[] {
  const byId = new Map(linkable(itemId, links, items).map((i) => [i.id, i]))
  return matches.flatMap((id) => byId.get(id) ?? []).slice(0, RELATED_LIMIT)
}

/** Items with every word of the search in their title or notes, for linking by hand. */
export function searchItems(
  itemId: string,
  query: string,
  links: readonly ItemLinkRow[],
  items: readonly ItemRow[],
): ItemRow[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return linkable(itemId, links, items)
    .filter((i) => {
      const text = `${i.title}\n${i.body ?? ''}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .sort(byNewest)
    .slice(0, SEARCH_LIMIT)
}
