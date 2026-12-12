import { kindInfo, normaliseName } from './contract.ts'
import type {
  CategoryInsert,
  CategoryRow,
  ItemInsert,
  LinkInsert,
  Scope,
  SorterContract,
  SorterOutput,
} from './types.ts'

/**
 * Maps the sorter's answer to the rows to write: new (suggested) categories, items and links.
 * Pure: ids come from `newId`, so the whole write is planned before anything touches the
 * database, and links can point at items that don't exist yet.
 */

export interface PlanInput {
  output: SorterOutput
  userId: string
  captureId: string
  /** All of the user's categories, archived ones included. */
  categories: CategoryRow[]
  /** Ids of existing items the sorter was shown. Links may only point at these. */
  knownItemIds: ReadonlySet<string>
  newId: () => string
  /** When ticked-off items count as finished. Defaults to now. */
  now?: Date
}

export interface DroppedLink {
  from: string
  to: string
  why: string
}

export interface SavePlan {
  /** Categories to create, all with status "suggested". */
  newCategories: CategoryInsert[]
  /** Archived categories the sorter used again; they go back to "suggested". */
  reviveCategoryIds: string[]
  items: ItemInsert[]
  links: LinkInsert[]
  /** Links that were left out, for the logs. */
  droppedLinks: DroppedLink[]
  /** Sorter ref ("n1") to the new item id. */
  refToId: Record<string, string>
}

export function planSave(input: PlanInput, contract: SorterContract): SavePlan {
  const { output, userId, captureId, newId } = input
  const plan: SavePlan = {
    newCategories: [],
    reviveCategoryIds: [],
    items: [],
    links: [],
    droppedLinks: [],
    refToId: {},
  }

  // --- categories -----------------------------------------------------------
  const byKey = new Map<string, { id: string; archived: boolean }>()
  const key = (scope: Scope, name: string) => `${scope}:${normaliseName(name)}`
  for (const c of input.categories) {
    const k = key(c.scope, c.name)
    // Prefer a live category over an archived one with the same name.
    if (!byKey.has(k) || byKey.get(k)!.archived) byKey.set(k, { id: c.id, archived: c.status === 'archived' })
  }
  let nextSort = Math.max(0, ...input.categories.map((c) => c.sort)) + 1

  const categoryId = (scope: Scope, name: string): string => {
    const k = key(scope, name)
    const found = byKey.get(k)
    if (found) {
      if (found.archived && !plan.reviveCategoryIds.includes(found.id)) plan.reviveCategoryIds.push(found.id)
      return found.id
    }
    const row: CategoryInsert = {
      id: newId(),
      user_id: userId,
      name,
      scope,
      status: 'suggested',
      sort: nextSort++,
      colour: null,
      icon: null,
    }
    plan.newCategories.push(row)
    byKey.set(k, { id: row.id, archived: false })
    return row.id
  }

  // Categories the sorter proposed, in its order, before the items that use them.
  for (const c of output.new_categories) categoryId(c.scope, c.name)

  // --- items ----------------------------------------------------------------
  const doneAt = (input.now ?? new Date()).toISOString()
  for (const item of output.items) {
    const kind = kindInfo(contract, item.kind)
    if (!kind) continue // the parser already rejects unknown kinds
    const id = newId()
    if (!(item.ref in plan.refToId)) plan.refToId[item.ref] = id
    // A ticked item from a pasted list comes in finished, with the kind's first done status.
    const doneStatus = item.done ? kind.doneStatuses[0] : undefined
    plan.items.push({
      id,
      user_id: userId,
      capture_id: captureId,
      kind: kind.id,
      title: item.title,
      body: item.body,
      // A kind is always filed in its own scope. An unknown name, or a name that only exists
      // in the other scope (an article "in Academia"), becomes a suggested category.
      category_id: item.category ? categoryId(kind.scope, item.category) : null,
      status: doneStatus ?? kind.statuses[0],
      due_on: item.due_on,
      person: item.person,
      priority: item.priority,
      data: item.data,
      reviewed: false,
      done_at: doneStatus ? doneAt : null,
    })
  }

  // --- links ----------------------------------------------------------------
  const newIds = new Set(Object.values(plan.refToId))
  const seenPairs = new Set<string>()
  const resolve = (ref: string): string | null => {
    if (ref in plan.refToId) return plan.refToId[ref]
    if (input.knownItemIds.has(ref)) return ref
    return null
  }
  for (const link of output.links) {
    const from = resolve(link.from)
    const to = resolve(link.to)
    const drop = (why: string) => plan.droppedLinks.push({ from: link.from, to: link.to, why })
    if (!from || !to) {
      drop('unknown item')
      continue
    }
    if (from === to) {
      drop('links an item to itself')
      continue
    }
    // Links between two existing items are the user's business; they may already exist too.
    if (!newIds.has(from) && !newIds.has(to)) {
      drop('neither item is new')
      continue
    }
    const pair = [from, to].sort().join('|')
    if (seenPairs.has(pair)) {
      drop('duplicate')
      continue
    }
    seenPairs.add(pair)
    plan.links.push({
      user_id: userId,
      from_item: from,
      to_item: to,
      reason: link.reason || null,
      source: 'ai',
    })
  }

  return plan
}
