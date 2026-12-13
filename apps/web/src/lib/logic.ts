// Pure helpers for the views: what counts as done, what shows up in "Now", how items
// group, how dates read. No Supabase or React in here, so it is easy to test.
import { getKind, isDoneStatus, KINDS } from '@kuteos/core'
import type {
  CaptureRow,
  CategoryRow,
  DateOnly,
  ItemRow,
  KindDefinition,
  Timestamp,
} from '@kuteos/core'

/** Columns the app reads from `items` (everything except the server-only `embedding`). */
export const ITEM_COLUMNS =
  'id,user_id,capture_id,kind,title,body,category_id,status,due_on,person,priority,data,reviewed,pinned,created_at,updated_at,done_at'

/** How many items "Now" shows at most. */
export const NOW_LIMIT = 7
/** "Due soon" means due within this many days. */
export const NOW_WINDOW_DAYS = 7

export function isDone(item: Pick<ItemRow, 'kind' | 'status'>): boolean {
  return isDoneStatus(item.kind, item.status)
}

// ---------------------------------------------------------------------------
// Dates. Due dates are calendar dates ("YYYY-MM-DD") in the user's own timezone.
// ---------------------------------------------------------------------------

/** Today's date (or `d`'s) in the local timezone, as YYYY-MM-DD. */
export function localDate(d: Date = new Date()): DateOnly {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const dayNumber = (date: DateOnly) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000)

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return dayNumber(to) - dayNumber(from)
}

const asUtc = (date: DateOnly) => new Date(`${date}T00:00:00Z`)
const weekdayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })
const dayMonthFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayMonthYearFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export type DueTone = 'today' | 'soon' | 'later' | 'past'

/**
 * A calm label for a due date: "Today", "Tomorrow", "Fri", "12 Dec". Past dates read
 * "from Tue" rather than shouting "overdue".
 */
export function dueLabel(due: DateOnly, today: DateOnly): { text: string; tone: DueTone } {
  const diff = daysBetween(today, due)
  const sameYear = due.slice(0, 4) === today.slice(0, 4)
  const date = asUtc(due)
  const short = sameYear ? dayMonthFmt.format(date) : dayMonthYearFmt.format(date)
  if (diff === 0) return { text: 'Today', tone: 'today' }
  if (diff === 1) return { text: 'Tomorrow', tone: 'soon' }
  if (diff > 1 && diff < 7) return { text: weekdayFmt.format(date), tone: 'soon' }
  if (diff >= 7) return { text: short, tone: 'later' }
  if (diff === -1) return { text: 'from yesterday', tone: 'past' }
  if (diff > -7) return { text: `from ${weekdayFmt.format(date)}`, tone: 'past' }
  return { text: `from ${short}`, tone: 'past' }
}

const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const longFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** "just now", "12 min ago", "Today 14:03", "Yesterday 09:12", "Tue 3 Dec, 14:03". */
export function whenLabel(ts: Timestamp, now: Date = new Date()): string {
  const then = new Date(ts)
  const minutes = Math.round((now.getTime() - then.getTime()) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const days = daysBetween(localDate(then), localDate(now))
  const time = timeFmt.format(then)
  if (days === 0) return `Today ${time}`
  if (days === 1) return `Yesterday ${time}`
  return `${longFmt.format(then)}, ${time}`
}

/** "Tuesday 9 December" for the top of the Now view. */
export function todayHeading(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now)
}

// ---------------------------------------------------------------------------
// The "Now" view: pinned, due soon, or high priority. Open items only, a handful at
// most, and nothing long overdue pushing today's things off the screen.
// ---------------------------------------------------------------------------

function nowGroup(item: ItemRow, today: DateOnly): number | null {
  const daysToDue = item.due_on ? daysBetween(today, item.due_on) : null
  if (item.pinned) return 0
  if (daysToDue !== null && daysToDue >= -NOW_WINDOW_DAYS && daysToDue <= NOW_WINDOW_DAYS) return 1
  if (item.priority === 'high') return 2
  // Due long ago: still worth a gentle nudge, but after everything above.
  if (daysToDue !== null && daysToDue < -NOW_WINDOW_DAYS) return 3
  return null
}

/**
 * Whether an item belongs in the task lists (To do, Urgent, Today's "Next"): anything kept from
 * "Just sorted", and every task even before it is kept, so the lists show the real work while
 * the owner hasn't reviewed yet. New ideas, notes, articles and the like wait in the tray.
 */
export function inTaskLists(item: ItemRow): boolean {
  return item.reviewed || item.kind === 'task'
}

/** A change made from a task list also keeps a new item: editing it, moving it or ticking it is a review. */
export function keepPatch(item: ItemRow, patch: ItemPatch): ItemPatch {
  return item.reviewed || 'reviewed' in patch ? patch : { ...patch, reviewed: true }
}

/** How many of the newest new items the tray shows before "Show all". */
export const TRAY_PREVIEW = 5

/** Due today ranks first; yesterday ranks with tomorrow, and so on. */
const dueScore = (item: ItemRow, today: DateOnly) =>
  item.due_on ? Math.abs(daysBetween(today, item.due_on)) : Number.POSITIVE_INFINITY

const priorityRank = { high: 0, normal: 1, low: 2 } as const

export function nowItems(
  items: readonly ItemRow[],
  today: DateOnly,
  limit = NOW_LIMIT,
): { items: ItemRow[]; more: number } {
  const ranked = items
    .filter((item) => inTaskLists(item) && !isDone(item))
    .map((item) => ({ item, group: nowGroup(item, today) }))
    .filter((entry): entry is { item: ItemRow; group: number } => entry.group !== null)
    .sort(
      (a, b) =>
        a.group - b.group ||
        dueScore(a.item, today) - dueScore(b.item, today) ||
        priorityRank[a.item.priority] - priorityRank[b.item.priority] ||
        b.item.created_at.localeCompare(a.item.created_at),
    )
  return { items: ranked.slice(0, limit).map((e) => e.item), more: Math.max(0, ranked.length - limit) }
}

/** When "Now" holds fewer than this many items, "Next up" tops it up to this total. */
export const NEXT_UP_TARGET = 5

/**
 * "Next up": a few open, normal-priority tasks so Now isn't empty after a
 * typical dump. Oldest first so nothing rots. Skips anything already shown.
 */
export function nextUpItems(
  items: readonly ItemRow[],
  shown: readonly ItemRow[],
  target = NEXT_UP_TARGET,
): ItemRow[] {
  const room = target - shown.length
  if (room <= 0) return []
  const shownIds = new Set(shown.map((i) => i.id))
  return items
    .filter(
      (item) =>
        item.kind === 'task' &&
        item.priority === 'normal' &&
        item.status !== 'archived' &&
        !isDone(item) &&
        !shownIds.has(item.id),
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .slice(0, room)
}

// ---------------------------------------------------------------------------
// The To do page: what's urgent first, then every other open task by category.
// ---------------------------------------------------------------------------

/** An item due within this many days (or overdue) counts as urgent. */
export const URGENT_WITHIN_DAYS = 2

/** Pinned, high priority, overdue, or due within the next two days. Open items in the task lists only. */
export function isUrgent(item: ItemRow, today: DateOnly): boolean {
  if (!inTaskLists(item) || isDone(item) || item.status === 'archived') return false
  if (item.pinned || item.priority === 'high') return true
  return item.due_on !== null && daysBetween(today, item.due_on) <= URGENT_WITHIN_DAYS
}

/** Overdue first (oldest due date first), then pinned, then by due date, priority and age. */
function urgentOrder(today: DateOnly) {
  return (a: ItemRow, b: ItemRow) => {
    const overdue = (i: ItemRow) => (i.due_on !== null && daysBetween(today, i.due_on) < 0 ? 0 : 1)
    return (
      overdue(a) - overdue(b) ||
      (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') ||
      Number(b.pinned) - Number(a.pinned) ||
      priorityRank[a.priority] - priorityRank[b.priority] ||
      a.created_at.localeCompare(b.created_at)
    )
  }
}

/** Within a category: dated items first by date, then high before normal before low, oldest first. */
function restOrder(a: ItemRow, b: ItemRow): number {
  return (
    (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') ||
    priorityRank[a.priority] - priorityRank[b.priority] ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  )
}

export interface TodoGroup {
  /** A category id, or UNFILED. */
  key: string
  category: CategoryRow | null
  items: ItemRow[]
}

export interface TodoSections {
  urgent: ItemRow[]
  groups: TodoGroup[]
}

/**
 * Splits open work into "urgent" (any life item that is pinned, high priority or due soon) and
 * the rest: open tasks, kept or still new, grouped under their life category, in the categories' own order, with
 * Unfiled last. Reading items, ideas, notes and jobs have their own pages and only appear when
 * they are urgent. Empty categories are left out.
 */
export function todoSections(
  items: readonly ItemRow[],
  categories: readonly CategoryRow[],
  today: DateOnly,
): TodoSections {
  const life = items.filter((i) => getKind(i.kind)?.scope !== 'reading')
  const urgent = life.filter((i) => isUrgent(i, today)).sort(urgentOrder(today))
  const urgentIds = new Set(urgent.map((i) => i.id))
  const active = activeCategories(categories).filter((c) => c.scope === 'life')
  const activeIds = new Set(active.map((c) => c.id))
  const byKey = new Map<string, ItemRow[]>()
  for (const item of life) {
    if (item.kind !== 'task' || isDone(item) || urgentIds.has(item.id)) continue
    const key = categoryKey(item, activeIds)
    const list = byKey.get(key)
    if (list) list.push(item)
    else byKey.set(key, [item])
  }
  const groups: TodoGroup[] = []
  for (const category of active) {
    const list = byKey.get(category.id)
    if (list) groups.push({ key: category.id, category, items: list.sort(restOrder) })
  }
  const unfiled = byKey.get(UNFILED)
  if (unfiled) groups.push({ key: UNFILED, category: null, items: unfiled.sort(restOrder) })
  return { urgent, groups }
}

// ---------------------------------------------------------------------------
// Grouping for the Categories view.
// ---------------------------------------------------------------------------

export interface KindGroup {
  kind: KindDefinition | null
  id: string
  label: string
  items: ItemRow[]
}

/** Items grouped by kind, in registry order. Kinds the app doesn't know go last. */
export function groupByKind(items: readonly ItemRow[]): KindGroup[] {
  const groups = new Map<string, ItemRow[]>()
  for (const item of items) {
    const list = groups.get(item.kind) ?? []
    list.push(item)
    groups.set(item.kind, list)
  }
  const known: KindGroup[] = KINDS.filter((k) => groups.has(k.id)).map((k) => ({
    kind: k,
    id: k.id,
    label: k.plural,
    items: groups.get(k.id)!,
  }))
  const unknown: KindGroup[] = [...groups.keys()]
    .filter((id) => !getKind(id))
    .map((id) => ({ kind: null, id, label: id, items: groups.get(id)! }))
  return [...known, ...unknown]
}

/** Sort order inside a category: pinned, then by due date, then newest. */
export function compareItems(a: ItemRow, b: ItemRow): number {
  if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
  if (a.due_on && b.due_on && a.due_on !== b.due_on) return a.due_on.localeCompare(b.due_on)
  if (a.due_on && !b.due_on) return -1
  if (!a.due_on && b.due_on) return 1
  return b.created_at.localeCompare(a.created_at)
}

export const UNFILED = 'unfiled'

/**
 * Which category tab an item shows under. Items with no category, or in a category
 * that is only suggested or was dismissed, show under "Unfiled".
 */
export function categoryKey(item: Pick<ItemRow, 'category_id'>, active: ReadonlySet<string>): string {
  return item.category_id && active.has(item.category_id) ? item.category_id : UNFILED
}

export function activeCategories(categories: readonly CategoryRow[]): CategoryRow[] {
  return categories
    .filter((c) => c.status === 'active')
    .sort(
      (a, b) =>
        (a.scope === b.scope ? 0 : a.scope === 'life' ? -1 : 1) ||
        a.sort - b.sort ||
        a.name.localeCompare(b.name),
    )
}

// ---------------------------------------------------------------------------
// Reading view.
// ---------------------------------------------------------------------------

export const READING_STATUSES = ['unread', 'read', 'archived'] as const
export type ReadingStatus = (typeof READING_STATUSES)[number]

/** An article's status; anything unexpected counts as unread, so it can't disappear. */
export function readingStatus(item: Pick<ItemRow, 'status'>): ReadingStatus {
  return READING_STATUSES.find((s) => s === item.status) ?? 'unread'
}

/** The item's link, if it is one a browser can safely open. */
export function itemUrl(item: Pick<ItemRow, 'data'>): string | null {
  const url = item.data?.url
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null
}

export interface ReadingGroup {
  key: string
  label: string
  colour: string | null
  items: ItemRow[]
}

/** Articles with one status, by category: reading categories first, "Unfiled" last. */
export function readingGroups(
  items: readonly ItemRow[],
  categories: readonly CategoryRow[],
  status: ReadingStatus,
): ReadingGroup[] {
  const active = activeCategories(categories)
  const ids = new Set(active.map((c) => c.id))
  const byKey = new Map<string, ItemRow[]>()
  for (const item of items) {
    if (item.kind !== 'article' || readingStatus(item) !== status) continue
    const key = categoryKey(item, ids)
    byKey.set(key, [...(byKey.get(key) ?? []), item])
  }
  const ordered = [...active.filter((c) => c.scope === 'reading'), ...active.filter((c) => c.scope !== 'reading')]
  const groups = ordered.map((c) => ({ key: c.id, label: c.name, colour: c.colour }))
  return [...groups, { key: UNFILED, label: 'Unfiled', colour: null }].flatMap((g) => {
    const list = byKey.get(g.key)
    return list ? [{ ...g, items: list.sort(compareItems) }] : []
  })
}

// ---------------------------------------------------------------------------
// Jobs board.
// ---------------------------------------------------------------------------

/** Columns from left to right, and the stages each one holds. */
const JOB_COLUMNS: { id: string; label: string; stages: string[] }[] = [
  { id: 'saved', label: 'Saved', stages: ['saved'] },
  { id: 'applying', label: 'Applying', stages: ['applying'] },
  { id: 'applied', label: 'Applied', stages: ['applied'] },
  { id: 'interview', label: 'Interview', stages: ['interview'] },
  { id: 'offer', label: 'Offer / closed', stages: ['offer', 'closed'] },
]
const JOB_STAGES = JOB_COLUMNS.flatMap((c) => c.stages)

/** A job's stage; anything unexpected counts as saved, so it can't disappear. */
export function jobStage(item: Pick<ItemRow, 'status'>): string {
  return JOB_STAGES.includes(item.status) ? item.status : 'saved'
}

/** The stage after this one; null once closed. */
export function nextJobStage(stage: string): string | null {
  return JOB_STAGES[JOB_STAGES.indexOf(stage) + 1] ?? null
}

export interface JobColumn {
  id: string
  label: string
  items: ItemRow[]
}

/** Jobs by stage: pinned, then nearest deadline, then newest. Closed ones sink to the bottom. */
export function jobColumns(items: readonly ItemRow[]): JobColumn[] {
  const jobs = items.filter((i) => i.kind === 'job').sort(compareItems)
  return JOB_COLUMNS.map(({ id, label, stages }) => ({
    id,
    label,
    items: stages.flatMap((stage) => jobs.filter((i) => jobStage(i) === stage)),
  }))
}

// ---------------------------------------------------------------------------
// Changes to an item.
// ---------------------------------------------------------------------------

export type ItemPatch = Partial<
  Pick<
    ItemRow,
    | 'title'
    | 'body'
    | 'category_id'
    | 'kind'
    | 'status'
    | 'due_on'
    | 'person'
    | 'priority'
    | 'reviewed'
    | 'pinned'
    | 'done_at'
    | 'data'
  >
>

/** Marks an item done (the kind's first finished status) or open again (its first status). */
export function donePatch(item: ItemRow, done: boolean, now: Date = new Date()): ItemPatch {
  const kind = getKind(item.kind)
  if (!kind) return {}
  if (done) return { status: kind.doneStatuses[0] ?? item.status, done_at: now.toISOString() }
  return { status: kind.statuses[0], done_at: null }
}

/** Sets a status and keeps `done_at` in step with it. */
export function statusPatch(item: ItemRow, status: string, now: Date = new Date()): ItemPatch {
  const done = isDoneStatus(item.kind, status)
  return { status, done_at: done ? (item.done_at ?? now.toISOString()) : null }
}

/** Changes the kind and moves the status onto one the new kind has. */
export function kindPatch(item: ItemRow, kindId: string, now: Date = new Date()): ItemPatch {
  const kind = getKind(kindId)
  if (!kind) return {}
  if (kind.statuses.includes(item.status)) {
    return { kind: kindId, ...statusPatch({ ...item, kind: kindId }, item.status, now) }
  }
  const wasDone = isDone(item)
  const status = wasDone ? (kind.doneStatuses[0] ?? kind.statuses[0]) : kind.statuses[0]
  return { kind: kindId, ...statusPatch({ ...item, kind: kindId }, status, now) }
}

export interface ItemEventInsert {
  item_id: string
  item_title: string
  field: string
  old_value: unknown
  new_value: unknown
}

/**
 * The corrections the sorter learns from: a moved category or a changed kind.
 * Category values are stored as `{ id, name }` so the sorter can read them without a
 * lookup (and still makes sense after a category is renamed or deleted).
 */
export function correctionEvents(
  item: ItemRow,
  patch: ItemPatch,
  categories: readonly CategoryRow[],
): ItemEventInsert[] {
  const events: ItemEventInsert[] = []
  const title = patch.title ?? item.title
  const category = (id: string | null) =>
    id ? { id, name: categories.find((c) => c.id === id)?.name ?? null } : null
  if (patch.category_id !== undefined && patch.category_id !== item.category_id) {
    events.push({
      item_id: item.id,
      item_title: title,
      field: 'category_id',
      old_value: category(item.category_id),
      new_value: category(patch.category_id),
    })
  }
  if (patch.kind !== undefined && patch.kind !== item.kind) {
    events.push({
      item_id: item.id,
      item_title: title,
      field: 'kind',
      old_value: item.kind,
      new_value: patch.kind,
    })
  }
  return events
}

// ---------------------------------------------------------------------------
// Captures (brain dumps).
// ---------------------------------------------------------------------------

/** The sorter can claim a dump again once it has been "sorting" this long (it probably crashed). */
export const STALE_SORT_MS = 10 * 60_000

export interface CaptureState {
  label: string
  tone: 'busy' | 'waiting' | 'done' | 'failed'
  canRetry: boolean
}

/**
 * How a dump reads in the app. `inFlight` means this device is waiting on a
 * `process-capture` call for it right now (the call takes 20–60 s).
 */
/** A voice dump with no words: kept as audio only, since there is nothing to sort. */
export function isAudioOnly(capture: CaptureRow): boolean {
  return (
    capture.source === 'voice' &&
    Boolean(capture.audio_path) &&
    !(capture.transcript ?? capture.raw_text ?? '').trim() &&
    capture.status !== 'done'
  )
}

/**
 * A dump of photographed pages. The sorter reads the photos and sorts what they say in
 * one go, so in the app it is "read" rather than "sorted".
 */
export function isPhotoDump(capture: CaptureRow): boolean {
  return capture.source === 'photo' && Boolean(capture.image_paths?.length)
}

/**
 * The change that gives an audio-only dump the words the user typed in, ready to be
 * sorted. Null when there is nothing to save (no words, or the dump already has some).
 */
export function transcriptPatch(
  capture: CaptureRow,
  text: string,
): Pick<CaptureRow, 'transcript' | 'status' | 'error'> | null {
  const transcript = text.trim()
  if (!transcript || !isAudioOnly(capture)) return null
  return { transcript, status: 'queued', error: null }
}

export function captureState(
  capture: CaptureRow,
  inFlight: boolean,
  itemCount: number,
  now: Date = new Date(),
): CaptureState {
  if (capture.status === 'done') {
    const n = itemCount === 1 ? '1 item' : `${itemCount} items`
    return { label: `Sorted · ${n}`, tone: 'done', canRetry: false }
  }
  // No words came with it: the server writes the recording out, then sorts it.
  if (isAudioOnly(capture)) {
    if (inFlight) return { label: 'Writing out…', tone: 'busy', canRetry: false }
    if (capture.status === 'failed') return { label: "Couldn't write this out", tone: 'failed', canRetry: true }
    return { label: 'Saved as audio only', tone: 'waiting', canRetry: true }
  }
  const photo = isPhotoDump(capture)
  if (inFlight) return { label: photo ? 'Reading…' : 'Sorting…', tone: 'busy', canRetry: false }
  if (capture.status === 'failed') {
    return { label: photo ? "Couldn't read this one" : "Couldn't sort this one", tone: 'failed', canRetry: true }
  }
  if (capture.status === 'transcribing' || capture.status === 'sorting') {
    if (now.getTime() - Date.parse(capture.updated_at) > STALE_SORT_MS) {
      return { label: 'Taking longer than usual', tone: 'waiting', canRetry: true }
    }
    const label = capture.status === 'sorting' ? (photo ? 'Reading…' : 'Sorting…') : 'Transcribing…'
    return { label, tone: 'busy', canRetry: false }
  }
  return { label: photo ? 'Waiting to be read' : 'Waiting to be sorted', tone: 'waiting', canRetry: true }
}

/**
 * What the button on an unsorted dump says. A photo dump that is waiting, such as one saved
 * before Kuteos could read photos, is read only when asked, since each reading is a sort.
 */
export function retryLabel(capture: CaptureRow): string {
  if (capture.status === 'failed') return 'Try again'
  if (isAudioOnly(capture)) return 'Write it out'
  return isPhotoDump(capture) ? 'Read now' : 'Sort now'
}

/** Whether a finished photo dump can be sent back to be read again. */
export function canReRead(capture: CaptureRow, inFlight: boolean): boolean {
  return isPhotoDump(capture) && capture.status === 'done' && !inFlight
}

/**
 * The change that queues a finished photo dump to be read again from its photos.
 * Null for anything else (non-photo dumps, or ones not yet done).
 */
export function reReadPatch(capture: CaptureRow): Pick<CaptureRow, 'status' | 'error'> | null {
  if (!isPhotoDump(capture) || capture.status !== 'done') return null
  return { status: 'queued', error: null }
}

/** Why a saved dump is still waiting (the daily limit), in words meant for the user. */
export function waitingNote(capture: CaptureRow): string | null {
  return capture.status === 'queued' ? capture.error : null
}

// ---------- Paging back through dumps ----------

/** Dumps are fetched this many at a time, newest first. */
export const CAPTURE_PAGE = 200

/** A dump's place in the list: newest first, and by id when two share a time (the server's order). */
export interface CaptureCursor {
  id: string
  created_at: Timestamp
}

/**
 * A timestamp as microseconds, so "…00.5+00:00" and "…00.500000Z" compare equal.
 * Postgres keeps microseconds, which `Date.parse` alone would drop.
 */
function micros(ts: Timestamp): number {
  const ms = Date.parse(ts)
  const fraction = /\.(\d+)/.exec(ts)?.[1] ?? ''
  return ms * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6))
}

/** True when `a` comes after `b` in the list, that is, it is older. */
export function isOlderCapture(a: CaptureCursor, b: CaptureCursor): boolean {
  const ta = micros(a.created_at)
  const tb = micros(b.created_at)
  return ta < tb || (ta === tb && a.id < b.id)
}

/** The oldest dump loaded: "Load older" carries on after it. */
export function oldestCapture<T extends CaptureCursor>(captures: readonly T[]): T | null {
  let oldest: T | null = null
  for (const c of captures) if (!oldest || isOlderCapture(c, oldest)) oldest = c
  return oldest
}

/** A PostgREST `or` filter for the dumps older than `cursor`. */
export function olderThanFilter(cursor: CaptureCursor): string {
  const at = `"${cursor.created_at}"`
  return `created_at.lt.${at},and(created_at.eq.${at},id.lt.${cursor.id})`
}

/**
 * How many dumps are still on the server past the last page fetched. `count` is the
 * server's count of rows matching that page's filter; `kept` how many of them were kept.
 */
export function olderLeft(count: number | null, fetched: number, kept: number, pageSize = CAPTURE_PAGE): number {
  if (fetched < pageSize) return 0
  // Without a count, assume there is more so the button stays.
  return count === null ? 1 : Math.max(0, count - kept)
}

/**
 * After a refresh: keeps older dumps loaded with "Load older" that the refresh didn't
 * reach (one finished while it was running), so a refresh never folds the list back.
 */
export function keepOlderPages<T extends CaptureCursor>(
  fresh: T[],
  older: number,
  current: readonly T[],
): { captures: T[]; older: number } {
  const edge = oldestCapture(fresh)
  // The server has nothing older, so anything else in memory is gone.
  if (!edge || older === 0) return { captures: fresh, older }
  const ids = new Set(fresh.map((c) => c.id))
  const extra = current.filter((c) => !ids.has(c.id) && isOlderCapture(c, edge))
  return { captures: [...fresh, ...extra], older: Math.max(0, older - extra.length) }
}

/** "N so far", counting the dumps not loaded yet. */
export function dumpCount(loaded: number, older: number): string {
  const n = loaded + older
  return n ? `${n} so far` : ''
}

/** Newest first. */
export function byNewest<T extends { created_at: Timestamp }>(a: T, b: T): number {
  return b.created_at.localeCompare(a.created_at)
}

// ---------- Link dumps ----------

/** Longer than this around a link, the dump is a brain dump that happens to mention one. */
const MAX_LINK_NOTE = 280

/** The link in a dump that is one pasted link, alone or with a short note; else null. */
export function dumpLink(text: string): string | null {
  const found = text.match(/https?:\/\/[^\s<>"]+/gi)
  if (found?.length !== 1) return null
  let url = found[0].replace(/[.,;:!?'\]}]+$/, '')
  // A closing bracket belongs to the link only if it was opened inside it.
  while (url.endsWith(')') && url.split(')').length > url.split('(').length) url = url.slice(0, -1).replace(/[.,;:!?]+$/, '')
  if (text.trim().length - url.length > MAX_LINK_NOTE) return null
  try {
    return new URL(url).hostname.includes('.') ? url : null
  } catch {
    return null
  }
}

/** A short host label for a link, e.g. "example.substack.com". */
export function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url
  } catch {
    return url
  }
}

// ---------------------------------------------------------------------------
// Where each kind of item lives
// ---------------------------------------------------------------------------

/** The page each kind of item lives on; its "New from your dumps" list is there too. */
export const KIND_PLACES: Readonly<Record<string, { label: string; href: string; one: string; many: string }>> = {
  task: { label: 'To do', href: '#now', one: 'to-do', many: 'to-dos' },
  note: { label: 'Categories', href: '#categories', one: 'note', many: 'notes' },
  idea: { label: 'Ideas', href: '#ideas', one: 'idea', many: 'ideas' },
  job: { label: 'Jobs', href: '#jobs', one: 'job', many: 'jobs' },
  article: { label: 'Read', href: '#reading', one: 'article', many: 'articles' },
  quote: { label: 'Quotes', href: '#quotes', one: 'quote', many: 'quotes' },
  book: { label: 'Shelf', href: '#shelf', one: 'book', many: 'books' },
}

export interface NewElsewhere {
  kind: string
  count: number
  /** "1 quote", "2 articles" */
  what: string
  label: string
  href: string
}

/** New items from dumps that live on other pages than these kinds', by page, in KIND_PLACES order. */
export function newElsewhere(items: readonly ItemRow[], kinds: readonly string[]): NewElsewhere[] {
  const counts = new Map<string, number>()
  for (const item of items) {
    if (item.reviewed || kinds.includes(item.kind) || !KIND_PLACES[item.kind]) continue
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1)
  }
  return Object.keys(KIND_PLACES)
    .filter((kind) => counts.has(kind))
    .map((kind) => {
      const count = counts.get(kind)!
      const { label, href, one, many } = KIND_PLACES[kind]
      return { kind, count, what: `${count} ${count === 1 ? one : many}`, label, href }
    })
}
