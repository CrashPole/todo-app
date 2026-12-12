/**
 * Row shapes of the Kuteos 2 tables (see supabase/migrations/*_kuteos2.sql).
 * Column names are kept in snake_case so rows from supabase-js can be used as-is.
 */

import type { CategoryScope } from './categories.ts'

export type Uuid = string
/** ISO timestamp, e.g. "2026-12-09T17:44:04.000Z". */
export type Timestamp = string
/** Calendar date, "YYYY-MM-DD". */
export type DateOnly = string

export interface CategoryRow {
  id: Uuid
  user_id: Uuid
  name: string
  colour: string | null
  icon: string | null
  scope: CategoryScope
  status: 'active' | 'suggested' | 'archived'
  sort: number
  created_at: Timestamp
  updated_at: Timestamp
}

export type CaptureSource = 'text' | 'voice' | 'link' | 'share' | 'photo'
export type CaptureStatus = 'queued' | 'transcribing' | 'sorting' | 'done' | 'failed'

export interface CaptureRow {
  id: Uuid
  user_id: Uuid
  /** Set by the device that made the capture, so an offline retry never creates a duplicate. */
  client_id: Uuid | null
  source: CaptureSource
  raw_text: string | null
  url: string | null
  /** Path inside the private `voice` storage bucket: "<user_id>/<capture id>.<ext>". */
  audio_path: string | null
  /** Paths inside the private `photos` bucket: "<user_id>/<capture id>-<n>.jpg", 1 to 4 of them. Missing in old caches. */
  image_paths?: string[] | null
  transcript: string | null
  summary: string | null
  status: CaptureStatus
  error: string | null
  created_at: Timestamp
  updated_at: Timestamp
  processed_at: Timestamp | null
}

export type Priority = 'low' | 'normal' | 'high'

export interface ItemRow {
  id: Uuid
  user_id: Uuid
  capture_id: Uuid | null
  /** One of KIND_IDS. Not a database enum, so new kinds need no migration. */
  kind: string
  title: string
  body: string | null
  category_id: Uuid | null
  status: string
  due_on: DateOnly | null
  person: string | null
  priority: Priority
  /** Fields for this kind, validated by the kind's `data` schema. */
  data: Record<string, unknown>
  /** False until the user accepts it in the "Just sorted" tray. */
  reviewed: boolean
  pinned: boolean
  created_at: Timestamp
  updated_at: Timestamp
  done_at: Timestamp | null
  // `embedding` (vector 384) is left out: only the server reads and writes it.
}

export interface ItemLinkRow {
  id: Uuid
  user_id: Uuid
  from_item: Uuid
  to_item: Uuid
  reason: string | null
  source: 'ai' | 'user'
  created_at: Timestamp
}

export interface ItemEventRow {
  id: number
  user_id: Uuid
  item_id: Uuid | null
  item_title: string | null
  /** Which field the user changed, e.g. "category_id", "kind". */
  field: string
  old_value: unknown
  new_value: unknown
  created_at: Timestamp
}

/** Result row of the `match_items` database function (related-item search). */
export interface MatchedItem {
  id: Uuid
  kind: string
  title: string
  category_id: Uuid | null
  similarity: number
}

/** Settings, one row per user (see supabase/migrations/*_profiles.sql). */
export interface ProfileRow {
  user_id: Uuid
  /** IANA time zone, e.g. "Europe/London". Set from the device on first open. */
  time_zone: string
  /** "HH:MM:SS" as Postgres returns a `time`. */
  morning_time: string
  evening_time: string
  /** Keywords, a few paper titles, optionally an ORCID: what the paper picks search for. */
  research_interests: string
  /** RSS or Atom feed URLs. */
  news_feeds: string[]
  /** Notification choices, filled in by the notifications chunk. */
  notifications: Record<string, unknown>
  created_at: Timestamp
  updated_at: Timestamp
}

// ---------------------------------------------------------------------------
// Habits (supabase/migrations/*_habits.sql). Streaks and totals: habits.ts.
// ---------------------------------------------------------------------------

/** The built-in habits; the owner's own habits have no key. */
export type BuiltInHabitKey = 'meditate' | 'gratitude' | 'journal' | 'run' | 'read'
export type HabitCadence = 'daily' | 'weekly'
export type HabitRoutine = 'morning' | 'evening' | 'any'

export interface HabitRow {
  id: Uuid
  user_id: Uuid
  key: BuiltInHabitKey | null
  name: string
  cadence: HabitCadence
  /** Weekly habits: how much makes a week. Null means once. */
  weekly_target: number | null
  /** Whether weekly_target counts logs ('count': 3 runs) or adds up their values ('sum': 20 km). */
  weekly_measure: 'count' | 'sum'
  /** What a log's value is in: minutes, km, entries ... */
  unit: string | null
  routine: HabitRoutine
  /** 'auto': filled in by the timer, an entry, Strava or reading; 'manual': ticked by hand. */
  source: 'manual' | 'auto'
  sort: number
  archived_at: Timestamp | null
  created_at: Timestamp
  updated_at: Timestamp
}

export interface HabitLogRow {
  id: Uuid
  user_id: Uuid
  habit_id: Uuid
  /** The owner's own calendar day the habit was done on. */
  local_date: DateOnly
  /** Minutes, km, entries ...; 1 for a plain tick. */
  value: number
  /** 'manual', 'rest' (a rest day: keeps a daily streak, adds nothing), 'meditation', 'strava' ... */
  source: string
  /** The session, entry or activity the log came from. */
  ref_id: Uuid | null
  note: string | null
  created_at: Timestamp
}

// ---------------------------------------------------------------------------
// Gratitude (supabase/migrations/*_gratitude.sql). Private: never sent to the sorter.
// ---------------------------------------------------------------------------

export interface GratitudeRow {
  id: Uuid
  user_id: Uuid
  /** The owner's own calendar day; one entry per day. */
  local_date: DateOnly
  /** One to three non-empty lines, each at most 280 characters. */
  lines: string[]
  created_at: Timestamp
  updated_at: Timestamp
}

// ---------------------------------------------------------------------------
// Journal (supabase/migrations/*_journal.sql). Private: never sent to the sorter.
// ---------------------------------------------------------------------------

export type JournalForm = 'diary' | 'affirmations' | 'story' | 'free'

export interface JournalRow {
  id: Uuid
  user_id: Uuid
  /** The owner's own calendar day; many entries a day. */
  local_date: DateOnly
  form: JournalForm
  title: string | null
  body: string
  prompt: string | null
  word_count: number
  created_at: Timestamp
  updated_at: Timestamp
}
