// The outbox: every dump is kept on this device (IndexedDB) until the server has it.
// A dump made offline, or whose upload fails, waits here and uploads on reconnect or
// at the next start. Each dump has a `client_id`; the server's unique (user_id,
// client_id) index means a retry can never create a second copy.
//
// The flush logic is pure (tested in test/outbox.test.ts); the IndexedDB helpers
// below it are thin.
import type { CaptureRow } from '@kuteos/core'

export interface OutboxEntry {
  client_id: string
  user_id: string
  source: 'text' | 'voice' | 'link' | 'share' | 'photo'
  /** The typed text, or the transcript of a voice dump ('' if there is none). */
  text: string
  /** The link of a link dump; `text` is then everything that was typed, link included. */
  url?: string | null
  audio?: Blob | null
  audio_mime?: string | null
  /** A photo dump's photos, already shrunk to JPEG; uploaded as <user>/<capture id>-<n>.jpg. */
  photos?: Blob[] | null
  created_at: string
  attempts: number
  last_error?: string | null
  /** Set once the capture row exists, so a retry only redoes what came after it. */
  capture_id?: string | null
}

/** What the app shows for a waiting dump; the audio and photos stay in IndexedDB. */
export interface OutboxSummary {
  client_id: string
  source: OutboxEntry['source']
  preview: string
  /** How many photos it holds (0 for other dumps). */
  photos: number
  created_at: string
  attempts: number
  last_error: string | null
}

export function summarize(entry: OutboxEntry): OutboxSummary {
  return {
    client_id: entry.client_id,
    source: entry.source,
    preview: (entry.text.trim() || entry.url || '').slice(0, 200),
    photos: entry.photos?.length ?? 0,
    created_at: entry.created_at,
    attempts: entry.attempts,
    last_error: entry.last_error ?? null,
  }
}

/** Postgres's unique violation: the server already has this client_id. */
export function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === '23505'
}

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === 'string' && message ? message : 'Unknown error'
}

/** The device is offline or the server can't be reached: later dumps would fail too. */
export function isConnectionError(error: unknown, online = typeof navigator === 'undefined' || navigator.onLine !== false): boolean {
  if (!online) return true
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed|timed? ?out/i.test(
    errorMessage(error),
  )
}

/** Waits between automatic retries: 30 s, 1 min, 2 min … up to 10 min. */
export function retryDelay(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 10 * 60_000)
}

/** How a waiting dump is named when it has no words to preview. */
export function outboxLabel(summary: Pick<OutboxSummary, 'source' | 'preview' | 'photos'>): string {
  if (summary.preview) return summary.preview
  if (summary.source === 'voice') return 'Voice dump'
  if (summary.source === 'photo') return summary.photos === 1 ? 'Photo dump' : `Photo dump · ${summary.photos} photos`
  if (summary.source === 'link' || summary.source === 'share') return 'Link dump'
  return 'Dump'
}

export function waitingLabel(count: number): string {
  return count === 1 ? '1 dump waiting to upload' : `${count} dumps waiting to upload`
}

export interface FlushDeps {
  /** Uploads one dump. May save progress (capture_id) on the entry as it goes. */
  upload(entry: OutboxEntry): Promise<CaptureRow>
  remove(clientId: string): Promise<void>
  save(entry: OutboxEntry): Promise<void>
}

export interface FlushResult {
  uploaded: CaptureRow[]
  failed: number
  /** Stopped early because the connection is down. */
  offline: boolean
}

/** Uploads waiting dumps, oldest first. Stops at the first connection error. */
export async function flushEntries(entries: readonly OutboxEntry[], deps: FlushDeps): Promise<FlushResult> {
  const result: FlushResult = { uploaded: [], failed: 0, offline: false }
  const queue = [...entries].sort((a, b) => a.created_at.localeCompare(b.created_at))
  for (const entry of queue) {
    try {
      result.uploaded.push(await deps.upload(entry))
      await deps.remove(entry.client_id)
    } catch (error) {
      result.failed++
      await deps.save({ ...entry, attempts: entry.attempts + 1, last_error: errorMessage(error) }).catch(() => {})
      if (isConnectionError(error)) {
        result.offline = true
        break
      }
    }
  }
  return result
}

// ---------- IndexedDB ----------
// A database of its own, so it never has to wait on the snapshot cache's upgrades.

const DB_NAME = 'kuteos-outbox'
const STORE = 'entries'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'client_id' })
      store.createIndex('user_id', 'user_id')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((error: unknown) => {
    dbPromise = null
    throw error
  })
  return dbPromise
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode)
    const request = op(tx.objectStore(STORE))
    // Resolve once the write is on disk, not just queued.
    tx.oncomplete = () => resolve(request.result)
    tx.onerror = () => reject(tx.error ?? request.error)
    tx.onabort = () => reject(tx.error ?? new Error('Outbox write aborted'))
  })
}

/** Keeps a dump on this device. Throws if IndexedDB isn't available. */
export async function putEntry(entry: OutboxEntry): Promise<void> {
  await run('readwrite', (s) => s.put(entry))
}

export async function deleteEntry(clientId: string): Promise<void> {
  await run('readwrite', (s) => s.delete(clientId))
}

export async function getEntry(clientId: string): Promise<OutboxEntry | null> {
  return ((await run('readonly', (s) => s.get(clientId))) as OutboxEntry | undefined) ?? null
}

/** This user's waiting dumps, oldest first; [] if IndexedDB isn't available. */
export async function listEntries(userId: string): Promise<OutboxEntry[]> {
  try {
    const entries = (await run('readonly', (s) => s.index('user_id').getAll(userId))) as OutboxEntry[]
    return entries.sort((a, b) => a.created_at.localeCompare(b.created_at))
  } catch {
    return []
  }
}
