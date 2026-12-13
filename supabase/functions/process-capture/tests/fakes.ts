import { CONTRACT } from '../contract.ts'
import type { GymSetInsert, Store } from '../pipeline.ts'
import type {
  CaptureRow,
  CategoryInsert,
  CategoryRow,
  ContextItem,
  ItemEventRow,
  ItemInsert,
  ItemLinkRow,
  ItemRow,
  LinkInsert,
  SorterOutput,
} from '../types.ts'

export const USER_ID = '00000000-0000-4000-8000-000000000001'
export const CAPTURE_ID = '00000000-0000-4000-8000-0000000000c1'

export function category(id: string, name: string, extra: Partial<CategoryRow> = {}): CategoryRow {
  return { id, name, scope: 'life', status: 'active', sort: 0, colour: null, icon: null, ...extra }
}

export const CATEGORIES: CategoryRow[] = [
  category('cat-work', 'Work', { sort: 0 }),
  category('cat-biz', 'Business ideas', { sort: 1 }),
  category('cat-acad', 'Academia', { sort: 2 }),
  category('cat-errands', 'Personal errands', { sort: 3 }),
  category('cat-aysegul', 'For Aysegul', { sort: 4 }),
  category('cat-others', 'For others', { sort: 5 }),
]

export function capture(extra: Partial<CaptureRow> = {}): CaptureRow {
  return {
    id: CAPTURE_ID,
    user_id: USER_ID,
    source: 'text',
    raw_text: 'call mum tonight, buy milk',
    url: null,
    audio_path: null,
    image_paths: null,
    transcript: null,
    summary: null,
    status: 'queued',
    error: null,
    created_at: '2026-12-09T08:15:00.000Z',
    updated_at: '2026-12-09T08:15:00.000Z',
    processed_at: null,
    ...extra,
  }
}

export function sorterOutput(extra: Partial<SorterOutput> = {}): SorterOutput {
  return {
    summary: 'You need to call your mum and buy milk.',
    items: [
      {
        ref: 'n1',
        kind: 'task',
        title: 'Call mum',
        body: null,
        category: 'For others',
        due_on: '2026-12-09',
        person: 'Mum',
        priority: 'normal',
        done: false,
        data: { effort: 'quick', recurring: null, url: null },
      },
      {
        ref: 'n2',
        kind: 'task',
        title: 'Buy milk',
        body: null,
        category: 'Personal errands',
        due_on: null,
        person: null,
        priority: 'normal',
        done: false,
        data: { effort: 'quick', recurring: null, url: null },
      },
    ],
    links: [],
    new_categories: [],
    ...extra,
  }
}

/**
 * The answer as Claude sends it (the contract's wire format): null becomes "", and every
 * kind's data fields are present under `<kind>_<field>`, filled only for the item's kind.
 * Strings are passed through untouched, so tests can feed in slips like "   ".
 */
export function toWire(output: SorterOutput) {
  const blank = Object.fromEntries(CONTRACT.kinds.flatMap((k) => Object.values(k.dataKeys).map((key) => [key, ''])))
  return {
    ...output,
    items: output.items.map((item) => {
      const keys = CONTRACT.kinds.find((k) => k.id === item.kind)?.dataKeys ?? {}
      const data = { ...blank }
      for (const [field, value] of Object.entries(item.data)) {
        if (keys[field]) data[keys[field]] = value === null ? '' : String(value)
      }
      return {
        ...item,
        body: item.body ?? '',
        due_on: item.due_on ?? '',
        person: item.person ?? '',
        done: item.done ?? false,
        data,
      }
    }),
  }
}

/** Ids "id-1", "id-2", ... in order. */
export function sequentialIds(prefix = 'id'): () => string {
  let n = 0
  return () => `${prefix}-${++n}`
}

/** An in-memory Store that behaves like the database for one user. */
export class FakeStore implements Store {
  readonly userId = USER_ID
  captures = new Map<string, CaptureRow>()
  categories: CategoryRow[] = []
  events: ItemEventRow[] = []
  items: ItemRow[] = []
  links: ItemLinkRow[] = []
  calls: string[] = []
  sortsToday = 0
  /** What relatedItems answers, and the texts it was asked about. */
  related: ContextItem[] = []
  relatedTexts: string[] = []
  /** Make a method throw, e.g. failOn = 'insertItems'. */
  failOn: string | null = null
  /** Files in the `photos` bucket, by path, and the paths asked for. */
  photos = new Map<string, Uint8Array>()
  photosLoaded: string[] = []
  /** The gym routine's exercise names, and the sets saved from dumps. */
  routineExercises: string[] = []
  gymSets: GymSetInsert[] = []

  constructor(init: { capture?: CaptureRow; categories?: CategoryRow[]; items?: ItemRow[] } = {}) {
    if (init.capture) this.captures.set(init.capture.id, init.capture)
    this.categories = [...(init.categories ?? [])]
    this.items = [...(init.items ?? [])]
  }

  private step(name: string) {
    this.calls.push(name)
    if (this.failOn === name) throw new Error(`${name} exploded`)
  }

  getCapture(id: string) {
    this.step('getCapture')
    const row = this.captures.get(id)
    return Promise.resolve(row ? { ...row } : null)
  }

  claimCapture(id: string, staleBefore: string) {
    this.step('claimCapture')
    const row = this.captures.get(id)
    if (!row) return Promise.resolve(null)
    const claimable =
      row.status === 'queued' ||
      row.status === 'failed' ||
      ((row.status === 'sorting' || row.status === 'transcribing') && row.updated_at < staleBefore)
    if (!claimable) return Promise.resolve(null)
    Object.assign(row, { status: 'sorting', error: null })
    return Promise.resolve({ ...row })
  }

  listCategories() {
    this.step('listCategories')
    return Promise.resolve(this.categories.map((c) => ({ ...c })))
  }

  insertCategories(rows: CategoryInsert[]) {
    this.step('insertCategories')
    const created = rows.map(({ user_id: _user, ...row }) => ({ ...row }) as CategoryRow)
    this.categories.push(...created)
    return Promise.resolve(created)
  }

  reviveCategories(ids: string[]) {
    this.step('reviveCategories')
    const revived = this.categories.filter((c) => ids.includes(c.id) && c.status === 'archived')
    for (const c of revived) c.status = 'suggested'
    return Promise.resolve(revived.map((c) => ({ ...c })))
  }

  recentCorrections(limit: number) {
    this.step('recentCorrections')
    return Promise.resolve(this.events.slice(0, limit))
  }

  recentOpenItems(limit: number, doneStatuses: string[], exceptCaptureId: string): Promise<ContextItem[]> {
    this.step('recentOpenItems')
    return Promise.resolve(
      this.items
        .filter((i) => i.capture_id !== exceptCaptureId && !doneStatuses.includes(i.status))
        .slice(0, limit)
        .map(({ id, kind, title, category_id }) => ({ id, kind, title, category_id })),
    )
  }

  relatedItems(dumpText: string): Promise<ContextItem[]> {
    this.relatedTexts.push(dumpText)
    try {
      this.step('relatedItems')
    } catch (error) {
      return Promise.reject(error)
    }
    return Promise.resolve(this.related)
  }

  deleteUnreviewedItems(captureId: string) {
    this.step('deleteUnreviewedItems')
    this.items = this.items.filter((i) => !(i.capture_id === captureId && !i.reviewed))
    return Promise.resolve()
  }

  insertItems(rows: ItemInsert[]) {
    this.step('insertItems')
    const created = rows.map((row) => ({
      ...row,
      pinned: false,
      created_at: '2026-12-09T08:16:00.000Z',
      updated_at: '2026-12-09T08:16:00.000Z',
      done_at: row.done_at,
    }))
    this.items.push(...created)
    return Promise.resolve(created)
  }

  insertLinks(rows: LinkInsert[]) {
    this.step('insertLinks')
    const created = rows.map((row, i) => ({
      id: `link-${this.links.length + i + 1}`,
      from_item: row.from_item,
      to_item: row.to_item,
      reason: row.reason,
      source: row.source,
    }))
    this.links.push(...created)
    return Promise.resolve(created)
  }

  itemsForCapture(captureId: string) {
    this.step('itemsForCapture')
    return Promise.resolve(this.items.filter((i) => i.capture_id === captureId))
  }

  linksForItems(itemIds: string[]) {
    this.step('linksForItems')
    return Promise.resolve(this.links.filter((l) => itemIds.includes(l.from_item) || itemIds.includes(l.to_item)))
  }

  finishCapture(id: string, summary: string, transcript?: string | null) {
    this.step('finishCapture')
    Object.assign(this.captures.get(id)!, {
      status: 'done',
      summary,
      error: null,
      processed_at: '2026-12-09T08:16:00.000Z',
      ...(transcript !== undefined ? { transcript } : {}),
    })
    return Promise.resolve()
  }

  loadPhoto(path: string) {
    this.photosLoaded.push(path)
    try {
      this.step('loadPhoto')
    } catch (error) {
      return Promise.reject(error)
    }
    const file = this.photos.get(path)
    return file ? Promise.resolve(file) : Promise.reject(new Error('Object not found'))
  }

  failCapture(id: string, error: string) {
    this.step('failCapture')
    Object.assign(this.captures.get(id)!, { status: 'failed', error })
    return Promise.resolve()
  }

  requeueCapture(id: string, note: string) {
    this.step('requeueCapture')
    Object.assign(this.captures.get(id)!, { status: 'queued', error: note })
    return Promise.resolve()
  }

  takeSortSlot(dailyLimit: number) {
    this.step('takeSortSlot')
    if (this.sortsToday >= dailyLimit) return Promise.resolve(false)
    this.sortsToday++
    return Promise.resolve(true)
  }

  // Not a step: most tests compare the order of the other calls.
  gymExercises() {
    if (this.failOn === 'gymExercises') return Promise.reject(new Error('gymExercises exploded'))
    return Promise.resolve([...this.routineExercises])
  }

  saveGymSets(rows: GymSetInsert[]) {
    this.step('saveGymSets')
    this.gymSets.push(...rows)
    return Promise.resolve(rows.reduce((n, r) => n + r.sets, 0))
  }
}

export function itemRow(extra: Partial<ItemRow> & { id: string; title: string }): ItemRow {
  return {
    user_id: USER_ID,
    capture_id: null,
    kind: 'task',
    body: null,
    category_id: 'cat-work',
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
