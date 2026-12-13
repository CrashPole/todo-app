// The signed-in user's data and every change to it.
//
// - Opening: the IndexedDB cache is shown first, then the server's copy replaces it.
// - Live sync: Supabase Realtime pushes inserts, updates and deletes from other devices;
//   after a dropped connection (or the app coming back to the foreground) everything is
//   fetched again, because Realtime doesn't replay what was missed.
// - Changes show at once (optimistic) and are rolled back to the server's copy if the
//   write fails.
import { addDays, BUILT_IN_HABITS, cleanHabitName, DEFAULT_CATEGORIES, missingBuiltIns, todayIn } from '@kuteos/core'
import type {
  CaptureRow,
  CategoryRow,
  DateOnly,
  GratitudeRow,
  JournalForm,
  JournalRow,
  HabitLogRow,
  HabitRow,
  ItemLinkRow,
  ItemRow,
  MatchedItem,
  ProfileRow,
} from '@kuteos/core'
import { FunctionsHttpError, type RealtimeChannel } from '@supabase/supabase-js'
import { useSyncExternalStore } from 'react'
import { clearSnapshots, readSnapshot, writeSnapshot } from './cache.ts'
import { categoryPatch, cleanCategoryName, nextCategorySort } from './categories.ts'
import { cleanLines, GRATITUDE_DAYS, GRATITUDE_SOURCE, sameLines } from './gratitude.ts'
import { cleanEntry, entryAsDump, firstOfDay, JOURNAL_DAYS, JOURNAL_SOURCE } from './journal.ts'
import { embedAll, type EmbedResult } from './embed.ts'
import {
  CAPTURE_PAGE,
  correctionEvents,
  donePatch,
  keepPatch,
  dumpLink,
  isOlderCapture,
  ITEM_COLUMNS,
  keepOlderPages,
  oldestCapture,
  olderLeft,
  olderThanFilter,
  reReadPatch,
  transcriptPatch,
  type CaptureCursor,
  type ItemPatch,
} from './logic.ts'
import {
  deleteEntry,
  errorMessage,
  flushEntries,
  isDuplicate,
  listEntries,
  putEntry,
  retryDelay,
  summarize,
  type OutboxEntry,
  type OutboxSummary,
} from './outbox.ts'
import { deviceTimeZone, profilePatch, type ProfileEdit } from './profile.ts'
import { otherEnd, RELATED_LIMIT, RELATED_SIMILARITY, samePair } from './related.ts'
import { audioContentType, audioExtension, type Recording } from './voice.ts'
import { MAX_PHOTOS, PHOTO_URL_TTL_MS, photoPaths, splitCachedUrls, type CachedPhotoUrl } from './photo.ts'
import { supabase } from './supabase.ts'
import { quoteFields } from './quotes.ts'
import { taskFields, type NewTask } from './todo.ts'
import { articleFromPick, type PaperFeedback, type PaperPick } from './papers.ts'
import type { BookFormat, ShelfStatus } from './shelf.ts'
import { showToast } from './toast.ts'

export type SyncState = 'idle' | 'connecting' | 'live' | 'offline'

export interface State {
  userId: string | null
  categories: CategoryRow[]
  items: ItemRow[]
  /** Dumps, newest first, a page at a time: older ones come in with "Load older". */
  captures: CaptureRow[]
  /** How many dumps are on the server past the oldest one loaded (as of the last fetch). */
  olderCaptures: number
  /** Connections between items. */
  links: ItemLinkRow[]
  /** Habits, archived ones included (they keep their history). */
  habits: HabitRow[]
  /** Habit logs from the last HABIT_LOG_DAYS days, newest first. */
  habitLogs: HabitLogRow[]
  /** Gratitude entries of the last GRATITUDE_DAYS days, newest first. Private: only ever read and written here. */
  gratitude: GratitudeRow[]
  /** Journal entries of the last JOURNAL_DAYS days, newest first. Private: only ever read and written here. */
  journal: JournalRow[]
  /** Settings. Null until loaded, or if the server doesn't have the profiles table yet. */
  profile: ProfileRow | null
  /** Data (cached or fresh) is in. */
  ready: boolean
  /** The server has answered at least once since sign-in. */
  fresh: boolean
  sync: SyncState
  /** Set when the server doesn't have Kuteos 2's tables yet (the migration hasn't run). */
  setupError: string | null
  /** Dumps this device is waiting on a `process-capture` call for, by capture id. */
  sorting: Record<string, true>
  /** Dumps kept on this device until they upload. */
  outbox: OutboxSummary[]
}

const EMPTY: State = {
  userId: null,
  categories: [],
  items: [],
  captures: [],
  olderCaptures: 0,
  links: [],
  habits: [],
  habitLogs: [],
  gratitude: [],
  journal: [],
  profile: null,
  ready: false,
  fresh: false,
  sync: 'idle',
  setupError: null,
  sorting: {},
  outbox: [],
}

let state: State = EMPTY
const listeners = new Set<() => void>()
/** Bumped on every sign-in/sign-out so late answers for a previous user are dropped. */
let generation = 0
let channel: RealtimeChannel | null = null
/**
 * Habits have their own channel, joined once their tables answer, so a server without
 * the habits migration yet still syncs everything else.
 */
let habitChannel: RealtimeChannel | null = null
/** Likewise for gratitude entries, so a server without that migration still syncs the rest. */
let gratitudeChannel: RealtimeChannel | null = null
/** And for journal entries. */
let journalChannel: RealtimeChannel | null = null
let lastRefresh = 0
const photoUrlCache = new Map<string, CachedPhotoUrl>()

function setState(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
  scheduleSave()
}

export function getState(): State {
  return state
}

export function useAppState(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

let saveTimer: ReturnType<typeof setTimeout> | undefined

function scheduleSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const { userId, ready, categories, items, captures, links, habits, habitLogs, gratitude, journal, profile } = state
    if (!userId || !ready) return
    void writeSnapshot(userId, {
      categories,
      items,
      captures,
      links,
      habits,
      habitLogs,
      gratitude,
      journal,
      profile,
      savedAt: new Date().toISOString(),
    })
  }, 500)
}

// ---------------------------------------------------------------------------
// Opening and closing a user's data
// ---------------------------------------------------------------------------

/** Shows this user's cached data. Safe to call before sign-in is confirmed. */
export function openUser(userId: string): void {
  if (state.userId === userId) return
  reset()
  const gen = generation
  state = { ...EMPTY, userId }
  listeners.forEach((l) => l())
  void loadOutbox()
  void readSnapshot(userId).then((snapshot) => {
    if (gen !== generation || !snapshot || state.fresh) return
    setState({
      categories: snapshot.categories,
      items: snapshot.items,
      captures: snapshot.captures,
      links: snapshot.links ?? [],
      habits: snapshot.habits ?? [],
      habitLogs: snapshot.habitLogs ?? [],
      gratitude: snapshot.gratitude ?? [],
      journal: snapshot.journal ?? [],
      profile: snapshot.profile ?? null,
      ready: true,
    })
  })
}

/** Fetches from the server and starts live sync. Call once sign-in is confirmed. */
export function connect(): void {
  const userId = state.userId
  if (!userId || channel) return
  setState({ sync: 'connecting' })
  void refresh().then(queueEmbedding)
  void flushOutbox()
  channel = subscribe(userId, TABLES)
  window.addEventListener('online', onWake)
  document.addEventListener('visibilitychange', onWake)
}

/** Stops sync and forgets the data in memory (and on this device when `forget` is set). */
export async function closeUser(forget = false): Promise<void> {
  reset()
  if (forget) await clearSnapshots()
}

function reset() {
  generation++
  clearTimeout(saveTimer)
  clearTimeout(offlineTimer)
  clearTimeout(retryTimer)
  for (const ch of [channel, habitChannel, gratitudeChannel, journalChannel]) if (ch) void supabase.removeChannel(ch)
  channel = null
  habitChannel = null
  gratitudeChannel = null
  journalChannel = null
  window.removeEventListener('online', onWake)
  document.removeEventListener('visibilitychange', onWake)
  photoUrlCache.clear()
  state = EMPTY
  listeners.forEach((l) => l())
}

function onWake() {
  if (document.visibilityState !== 'visible') return
  if (state.outbox.length) void flushOutbox()
  if (Date.now() - lastRefresh > 15_000) void refresh()
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

interface DbError {
  code?: string
  message: string
}

const isMissingTable = (e: unknown) => {
  const code = (e as DbError | null)?.code
  return code === 'PGRST205' || code === '42P01'
}

async function fetchCategories(): Promise<CategoryRow[]> {
  const { data, error } = await supabase.from('categories').select('*').order('sort')
  if (error) throw error
  return data as CategoryRow[]
}

async function fetchItems(): Promise<ItemRow[]> {
  const page = 1000
  const all: ItemRow[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from('items')
      .select(ITEM_COLUMNS)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + page - 1)
    if (error) throw error
    all.push(...(data as unknown as ItemRow[]))
    if (data.length < page) return all
  }
}

/** One page of dumps, newest first, after `after` when given. `count` is how many match in all. */
function capturesPage(after: CaptureCursor | null) {
  let query = supabase
    .from('captures')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(CAPTURE_PAGE)
  if (after) query = query.or(olderThanFilter(after))
  return query
}

/**
 * The newest page of dumps, and on down to `until` (the oldest one loaded), so a refresh
 * keeps every page already brought in with "Load older". `older` is how many are left
 * on the server past those.
 */
async function fetchCaptures(until: CaptureCursor | null): Promise<{ captures: CaptureRow[]; older: number }> {
  const all: CaptureRow[] = []
  for (let after: CaptureCursor | null = null; ; ) {
    const { data, error, count } = await capturesPage(after)
    if (error) throw error
    const rows = data as CaptureRow[]
    // The first page is kept whole; later ones only down to `until`.
    const kept = after && until ? rows.filter((r) => !isOlderCapture(r, until)) : rows
    all.push(...kept)
    const last = rows.at(-1)
    if (rows.length < CAPTURE_PAGE || !until || !last || !isOlderCapture(until, last)) {
      return { captures: all, older: olderLeft(count, rows.length, kept.length) }
    }
    after = last
  }
}

let loadingOlder: Promise<boolean> | null = null

/** Brings in the next page of older dumps. False if there was nothing to load or it failed. */
export function loadOlderCaptures(): Promise<boolean> {
  loadingOlder ??= doLoadOlder().finally(() => {
    loadingOlder = null
  })
  return loadingOlder
}

async function doLoadOlder(): Promise<boolean> {
  const gen = generation
  const cursor = oldestCapture(state.captures)
  if (!cursor || !state.olderCaptures) return false
  const { data, error, count } = await capturesPage(cursor)
  if (gen !== generation) return false
  if (error) {
    console.warn('Kuteos: could not load older dumps', error)
    showToast("Couldn't load older dumps. Check your connection and try again.")
    return false
  }
  const rows = data as CaptureRow[]
  const known = new Set(state.captures.map((c) => c.id))
  setState({
    captures: [...state.captures, ...rows.filter((r) => !known.has(r.id))],
    olderCaptures: olderLeft(count, rows.length, rows.length),
  })
  return true
}

async function fetchLinks(): Promise<ItemLinkRow[]> {
  const page = 1000
  const all: ItemLinkRow[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from('item_links')
      .select('*')
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + page - 1)
    if (error) throw error
    all.push(...(data as ItemLinkRow[]))
    if (data.length < page) return all
  }
}

/** How far back habit logs are loaded: enough for a year of streaks and "this month last year". */
export const HABIT_LOG_DAYS = 400

/** The owner's time zone: the one in Settings, or the device's until that loads. */
export function ownerTimeZone(): string {
  return state.profile?.time_zone ?? timeZone() ?? 'UTC'
}

/** Today in the owner's time zone. */
export function habitToday(): string {
  return todayIn(ownerTimeZone())
}

async function fetchHabits(): Promise<HabitRow[]> {
  const { data, error } = await supabase.from('habits').select('*').order('sort').order('created_at')
  if (error) throw error
  return data as HabitRow[]
}

async function fetchHabitLogs(): Promise<HabitLogRow[]> {
  const since = addDays(habitToday(), -HABIT_LOG_DAYS)
  const page = 1000
  const all: HabitLogRow[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from('habit_logs')
      .select('*')
      .gte('local_date', since)
      .order('local_date', { ascending: false })
      .order('id')
      .range(from, from + page - 1)
    if (error) throw error
    all.push(...(data as HabitLogRow[]))
    if (data.length < page) return all
  }
}

/** Habits and their recent logs; null while the server doesn't have the habits tables yet. */
async function fetchHabitData(): Promise<{ habits: HabitRow[]; logs: HabitLogRow[] } | null> {
  try {
    const [habits, logs] = await Promise.all([fetchHabits(), fetchHabitLogs()])
    return { habits, logs }
  } catch (e) {
    if (isMissingTable(e)) return null
    throw e
  }
}

/** First open: give the user the built-in habits they don't have yet. */
async function seedHabits(habits: HabitRow[]): Promise<HabitRow[]> {
  const missing = missingBuiltIns(habits)
  if (!missing.length) return habits
  const rows = missing.map((b) => ({
    key: b.key,
    name: b.name,
    cadence: b.cadence,
    weekly_target: b.weekly_target,
    weekly_measure: b.weekly_measure,
    unit: b.unit,
    routine: b.routine,
    source: b.source,
    sort: BUILT_IN_HABITS.indexOf(b),
  }))
  const { data, error } = await supabase.from('habits').insert(rows).select('*')
  // Another device added them a moment ago: use those.
  if (error?.code === '23505') return fetchHabits()
  if (error) throw error
  return [...habits, ...(data as HabitRow[])].sort((a, b) => a.sort - b.sort)
}

/** Gratitude entries of the last GRATITUDE_DAYS days; null while the server doesn't have the table yet. */
async function fetchGratitude(): Promise<GratitudeRow[] | null> {
  const since = addDays(habitToday(), -GRATITUDE_DAYS)
  const { data, error } = await supabase
    .from('gratitude_entries')
    .select('*')
    .gte('local_date', since)
    .order('local_date', { ascending: false })
  if (error) {
    if (isMissingTable(error)) return null
    throw error
  }
  return data as GratitudeRow[]
}

/** Journal entries of the last JOURNAL_DAYS days; null while the server doesn't have the table yet. */
async function fetchJournal(): Promise<JournalRow[] | null> {
  const since = addDays(habitToday(), -JOURNAL_DAYS)
  const { data, error } = await supabase
    .from('journal_entries')
    .select('*')
    .gte('local_date', since)
    .order('local_date', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) {
    if (isMissingTable(error)) return null
    throw error
  }
  return data as JournalRow[]
}

async function fetchProfile(): Promise<ProfileRow | null> {
  const { data, error } = await supabase.from('profiles').select('*').maybeSingle()
  if (error) throw error
  return data as ProfileRow | null
}

/** First visit: create the settings row with this device's time zone. */
async function createProfile(): Promise<ProfileRow | null> {
  const { data, error } = await supabase.from('profiles').insert({ time_zone: deviceTimeZone() }).select('*').single()
  // Another device made it a moment ago: use that one.
  if (error?.code === '23505') return fetchProfile()
  if (error) throw error
  return data as ProfileRow
}

/**
 * The user's settings, created on first open. Settings are optional for the rest of the
 * app: if they can't be loaded (say the profiles migration isn't applied yet), the
 * copy in memory is kept and everything else still works.
 */
async function loadProfile(): Promise<ProfileRow | null | undefined> {
  try {
    return (await fetchProfile()) ?? (await createProfile())
  } catch (e) {
    console.warn('Kuteos: could not load settings', e)
    return undefined
  }
}

/** First visit: give the user the default categories. */
async function seedCategories(): Promise<CategoryRow[]> {
  const rows = DEFAULT_CATEGORIES.map((c, i) => ({
    name: c.name,
    scope: c.scope,
    colour: c.colour,
    icon: c.icon,
    status: 'active' as const,
    sort: i,
  }))
  const { data, error } = await supabase.from('categories').insert(rows).select('*')
  // Another device seeded them a moment ago: use those.
  if (error?.code === '23505') return fetchCategories()
  if (error) throw error
  return data as CategoryRow[]
}

/** Prepares new, edited and older items for "related" search. Nothing waits for it. */
async function embedItems(): Promise<void> {
  const gen = generation
  if (!state.fresh) return
  await embedAll(async () => {
    if (gen !== generation) return null
    const { data, error } = await supabase.functions.invoke<EmbedResult>('embed', { body: {} })
    if (error) console.warn('Kuteos: could not prepare related items', error)
    return error ? null : data
  })
}

let embedding: Promise<void> = Promise.resolve()

/** Runs `embedItems` after any run already going, so two never embed the same items at once. */
function queueEmbedding(): void {
  embedding = embedding.then(embedItems).catch((e) => console.warn('Kuteos: could not prepare related items', e))
}

let refreshing: { gen: number; promise: Promise<void> } | null = null

/** Replaces everything in memory with the server's copy. Concurrent calls share one fetch. */
export function refresh(): Promise<void> {
  if (refreshing?.gen === generation) return refreshing.promise
  const entry = {
    gen: generation,
    promise: doRefresh().finally(() => {
      if (refreshing === entry) refreshing = null
    }),
  }
  refreshing = entry
  return entry.promise
}

async function doRefresh(): Promise<void> {
  const gen = generation
  const userId = state.userId
  if (!userId) return
  try {
    let [categories, items, dumps, links, habitData, gratitude, journal, profile] = await Promise.all([
      fetchCategories(),
      fetchItems(),
      fetchCaptures(oldestCapture(state.captures)),
      fetchLinks(),
      fetchHabitData(),
      fetchGratitude(),
      fetchJournal(),
      loadProfile(),
    ])
    if (gen !== generation) return
    if (categories.length === 0) categories = await seedCategories()
    if (habitData) habitData.habits = await seedHabits(habitData.habits)
    if (gen !== generation) return
    lastRefresh = Date.now()
    const { captures, older } = keepOlderPages(dumps.captures, dumps.older, state.captures)
    if (habitData && !habitChannel && channel) habitChannel = subscribe(userId, HABIT_TABLES, 'kuteos-habits')
    if (gratitude && !gratitudeChannel && channel) {
      gratitudeChannel = subscribe(userId, GRATITUDE_TABLES, 'kuteos-gratitude')
    }
    if (journal && !journalChannel && channel) journalChannel = subscribe(userId, JOURNAL_TABLES, 'kuteos-journal')
    setState({
      categories,
      items,
      captures,
      olderCaptures: older,
      links,
      habits: habitData?.habits ?? [],
      habitLogs: habitData?.logs ?? [],
      gratitude: gratitude ?? [],
      journal: journal ?? [],
      profile: profile === undefined ? state.profile : newerProfile(state.profile, profile),
      ready: true,
      fresh: true,
      setupError: null,
    })
  } catch (e) {
    if (gen !== generation) return
    if (isMissingTable(e)) {
      setState({
        ready: true,
        setupError:
          "Kuteos 2's tables aren't on the server yet. The database migration needs to be applied first.",
      })
    } else {
      console.warn('Kuteos: refresh failed', e)
      setState({ ready: true, sync: 'offline' })
    }
  }
}


// ---------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------

type Table = 'items' | 'captures' | 'categories' | 'links' | 'habits' | 'habitLogs' | 'gratitude' | 'journal'
/** The database's names, where they differ. */
const TABLES: Partial<Record<Table, string>> = {
  items: 'items',
  captures: 'captures',
  categories: 'categories',
  links: 'item_links',
}
const HABIT_TABLES: Partial<Record<Table, string>> = {
  habits: 'habits',
  habitLogs: 'habit_logs',
}
const GRATITUDE_TABLES: Partial<Record<Table, string>> = {
  gratitude: 'gratitude_entries',
}
const JOURNAL_TABLES: Partial<Record<Table, string>> = {
  journal: 'journal_entries',
}
type Row = { id: string; updated_at?: string }

/**
 * Listens for changes to `tables`. Only the main channel (`kuteos`) sets the sync state
 * and catches up after a reconnect; that refresh covers every table.
 */
function subscribe(userId: string, tables = TABLES, topic = 'kuteos'): RealtimeChannel {
  const main = tables === TABLES
  const ch = supabase.channel(`${topic}:${userId}`)
  for (const [table, name] of Object.entries(tables) as [Table, string][]) {
    const filter = `user_id=eq.${userId}`
    ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: name, filter }, (p) =>
      upsertRow(table, p.new),
    )
    ch.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: name, filter }, (p) =>
      upsertRow(table, p.new),
    )
    // Deletes can't be filtered; RLS still only sends ids, so unknown ids are ignored.
    ch.on('postgres_changes', { event: 'DELETE', schema: 'public', table: name }, (p) => {
      const id = (p.old as Partial<Row>).id
      if (id) removeRow(table, id)
    })
  }
  const filter = `user_id=eq.${userId}`
  for (const event of ['INSERT', 'UPDATE'] as const) {
    ch.on('postgres_changes', { event, schema: 'public', table: 'profiles', filter }, (p) =>
      setProfile(p.new as ProfileRow),
    )
  }
  // Set when this channel drops; Supabase rejoins it by itself, and coming back catches up.
  let dropped = false
  ch.subscribe((status) => {
    if (!main) {
      const ours = habitChannel === ch || gratitudeChannel === ch || journalChannel === ch
      if (!ours) return
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        if (!dropped) console.warn('Kuteos: habit, gratitude or journal sync', status)
        dropped = true
      } else if (status === 'SUBSCRIBED' && dropped) {
        // Ticks and entries made on another device while this one was cut off are fetched now:
        // the main channel's own catch-up doesn't run when only this one dropped.
        dropped = false
        void refresh()
      }
      return
    }
    if (channel !== ch) return
    if (status === 'SUBSCRIBED') {
      clearTimeout(offlineTimer)
      setState({ sync: 'live' })
      // Catch up on anything that changed while the connection was down.
      void refresh()
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      // The socket often drops once while sign-in settles and reconnects by itself,
      // so only call it offline if it stays down for a few seconds.
      clearTimeout(offlineTimer)
      offlineTimer = setTimeout(() => {
        if (channel === ch) setState({ sync: 'offline' })
      }, 5000)
    }
  })
  return ch
}

let offlineTimer: ReturnType<typeof setTimeout> | undefined

function upsertRow(table: Table, raw: Record<string, unknown>) {
  if (!raw || typeof raw.id !== 'string') return
  const row = { ...raw } as Row & Record<string, unknown>
  if (table === 'items') delete row.embedding
  const list = state[table] as unknown as Row[]
  const index = list.findIndex((r) => r.id === row.id)
  // Ignore an echo older than what we already have.
  const current = index >= 0 ? list[index] : undefined
  if (current?.updated_at && row.updated_at && current.updated_at > row.updated_at) return
  // A change to a dump older than the pages loaded shows up when the user pages back to it.
  if (table === 'captures' && !current && state.olderCaptures > 0) {
    const oldest = oldestCapture(state.captures)
    if (oldest && isOlderCapture(row as unknown as CaptureRow, oldest)) return
  }
  const next = index >= 0 ? list.with(index, row) : [row, ...list]
  setState({ [table]: next } as Partial<State>)
}

/** `next`, unless `current` is a later copy of the same user's row (an old echo). */
function newerProfile(current: ProfileRow | null, next: ProfileRow | null): ProfileRow | null {
  if (!next) return null
  if (current && current.user_id === next.user_id && current.updated_at > next.updated_at) return current
  return next
}

function setProfile(row: ProfileRow | null | undefined) {
  if (!row || row.user_id !== state.userId) return
  const profile = newerProfile(state.profile, row)
  if (profile !== state.profile) setState({ profile })
}

function removeRow(table: Table, id: string) {
  const list = state[table] as unknown as Row[]
  if (!list.some((r) => r.id === id)) return
  setState({ [table]: list.filter((r) => r.id !== id) } as Partial<State>)
}

// ---------------------------------------------------------------------------
// Brain dumps
// ---------------------------------------------------------------------------

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export interface AddResult {
  capture: CaptureRow | null
  /** The upload failed; the dump is kept on this device and uploads later. */
  queued: boolean
}

/** client_ids being uploaded right now, so a flush never sends one twice at once. */
const uploading = new Set<string>()
let retryTimer: ReturnType<typeof setTimeout> | undefined
let flushing: Promise<void> | null = null

/**
 * Saves a typed dump (or a pasted link, alone or with a short note): first on this
 * device, then on the server, then asks the sorter to process it. If the upload fails
 * the dump waits in the outbox (`queued`). Throws only if the dump couldn't be kept
 * anywhere. A link that came in from the share sheet (`shared`) is saved as a `share` dump.
 */
export async function addCapture(text: string, options: { shared?: boolean } = {}): Promise<AddResult> {
  const userId = state.userId
  if (!userId) throw new Error('Not signed in')
  const url = dumpLink(text)
  return saveDump({
    client_id: uuid(),
    user_id: userId,
    source: url ? (options.shared ? 'share' : 'link') : 'text',
    text,
    url,
    created_at: new Date().toISOString(),
    attempts: 0,
  })
}

/**
 * Saves a voice dump: the audio goes to the `voice` bucket and the (edited) words
 * become its transcript. Without words it is kept as audio only and not sorted.
 */
export async function addVoiceCapture(text: string, recording: Pick<Recording, 'blob' | 'mime'>): Promise<AddResult> {
  const userId = state.userId
  if (!userId) throw new Error('Not signed in')
  return saveDump({
    client_id: uuid(),
    user_id: userId,
    source: 'voice',
    text,
    audio: recording.blob,
    audio_mime: recording.mime || recording.blob.type,
    // Chosen now so the audio's path stays the same on every retry.
    capture_id: uuid(),
    created_at: new Date().toISOString(),
    attempts: 0,
  })
}

/**
 * Saves a photo dump: up to four photos (already shrunk on this device) go to the
 * `photos` bucket, with whatever was typed alongside. The sorter reads the photos and
 * sorts what they say, and saves the reading as the dump's transcript.
 */
export async function addPhotoCapture(text: string, photos: readonly Blob[]): Promise<AddResult> {
  const userId = state.userId
  if (!userId) throw new Error('Not signed in')
  if (!photos.length) throw new Error('No photos')
  return saveDump({
    client_id: uuid(),
    user_id: userId,
    source: 'photo',
    text,
    photos: photos.slice(0, MAX_PHOTOS),
    // Chosen now so the photos' paths stay the same on every retry.
    capture_id: uuid(),
    created_at: new Date().toISOString(),
    attempts: 0,
  })
}

async function saveDump(entry: OutboxEntry): Promise<AddResult> {
  const kept = await putEntry(entry).then(
    () => true,
    (error: unknown) => {
      console.warn('Kuteos: outbox unavailable', error)
      return false
    },
  )
  try {
    const capture = await uploadEntry(entry)
    if (kept) await deleteEntry(entry.client_id).catch(() => {})
    return { capture, queued: false }
  } catch (error) {
    if (!kept) throw error
    console.warn('Kuteos: dump kept in the outbox', error)
    await putEntry({ ...entry, attempts: 1, last_error: errorMessage(error) }).catch(() => {})
    await loadOutbox()
    scheduleRetry()
    return { capture: null, queued: true }
  }
}

/** Puts a dump on the server (or finds it there from an earlier try), then sorts it. */
async function uploadEntry(entry: OutboxEntry): Promise<CaptureRow> {
  uploading.add(entry.client_id)
  try {
    // The audio goes first, so the dump never points at a file that isn't there.
    let audioPath: string | null = null
    if (entry.audio) {
      entry.capture_id ??= uuid()
      const mime = entry.audio_mime || entry.audio.type
      audioPath = `${entry.user_id}/${entry.capture_id}.${audioExtension(mime)}`
      const upload = await supabase.storage
        .from('voice')
        .upload(audioPath, entry.audio, { contentType: audioContentType(mime), upsert: true })
      if (upload.error) throw upload.error
    }
    // Photos too; a retry overwrites the same paths, so none is ever left twice.
    let imagePaths: string[] | null = null
    if (entry.photos?.length) {
      entry.capture_id ??= uuid()
      imagePaths = photoPaths(entry.user_id, entry.capture_id, entry.photos.length)
      for (const [i, photo] of entry.photos.entries()) {
        const upload = await supabase.storage
          .from('photos')
          .upload(imagePaths[i], photo, { contentType: 'image/jpeg', upsert: true })
        if (upload.error) throw upload.error
      }
    }
    const spoken = entry.source === 'voice'
    const { data, error } = await supabase
      .from('captures')
      .insert({
        ...(entry.capture_id ? { id: entry.capture_id } : {}),
        source: entry.source,
        // A link on its own is the whole dump; with a note, keep what was typed.
        raw_text: spoken || entry.text.trim() === entry.url ? null : entry.text || null,
        url: entry.url ?? null,
        transcript: spoken ? entry.text.trim() || null : null,
        audio_path: audioPath,
        ...(imagePaths ? { image_paths: imagePaths } : {}),
        client_id: entry.client_id,
        created_at: entry.created_at,
      })
      .select('*')
      .single()
    let capture = data as CaptureRow | null
    if (error) {
      if (!isDuplicate(error)) throw error
      const existing = await supabase.from('captures').select('*').eq('client_id', entry.client_id).single()
      if (existing.error) throw existing.error
      capture = existing.data as CaptureRow
    }
    if (!capture) throw new Error('The server did not return the dump')
    upsertRow('captures', capture as unknown as Record<string, unknown>)
    // A photo dump is sent like any other: the sorter reads the photos, with any typed words as
    // context. So is a recording without words: the server writes it out first.
    if (capture.status === 'queued') void sortCapture(capture.id)
    return capture
  } finally {
    uploading.delete(entry.client_id)
  }
}

async function loadOutbox(): Promise<void> {
  const userId = state.userId
  if (!userId) return
  const gen = generation
  const entries = await listEntries(userId)
  if (gen !== generation) return
  setState({ outbox: entries.map(summarize) })
}

function scheduleRetry() {
  clearTimeout(retryTimer)
  if (!state.outbox.length) return
  const attempts = Math.min(...state.outbox.map((e) => e.attempts))
  retryTimer = setTimeout(() => void flushOutbox(), retryDelay(attempts))
}

/** Uploads every dump waiting on this device, oldest first. Safe to call any time. */
export function flushOutbox(): Promise<void> {
  flushing ??= (async () => {
    clearTimeout(retryTimer)
    const userId = state.userId
    if (!userId) return
    const gen = generation
    const entries = (await listEntries(userId)).filter((e) => !uploading.has(e.client_id))
    if (entries.length) await flushEntries(entries, { upload: uploadEntry, remove: deleteEntry, save: putEntry })
    if (gen !== generation) return
    await loadOutbox()
    scheduleRetry()
  })().finally(() => {
    flushing = null
  })
  return flushing
}

function setSorting(captureId: string, inFlight: boolean) {
  const { [captureId]: _, ...rest } = state.sorting
  setState({ sorting: inFlight ? { ...rest, [captureId]: true } : rest })
}

function timeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    return undefined
  }
}

interface SorterFailure {
  status: number | null
  /** The sorter's own code (bad_request, busy, sorter_failed, ...); null if it never answered. */
  code: string | null
  message: string | null
}

/** process-capture answers errors with `{ error, code, capture_id }`. */
async function readFailure(error: unknown): Promise<SorterFailure> {
  if (!(error instanceof FunctionsHttpError)) return { status: null, code: null, message: null }
  const response = error.context as Response
  let body: { error?: unknown; code?: unknown; capture_id?: unknown } | null = null
  try {
    body = await response.json()
  } catch {
    // not JSON
  }
  // A 404 without capture_id comes from the gateway: the function isn't deployed.
  const fromSorter = typeof body?.capture_id === 'string'
  return {
    status: response.status,
    code: fromSorter && typeof body?.code === 'string' ? body.code : null,
    message: fromSorter && typeof body?.error === 'string' ? body.error : null,
  }
}

interface SorterResult {
  items?: Record<string, unknown>[]
  links?: Record<string, unknown>[]
  new_categories?: Record<string, unknown>[]
  /** How many gym sets the dump logged on the Gym page. */
  gym_sets?: number
}

/** Sent when a dump logged gym sets, so the Gym page fetches them. */
export const GYM_LOGGED_EVENT = 'kuteos:gym-logged'

/**
 * Runs the `process-capture` Edge Function on a dump. It answers once sorting is done
 * (20–60 s), so the dump shows "Sorting…" for that whole time. If the function can't be
 * reached, the dump stays saved and shows "Waiting to be sorted" with a retry.
 */
export async function sortCapture(captureId: string): Promise<void> {
  if (state.sorting[captureId]) return
  const gen = generation
  setSorting(captureId, true)
  const { data, error } = await supabase.functions.invoke<SorterResult>('process-capture', {
    body: { capture_id: captureId, timezone: timeZone() },
  })
  if (gen !== generation) return
  const failure = error ? await readFailure(error) : null
  if (gen !== generation) return
  setSorting(captureId, false)
  if (data) {
    for (const category of data.new_categories ?? []) upsertRow('categories', category)
    for (const item of data.items ?? []) upsertRow('items', item)
    for (const link of data.links ?? []) upsertRow('links', link)
    if (data.items?.length) queueEmbedding()
    if (data.gym_sets) {
      window.dispatchEvent(new Event(GYM_LOGGED_EVENT))
      const n = data.gym_sets
      showToast(`Logged ${n} set${n === 1 ? '' : 's'} on the Gym page`, {
        label: 'Open Gym',
        run: () => (window.location.hash = '#gym'),
      })
    }
  }
  if (failure && failure.code !== 'busy') console.warn('Kuteos: process-capture failed', failure, error)
  // 409 busy: another tab or device is sorting it; its progress arrives over Realtime.
  await refreshCapture(captureId)
  if (gen !== generation || !failure || failure.code === 'busy') return
  const capture = state.captures.find((c) => c.id === captureId)
  // A failed sort is shown on the dump itself; anything else gets a short note.
  if (failure.code === 'daily_limit' && failure.message) showToast(failure.message)
  else if (failure.message && capture?.status !== 'failed' && failure.code !== 'not_supported') showToast(`Couldn't sort that dump: ${failure.message}`)
}

/**
 * Saves the words of a voice dump that was kept as audio only (recorded where the
 * browser couldn't listen along), then asks the sorter to sort it. Shows at once and
 * goes back to audio only if the server doesn't take it.
 */
export async function addTranscript(captureId: string, text: string): Promise<boolean> {
  const before = state.captures.find((c) => c.id === captureId)
  const patch = before ? transcriptPatch(before, text) : null
  if (!before || !patch) return false
  setState({ captures: state.captures.map((c) => (c.id === captureId ? { ...c, ...patch } : c)) })
  const { data, error } = await supabase
    .from('captures')
    .update(patch)
    .eq('id', captureId)
    // Never reopen a dump another device has sorted in the meantime.
    .neq('status', 'done')
    .select('*')
    .single()
  if (error) {
    setState({ captures: state.captures.map((c) => (c.id === captureId ? before : c)) })
    await rollback("Couldn't save those words", error)
    return false
  }
  upsertRow('captures', data as Record<string, unknown>)
  void sortCapture(captureId)
  return true
}

/**
 * Queues a finished photo dump to be read again from its photos, within the daily limit.
 * Already-reviewed items stay; unreviewed items are replaced once the new reading finishes.
 */
export async function reReadCapture(captureId: string): Promise<boolean> {
  if (state.sorting[captureId]) return false
  const before = state.captures.find((c) => c.id === captureId)
  const patch = before ? reReadPatch(before) : null
  if (!before || !patch) return false
  setState({ captures: state.captures.map((c) => (c.id === captureId ? { ...c, ...patch } : c)) })
  const { data, error } = await supabase
    .from('captures')
    .update(patch)
    .eq('id', captureId)
    .eq('status', 'done')
    .select('*')
    .single()
  if (error) {
    setState({ captures: state.captures.map((c) => (c.id === captureId ? before : c)) })
    await rollback("Couldn't queue that dump to read again", error)
    return false
  }
  upsertRow('captures', data as Record<string, unknown>)
  void sortCapture(captureId)
  return true
}

/** Re-reads one dump and its items (Realtime normally delivers these, this is the backstop). */
async function refreshCapture(captureId: string): Promise<void> {
  const gen = generation
  const [capture, items] = await Promise.all([
    supabase.from('captures').select('*').eq('id', captureId).maybeSingle(),
    supabase.from('items').select(ITEM_COLUMNS).eq('capture_id', captureId),
  ])
  if (gen !== generation) return
  if (capture.data) upsertRow('captures', capture.data)
  if (items.error) return
  const rows = items.data as unknown as Record<string, unknown>[]
  // A retry replaces the dump's unreviewed items, so drop any that are gone.
  const keep = new Set(rows.map((r) => r.id))
  if (state.items.some((i) => i.capture_id === captureId && !keep.has(i.id))) {
    setState({ items: state.items.filter((i) => i.capture_id !== captureId || keep.has(i.id)) })
  }
  for (const row of rows) upsertRow('items', row)
  const known = new Set(state.categories.map((c) => c.id))
  if (rows.some((r) => typeof r.category_id === 'string' && !known.has(r.category_id))) {
    const categories = await fetchCategories().catch(() => null)
    if (gen === generation && categories) setState({ categories })
  }
}

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

/** A signed link to a voice dump's recording, valid for an hour. */
export async function recordingUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('voice').createSignedUrl(path, 60 * 60)
  if (error || !data?.signedUrl) throw error ?? new Error('No link for the recording')
  return data.signedUrl
}

/** Signed links to a dump's photos, cached in memory so switching views doesn't re-sign them. */
export async function photoUrls(paths: readonly string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const { urls, missing } = splitCachedUrls(paths, photoUrlCache, now)
  if (!missing.length) return urls
  const { data, error } = await supabase.storage.from('photos').createSignedUrls(missing, 60 * 60)
  if (error || !data) throw error ?? new Error('No links for the photos')
  const expiresAt = Date.now() + PHOTO_URL_TTL_MS
  let signed = 0
  for (const row of data) {
    if (row.path && row.signedUrl) {
      photoUrlCache.set(row.path, { url: row.signedUrl, expiresAt })
      urls[row.path] = row.signedUrl
      signed++
    }
  }
  if (signed === 0) throw new Error('No links for the photos')
  return urls
}

/** Drops cached signed photo links (for example after an image fails to load or a dump is deleted). */
export function forgetPhotoUrls(paths: readonly string[]): void {
  for (const path of paths) photoUrlCache.delete(path)
}

/**
 * Deletes a dump and its recording or photos, and, if asked, the items from it still waiting in
 * "Just sorted". Items already reviewed are kept (the server unlinks them). The
 * recording goes first, so a deleted dump never leaves its audio behind.
 */
export async function deleteCapture(captureId: string, withUnreviewed: boolean): Promise<boolean> {
  const capture = state.captures.find((c) => c.id === captureId)
  if (!capture) return false
  const itemIds = withUnreviewed
    ? state.items.filter((i) => i.capture_id === captureId && !i.reviewed).map((i) => i.id)
    : []
  if (capture.audio_path) {
    const { error } = await supabase.storage.from('voice').remove([capture.audio_path])
    if (error) {
      console.warn("Kuteos: couldn't delete the recording", error)
      showToast("Couldn't delete the recording. Check your connection and try again.")
      return false
    }
  }
  if (capture.image_paths?.length) {
    const { error } = await supabase.storage.from('photos').remove(capture.image_paths)
    if (error) {
      console.warn("Kuteos: couldn't delete the photos", error)
      showToast("Couldn't delete the photos. Check your connection and try again.")
      return false
    }
    forgetPhotoUrls(capture.image_paths)
  }
  const dropped = new Set(itemIds)
  setState({
    captures: state.captures.filter((c) => c.id !== captureId),
    items: state.items
      .filter((i) => !dropped.has(i.id))
      .map((i) => (i.capture_id === captureId ? { ...i, capture_id: null } : i)),
  })
  if (itemIds.length) {
    const { error } = await supabase.from('items').delete().in('id', itemIds)
    if (error) {
      await rollback("Couldn't delete that dump", error)
      return false
    }
  }
  const { error } = await supabase.from('captures').delete().eq('id', captureId)
  if (error) {
    await rollback("Couldn't delete that dump", error)
    return false
  }
  showToast('Dump deleted')
  return true
}

async function rollback(message: string, error: unknown) {
  console.warn(`Kuteos: ${message}`, error)
  showToast(`${message}. Check your connection and try again.`)
  await refresh()
}

/** Edits an item. Category and kind changes are also logged for the sorter to learn from. */
export async function updateItem(itemId: string, patch: ItemPatch): Promise<void> {
  const before = state.items.find((i) => i.id === itemId)
  if (!before || Object.keys(patch).length === 0) return
  const events = correctionEvents(before, patch, state.categories)
  setState({ items: state.items.map((i) => (i.id === itemId ? { ...i, ...patch } : i)) })
  const { data, error } = await supabase
    .from('items')
    .update(patch)
    .eq('id', itemId)
    .select(ITEM_COLUMNS)
    .single()
  if (error) return rollback("Couldn't save that change", error)
  upsertRow('items', data as unknown as Record<string, unknown>)
  if (events.length) {
    const { error: eventError } = await supabase.from('item_events').insert(events)
    if (eventError) console.warn('Kuteos: could not log correction', eventError)
  }
}

/** Accepts items from the "Just sorted" tray. */
export async function acceptItems(ids: readonly string[]): Promise<void> {
  if (!ids.length) return
  const set = new Set(ids)
  setState({ items: state.items.map((i) => (set.has(i.id) ? { ...i, reviewed: true } : i)) })
  const { error } = await supabase.from('items').update({ reviewed: true }).in('id', [...ids])
  if (error) await rollback("Couldn't accept that", error)
}

/** Ticks an item done from a list (or reopens it). A new item is kept at the same time. */
export async function setDone(item: ItemRow, done: boolean): Promise<void> {
  await updateItem(item.id, keepPatch(item, donePatch(item, done)))
  if (done) {
    showToast(`Done: ${item.title}`, {
      label: 'Undo',
      run: () => void updateItem(item.id, { status: item.status, done_at: item.done_at }),
    })
  }
}

export async function deleteItem(itemId: string): Promise<void> {
  const before = state.items.find((i) => i.id === itemId)
  if (!before) return
  // The server deletes the item's links with it.
  const links = state.links.filter((l) => otherEnd(l, itemId))
  setState({
    items: state.items.filter((i) => i.id !== itemId),
    links: state.links.filter((l) => !otherEnd(l, itemId)),
  })
  const { error } = await supabase.from('items').delete().eq('id', itemId)
  if (error) return rollback("Couldn't delete that", error)
  showToast(`Deleted: ${before.title}`, { label: 'Undo', run: () => void restoreItem(before, links) })
}

async function restoreItem(item: ItemRow, links: ItemLinkRow[]): Promise<void> {
  upsertRow('items', item as unknown as Record<string, unknown>)
  const { error } = await supabase.from('items').insert(item)
  if (error) return rollback("Couldn't bring it back", error)
  // Links to anything deleted in the meantime stay gone.
  const kept = links.filter((l) => state.items.some((i) => i.id === otherEnd(l, item.id)))
  for (const link of kept) await saveLink(link)
}

// ---------------------------------------------------------------------------
// To-dos typed by hand
// ---------------------------------------------------------------------------

/** Saves a to-do typed on the To do page: a task, already kept, with no trip through the sorter. */
export async function addTask(input: NewTask): Promise<string | null> {
  if (!state.userId) return null
  const fields = taskFields(input)
  if (!fields) return null
  const now = new Date().toISOString()
  const dataPayload: Record<string, unknown> = fields.url
    ? { effort: null, recurring: null, url: fields.url }
    : { effort: null, recurring: null }
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'task',
    title: fields.title,
    body: fields.body ?? null,
    category_id: fields.category_id,
    status: 'open',
    due_on: fields.due_on,
    person: null,
    priority: fields.priority,
    data: dataPayload,
    reviewed: true,
    pinned: false,
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      category_id: row.category_id,
      status: row.status,
      due_on: row.due_on,
      priority: row.priority,
      data: row.data,
      reviewed: true,
    })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't add that to-do", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

export interface NewQuote {
  text: string
  author?: string | null
  source?: string | null
}

/** Saves a quote typed or pasted on the Quotes page: the exact words, already accepted. */
/** Adds an idea typed on the idea map. Like a typed to-do it is kept at once, no sorting. */
export async function addIdea(input: { title: string; categoryId: string | null }): Promise<string | null> {
  if (!state.userId) return null
  const title = input.title.trim().replace(/\s+/g, ' ').slice(0, 300)
  if (!title) return null
  const now = new Date().toISOString()
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'idea',
    title,
    body: null,
    category_id: input.categoryId,
    status: 'new',
    due_on: null,
    person: null,
    priority: 'normal',
    data: { next_step: null },
    reviewed: true,
    pinned: false,
    created_at: now,
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({ id: row.id, kind: row.kind, title: row.title, category_id: row.category_id, status: row.status, priority: row.priority, data: row.data, reviewed: true })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't add that idea", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

/** Puts a role on the Jobs board as saved, kept at once (used for roles from the job search). */
export async function addJob(input: {
  title: string
  dueOn: DateOnly | null
  data: { url: string | null; company: string | null; role: string | null; location: string | null; salary: string | null }
}): Promise<string | null> {
  if (!state.userId) return null
  const title = input.title.trim().replace(/\s+/g, ' ').slice(0, 300)
  if (!title) return null
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'job',
    title,
    body: null,
    category_id: null,
    status: 'saved',
    due_on: input.dueOn,
    person: null,
    priority: 'normal',
    data: input.data,
    reviewed: true,
    pinned: false,
    created_at: new Date().toISOString(),
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({ id: row.id, kind: row.kind, title: row.title, status: row.status, due_on: row.due_on, priority: row.priority, data: row.data, reviewed: true })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't add that job", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

export async function addQuote(input: NewQuote): Promise<string | null> {
  if (!state.userId) return null
  const text = input.text.trim()
  if (!text) return null
  const { title, body } = quoteFields(text)
  const now = new Date().toISOString()
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'quote',
    title,
    body,
    category_id: null,
    status: 'saved',
    due_on: null,
    person: null,
    priority: 'normal',
    data: { author: input.author?.trim() || null, source: input.source?.trim() || null, url: null, favourite: false },
    reviewed: true,
    pinned: false,
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      status: row.status,
      data: row.data,
      reviewed: true,
    })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't save that quote", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

// ---------------------------------------------------------------------------
// Papers: today's pick is fetched by views/PapersView.tsx; saving one puts it on the
// reading list, and the owner's choice is stored on the pick for later rankings.
// ---------------------------------------------------------------------------

/**
 * Saves today's paper to the reading list (an unread article, already accepted) and marks
 * the pick saved. Resolves to the new item's id, or null if it couldn't be saved.
 */
export async function savePaper(pick: PaperPick): Promise<string | null> {
  if (!state.userId) return null
  const article = articleFromPick(pick)
  const now = new Date().toISOString()
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'article',
    title: article.title,
    body: article.body,
    category_id: null,
    status: 'unread',
    due_on: null,
    person: null,
    priority: 'normal',
    data: { url: article.url, site: article.site, author: article.author },
    reviewed: true,
    pinned: false,
    created_at: now,
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({ id: row.id, kind: row.kind, title: row.title, body: row.body, status: row.status, data: row.data, reviewed: true })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't save that paper", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  if (!(await setPaperFeedback(pick.id, 'saved', row.id))) return null
  return row.id
}

/** Stores the owner's save, skip or "more like this" on a pick (null clears it). Resolves to whether it was stored. */
export async function setPaperFeedback(pickId: string, feedback: PaperFeedback | null, itemId?: string): Promise<boolean> {
  const patch: Record<string, unknown> = { feedback, feedback_at: feedback ? new Date().toISOString() : null }
  if (itemId !== undefined) patch.item_id = itemId
  const { error } = await supabase.from('paper_picks').update(patch).eq('id', pickId)
  if (error) {
    console.warn("Kuteos: couldn't store paper feedback", error)
    showToast("Couldn't save that choice. Check your connection and try again.")
    return false
  }
  return true
}

/** Marks a quote as a favourite, or not. */
export function setFavourite(item: ItemRow, favourite: boolean): Promise<void> {
  return updateItem(item.id, { data: { ...item.data, favourite } })
}

// ---------------------------------------------------------------------------
// Reading list from News
// ---------------------------------------------------------------------------

export interface NewArticle {
  title: string
  url: string
  site?: string | null
  summary?: string | null
}

/**
 * Saves a headline to the reading list as an unread article, already accepted. A link that is
 * already on the list isn't added twice. Returns the item's id, or null if nothing was saved.
 */
export async function addArticle(input: NewArticle): Promise<string | null> {
  if (!state.userId) return null
  const title = input.title.trim().slice(0, 300)
  if (!title || !/^https?:\/\//i.test(input.url)) return null
  const existing = state.items.find((i) => i.kind === 'article' && i.data?.url === input.url)
  if (existing) return existing.id
  const now = new Date().toISOString()
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'article',
    title,
    body: input.summary?.trim() || null,
    category_id: null,
    status: 'unread',
    due_on: null,
    person: null,
    priority: 'normal',
    data: { url: input.url, site: input.site?.trim() || null, author: null },
    reviewed: true,
    pinned: false,
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
    done_at: null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      status: row.status,
      data: row.data,
      reviewed: true,
    })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't save that to your reading list", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

// ---------------------------------------------------------------------------
// Shelf: books, podcasts and audiobooks
// ---------------------------------------------------------------------------

export interface NewBook {
  title: string
  author?: string | null
  format: BookFormat
  status?: ShelfStatus
  url?: string | null
}

/** Puts a book, podcast or audiobook on the Shelf, already accepted. */
export async function addBook(input: NewBook): Promise<string | null> {
  if (!state.userId) return null
  const title = input.title.replace(/\s+/g, ' ').trim()
  if (!title) return null
  const status = input.status ?? 'want'
  const now = new Date().toISOString()
  const row: ItemRow = {
    id: uuid(),
    user_id: state.userId,
    capture_id: null,
    kind: 'book',
    title,
    body: null,
    category_id: null,
    status,
    due_on: null,
    person: null,
    priority: 'normal',
    data: { format: input.format, author: input.author?.trim() || null, url: input.url?.trim() || null },
    reviewed: true,
    pinned: false,
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
    done_at: status === 'done' ? now : null,
  }
  setState({ items: [row, ...state.items] })
  const { data, error } = await supabase
    .from('items')
    .insert({
      id: row.id,
      kind: row.kind,
      title: row.title,
      status: row.status,
      data: row.data,
      done_at: row.done_at,
      reviewed: true,
    })
    .select(ITEM_COLUMNS)
    .single()
  if (error) {
    await rollback("Couldn't put that on the shelf", error)
    return null
  }
  upsertRow('items', data as unknown as Record<string, unknown>)
  queueEmbedding()
  return row.id
}

// ---------------------------------------------------------------------------
// Links between items
// ---------------------------------------------------------------------------

/** Ids of the items closest in meaning to this one, closest first. Empty if that can't be told. */
export async function fetchRelated(itemId: string): Promise<string[]> {
  const item = await supabase.from('items').select('embedding').eq('id', itemId).maybeSingle()
  const embedding = (item.data as { embedding: string | null } | null)?.embedding
  if (!embedding) return []
  const { data, error } = await supabase.rpc('match_items', {
    query_embedding: embedding,
    // The item itself and anything already linked are among them.
    match_count: RELATED_LIMIT + 12,
    min_similarity: RELATED_SIMILARITY,
  })
  if (error) console.warn('Kuteos: could not find related items', error)
  return ((data ?? []) as MatchedItem[]).map((m) => m.id)
}

async function saveLink(link: ItemLinkRow): Promise<void> {
  // Items can be linked once, whichever way round.
  if (state.links.some((l) => samePair(l, link))) return
  upsertRow('links', link as unknown as Record<string, unknown>)
  const { error } = await supabase.from('item_links').insert(link)
  if (!error) return
  // Another device linked them a moment ago: show that one.
  if (isDuplicate(error)) return refresh()
  await rollback("Couldn't link those", error)
}

/** Links two items by hand. */
export async function addLink(fromItem: string, toItem: string): Promise<void> {
  if (!state.userId || fromItem === toItem) return
  await saveLink({
    id: uuid(),
    user_id: state.userId,
    from_item: fromItem,
    to_item: toItem,
    reason: null,
    source: 'user',
    created_at: new Date().toISOString(),
  })
}

export async function removeLink(linkId: string): Promise<void> {
  const before = state.links.find((l) => l.id === linkId)
  if (!before) return
  removeRow('links', linkId)
  const { error } = await supabase.from('item_links').delete().eq('id', linkId)
  if (error) return rollback("Couldn't remove that link", error)
  showToast('Link removed', { label: 'Undo', run: () => void saveLink(before) })
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

/** Approves a suggested category ('active') or dismisses it ('archived'). */
export async function setCategoryStatus(categoryId: string, status: CategoryRow['status']): Promise<void> {
  setState({ categories: state.categories.map((c) => (c.id === categoryId ? { ...c, status } : c)) })
  const { data, error } = await supabase
    .from('categories')
    .update({ status })
    .eq('id', categoryId)
    .select('*')
    .single()
  if (error) return rollback("Couldn't update that category", error)
  upsertRow('categories', data)
}

/** Archives a category. Its items keep it and show under it again when it's brought back. */
export async function archiveCategory(categoryId: string): Promise<void> {
  const before = state.categories.find((c) => c.id === categoryId)
  if (!before || before.status === 'archived') return
  await setCategoryStatus(categoryId, 'archived')
  if (state.categories.find((c) => c.id === categoryId)?.status !== 'archived') return
  showToast(`Archived: ${before.name}`, {
    label: 'Undo',
    run: () => void setCategoryStatus(categoryId, before.status),
  })
}

/** Adds a category by hand. Resolves to its id, or null if it couldn't be saved. */
export async function addCategory(input: {
  name: string
  colour: string | null
  scope: CategoryRow['scope']
}): Promise<string | null> {
  if (!state.userId) return null
  const name = cleanCategoryName(input.name)
  if (!name) return null
  const now = new Date().toISOString()
  const row: CategoryRow = {
    id: uuid(),
    user_id: state.userId,
    name,
    colour: input.colour,
    icon: null,
    scope: input.scope,
    status: 'active',
    sort: nextCategorySort(state.categories, input.scope),
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
  }
  setState({ categories: [...state.categories, row] })
  const { data, error } = await supabase
    .from('categories')
    .insert({ id: row.id, name, colour: row.colour, scope: row.scope, status: row.status, sort: row.sort })
    .select('*')
    .single()
  if (error) {
    if (isDuplicate(error)) {
      // Another device added one with this name a moment ago.
      showToast(`There's already a category called "${name}".`)
      setState({ categories: state.categories.filter((c) => c.id !== row.id) })
      void refresh()
    } else {
      await rollback("Couldn't add that category", error)
    }
    return null
  }
  upsertRow('categories', data)
  return row.id
}

/** Renames or recolours a category. */
export async function updateCategory(categoryId: string, edit: { name?: string; colour?: string | null }): Promise<void> {
  const before = state.categories.find((c) => c.id === categoryId)
  if (!before) return
  const patch = categoryPatch(before, edit)
  if (!patch) return
  setState({ categories: state.categories.map((c) => (c.id === categoryId ? { ...c, ...patch } : c)) })
  const { data, error } = await supabase
    .from('categories')
    .update(patch)
    .eq('id', categoryId)
    .select('*')
    .single()
  if (error) {
    if (isDuplicate(error)) {
      showToast(`There's already a category called "${patch.name ?? before.name}".`)
      setState({ categories: state.categories.map((c) => (c.id === categoryId ? before : c)) })
      return refresh()
    }
    return rollback("Couldn't update that category", error)
  }
  upsertRow('categories', data)
}

// ---------------------------------------------------------------------------
// Habits (streaks and totals: packages/core habits.ts)
// ---------------------------------------------------------------------------

export interface HabitLogInput {
  /** Minutes, km, entries ...; 1 for a plain tick. */
  value?: number
  /** The owner's local date; today when left out. */
  date?: string
  /** 'manual' when left out; 'rest' marks a rest day. */
  source?: string
  /** The session, entry or activity it came from: logged once however often it's sent. */
  refId?: string | null
  note?: string | null
}

/** Logs a habit (shows at once). Resolves to the log's id, or null if it wasn't saved. */
export async function logHabit(habitId: string, input: HabitLogInput = {}): Promise<string | null> {
  const userId = state.userId
  if (!userId || !state.habits.some((h) => h.id === habitId)) return null
  const gen = generation
  const row: HabitLogRow = {
    id: uuid(),
    user_id: userId,
    habit_id: habitId,
    local_date: input.date ?? habitToday(),
    value: input.value ?? (input.source === 'rest' ? 0 : 1),
    source: input.source ?? 'manual',
    ref_id: input.refId ?? null,
    note: input.note ?? null,
    created_at: new Date().toISOString(),
  }
  setState({ habitLogs: [row, ...state.habitLogs] })
  const { id, habit_id, local_date, value, source, ref_id, note } = row
  const { data, error } = await supabase
    .from('habit_logs')
    .insert({ id, habit_id, local_date, value, source, ref_id, note })
    .select('*')
    .single()
  if (gen !== generation) return null
  if (error) {
    setState({ habitLogs: state.habitLogs.filter((l) => l.id !== row.id) })
    // Already logged from this session or activity (another device, or a retry).
    if (row.ref_id && isDuplicate(error)) {
      void refresh()
      return null
    }
    await rollback("Couldn't log that", error)
    return null
  }
  upsertRow('habitLogs', data as Record<string, unknown>)
  return row.id
}

/**
 * Takes a log back: the one given by `logId`, or else every log of the habit on `date`
 * (today when left out), which unticks it.
 */
export async function unlogHabit(habitId: string, options: { date?: string; logId?: string } = {}): Promise<void> {
  const date = options.date ?? habitToday()
  const gone = state.habitLogs.filter((l) =>
    options.logId ? l.id === options.logId : l.habit_id === habitId && l.local_date === date,
  )
  if (!gone.length) return
  const ids = new Set(gone.map((l) => l.id))
  setState({ habitLogs: state.habitLogs.filter((l) => !ids.has(l.id)) })
  const { error } = await supabase.from('habit_logs').delete().in('id', [...ids])
  if (error) await rollback("Couldn't undo that", error)
}

export interface NewHabit {
  name: string
  cadence?: HabitRow['cadence']
  weekly_target?: number | null
  weekly_measure?: HabitRow['weekly_measure']
  unit?: string | null
  routine?: HabitRow['routine']
}

/** Adds one of the owner's own habits. Resolves to its id, or null if it couldn't be saved. */
export async function addHabit(input: NewHabit): Promise<string | null> {
  const userId = state.userId
  const name = cleanHabitName(input.name)
  if (!userId || !name) return null
  const gen = generation
  const now = new Date().toISOString()
  const cadence = input.cadence ?? 'daily'
  const row: HabitRow = {
    id: uuid(),
    user_id: userId,
    key: null,
    name,
    cadence,
    weekly_target: cadence === 'weekly' ? (input.weekly_target ?? null) : null,
    weekly_measure: input.weekly_measure ?? 'count',
    unit: input.unit?.trim() || null,
    routine: input.routine ?? 'any',
    source: 'manual',
    sort: Math.max(-1, ...state.habits.map((h) => h.sort)) + 1,
    archived_at: null,
    created_at: now,
    // Empty so the server's copy (and its own timestamps) always replaces this one.
    updated_at: '',
  }
  setState({ habits: [...state.habits, row] })
  const { user_id: _, created_at: __, updated_at: ___, ...insert } = row
  const { data, error } = await supabase.from('habits').insert(insert).select('*').single()
  if (gen !== generation) return null
  if (error) {
    setState({ habits: state.habits.filter((h) => h.id !== row.id) })
    await rollback("Couldn't add that habit", error)
    return null
  }
  upsertRow('habits', data as Record<string, unknown>)
  return row.id
}

export type HabitPatch = Partial<
  Pick<HabitRow, 'name' | 'cadence' | 'weekly_target' | 'weekly_measure' | 'unit' | 'routine' | 'sort' | 'archived_at'>
>

/** Edits a habit (name, cadence, target, unit, routine, order, archived). */
export async function updateHabit(habitId: string, patch: HabitPatch): Promise<void> {
  const before = state.habits.find((h) => h.id === habitId)
  if (!before) return
  const clean: HabitPatch = { ...patch }
  if (patch.name !== undefined) {
    const name = cleanHabitName(patch.name)
    if (!name) return
    clean.name = name
  }
  if (patch.unit !== undefined) clean.unit = patch.unit?.trim() || null
  if (Object.keys(clean).length === 0) return
  setState({ habits: state.habits.map((h) => (h.id === habitId ? { ...h, ...clean } : h)) })
  const { data, error } = await supabase.from('habits').update(clean).eq('id', habitId).select('*').single()
  if (error) {
    setState({ habits: state.habits.map((h) => (h.id === habitId ? before : h)) })
    return rollback("Couldn't save that habit", error)
  }
  upsertRow('habits', data as Record<string, unknown>)
}

/** Archives a habit (its logs are kept), or brings it back. */
export async function archiveHabit(habitId: string, archived = true): Promise<void> {
  const before = state.habits.find((h) => h.id === habitId)
  if (!before || !!before.archived_at === archived) return
  await updateHabit(habitId, { archived_at: archived ? new Date().toISOString() : null })
  if (!archived || !state.habits.find((h) => h.id === habitId)?.archived_at) return
  showToast(`Archived: ${before.name}`, { label: 'Undo', run: () => void archiveHabit(habitId, false) })
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

/** Changes the user's settings. Shows at once; goes back to the server's copy if saving fails. */
export async function updateProfile(edit: ProfileEdit): Promise<void> {
  const before = state.profile
  if (!before) return
  const patch = profilePatch(before, edit)
  if (!patch) return
  setState({ profile: { ...before, ...patch } })
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('user_id', before.user_id)
    .select('*')
    .single()
  if (error) {
    if (state.profile?.user_id === before.user_id) setState({ profile: before })
    return rollback("Couldn't save your settings", error)
  }
  setProfile(data as ProfileRow)
}

// ---------------------------------------------------------------------------
// Gratitude: three good things a day. Private (never sent to the sorter or any
// outside service). Saving logs the built-in Gratitude habit for that date.
// ---------------------------------------------------------------------------

/** Saves today's entry (or `date`'s): adds it, or changes the lines of the one there. Resolves to whether it was saved. */
export async function saveGratitude(rawLines: readonly string[], date: string = habitToday()): Promise<boolean> {
  const userId = state.userId
  const lines = cleanLines(rawLines)
  if (!userId || !lines.length) return false
  const gen = generation
  const existing = state.gratitude.find((g) => g.local_date === date)
  if (existing && sameLines(existing.lines, lines)) {
    await logGratitudeHabit(existing, gen)
    return true
  }
  const now = new Date().toISOString()
  const row: GratitudeRow = existing
    ? { ...existing, lines, updated_at: now }
    : { id: uuid(), user_id: userId, local_date: date, lines, created_at: now, updated_at: now }
  setState({
    gratitude: existing
      ? state.gratitude.map((g) => (g.id === row.id ? row : g))
      : [row, ...state.gratitude].sort((a, b) => (a.local_date < b.local_date ? 1 : -1)),
  })
  const query = existing
    ? supabase.from('gratitude_entries').update({ lines }).eq('id', row.id)
    : supabase.from('gratitude_entries').insert({ id: row.id, local_date: date, lines })
  const { data, error } = await query.select('*').single()
  if (gen !== generation) return false
  if (error) {
    // The day's entry was made on another device a moment ago: show theirs, ask again.
    if (!existing && isDuplicate(error)) {
      setState({ gratitude: state.gratitude.filter((g) => g.id !== row.id) })
      void refresh()
      showToast('Today already has an entry from another device. Open it to add to it.')
      return false
    }
    await rollback("Couldn't save your three good things", error)
    return false
  }
  const saved = data as GratitudeRow
  upsertRow('gratitude', saved as unknown as Record<string, unknown>)
  await logGratitudeHabit(saved, gen)
  return true
}

/** Makes sure the Gratitude habit has a log for the entry's day, pointing at the entry. */
async function logGratitudeHabit(entry: GratitudeRow, gen: number): Promise<void> {
  const habit = state.habits.find((h) => h.key === 'gratitude' && !h.archived_at)
  if (!habit || gen !== generation) return
  if (state.habitLogs.some((l) => l.habit_id === habit.id && l.ref_id === entry.id)) return
  await logHabit(habit.id, { date: entry.local_date, source: GRATITUDE_SOURCE, refId: entry.id })
}

/** Deletes an entry, and takes back the habit log it made. */
export async function deleteGratitude(id: string): Promise<void> {
  const entry = state.gratitude.find((g) => g.id === id)
  if (!entry) return
  setState({ gratitude: state.gratitude.filter((g) => g.id !== id) })
  const { error } = await supabase.from('gratitude_entries').delete().eq('id', id)
  if (error) {
    await rollback("Couldn't delete that entry", error)
    return
  }
  for (const log of state.habitLogs.filter((l) => l.ref_id === id && l.source === GRATITUDE_SOURCE)) {
    await unlogHabit(log.habit_id, { logId: log.id })
  }
}

// ---------------------------------------------------------------------------
// Journal: private entries in four forms, many a day. Never sent to the sorter or any
// outside service; only "sort this into tasks" copies one entry into a normal dump, and
// only when the owner taps it. Saving logs the built-in Journal habit once per day.
// ---------------------------------------------------------------------------

export interface JournalInput {
  form: JournalForm
  title: string
  body: string
  prompt: string | null
}

/** Saves a new entry (dated `date`, today by default), or changes the one given by `id`. Resolves to whether it was saved. */
export async function saveJournal(input: JournalInput, options: { id?: string; date?: string } = {}): Promise<boolean> {
  const userId = state.userId
  const clean = cleanEntry(input)
  if (!userId || !clean) return false
  const gen = generation
  const existing = options.id ? state.journal.find((j) => j.id === options.id) : undefined
  if (options.id && !existing) return false
  const now = new Date().toISOString()
  const row: JournalRow = existing
    ? { ...existing, form: input.form, ...clean, updated_at: now }
    : {
        id: uuid(),
        user_id: userId,
        local_date: options.date ?? habitToday(),
        form: input.form,
        ...clean,
        created_at: now,
        updated_at: now,
      }
  setState({
    journal: existing
      ? state.journal.map((j) => (j.id === row.id ? row : j))
      : [row, ...state.journal].sort((a, b) => (a.local_date === b.local_date ? 0 : a.local_date < b.local_date ? 1 : -1)),
  })
  const fields = { form: row.form, title: row.title, body: row.body, prompt: row.prompt, word_count: row.word_count }
  const query = existing
    ? supabase.from('journal_entries').update(fields).eq('id', row.id)
    : supabase.from('journal_entries').insert({ id: row.id, local_date: row.local_date, ...fields })
  const { data, error } = await query.select('*').single()
  if (gen !== generation) return false
  if (error) {
    await rollback("Couldn't save your journal entry", error)
    return false
  }
  const saved = data as JournalRow
  upsertRow('journal', saved as unknown as Record<string, unknown>)
  await logJournalHabit(saved.local_date, gen)
  return true
}

/** Makes sure the Journal habit has one log for the day (value 1), pointing at the day's first entry. */
async function logJournalHabit(date: string, gen: number): Promise<void> {
  const habit = state.habits.find((h) => h.key === 'journal' && !h.archived_at)
  if (!habit || gen !== generation) return
  if (state.habitLogs.some((l) => l.habit_id === habit.id && l.local_date === date && l.value > 0)) return
  const first = firstOfDay(state.journal, date)
  if (!first) return
  await logHabit(habit.id, { date, value: 1, source: JOURNAL_SOURCE, refId: first.id })
}

/** Deletes an entry; when it was the last of its day, takes back that day's habit log. */
export async function deleteJournal(id: string): Promise<void> {
  const entry = state.journal.find((j) => j.id === id)
  if (!entry) return
  setState({ journal: state.journal.filter((j) => j.id !== id) })
  const { error } = await supabase.from('journal_entries').delete().eq('id', id)
  if (error) {
    await rollback("Couldn't delete that entry", error)
    return
  }
  if (state.journal.some((j) => j.local_date === entry.local_date)) return
  for (const log of state.habitLogs.filter((l) => l.source === JOURNAL_SOURCE && l.local_date === entry.local_date)) {
    await unlogHabit(log.habit_id, { logId: log.id })
  }
}

/** Sends one entry's text, as a normal text dump, to be sorted into tasks. Only ever called from a confirmed tap. */
export async function sortJournalEntry(id: string): Promise<AddResult | null> {
  const entry = state.journal.find((j) => j.id === id)
  if (!entry) return null
  return addCapture(entryAsDump(entry))
}
