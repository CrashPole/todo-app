// A small IndexedDB cache of the signed-in user's data, so the app opens instantly
// (and can be read offline) before Supabase answers. Supabase stays the source of truth:
// whatever the server returns replaces the cached copy.
import type { CaptureRow, CategoryRow, HabitLogRow, GratitudeRow, HabitRow, JournalRow, ItemLinkRow, ItemRow, ProfileRow } from '@kuteos/core'

export interface Snapshot {
  categories: CategoryRow[]
  items: ItemRow[]
  captures: CaptureRow[]
  /** Missing in copies saved by older versions. */
  links?: ItemLinkRow[]
  habits?: HabitRow[]
  habitLogs?: HabitLogRow[]
  gratitude?: GratitudeRow[]
  journal?: JournalRow[]
  /** Settings; missing in copies saved by older versions. */
  profile?: ProfileRow | null
  savedAt: string
}

const DB_NAME = 'kuteos'
const STORE = 'snapshots'
const LAST_USER_KEY = 'kuteos.lastUser'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return dbPromise
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const request = op(db.transaction(STORE, mode).objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// The cache is a convenience: if IndexedDB is unavailable (private mode, old browser),
// every call quietly does nothing.

export async function readSnapshot(userId: string): Promise<Snapshot | null> {
  try {
    return ((await run('readonly', (s) => s.get(userId))) as Snapshot | undefined) ?? null
  } catch {
    return null
  }
}

export async function writeSnapshot(userId: string, snapshot: Snapshot): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(snapshot, userId))
  } catch {
    // ignore
  }
}

export async function clearSnapshots(): Promise<void> {
  try {
    await run('readwrite', (s) => s.clear())
  } catch {
    // ignore
  }
}

/** The last signed-in user on this device, so their cached data can show before auth resolves. */
export function lastUser(): string | null {
  try {
    return localStorage.getItem(LAST_USER_KEY)
  } catch {
    return null
  }
}

export function setLastUser(userId: string | null): void {
  try {
    if (userId) localStorage.setItem(LAST_USER_KEY, userId)
    else localStorage.removeItem(LAST_USER_KEY)
  } catch {
    // ignore
  }
}
