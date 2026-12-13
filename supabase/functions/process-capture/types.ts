/**
 * Shapes used by `process-capture`. Row types mirror packages/core/src/db.ts (kept separate
 * because Edge Functions are bundled from supabase/functions only); keep the two in step.
 */

export type Scope = 'life' | 'reading'
export type Priority = 'low' | 'normal' | 'high'
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

// ---------------------------------------------------------------------------
// The sorter contract, generated from packages/core by `npm run gen:schema`.
// ---------------------------------------------------------------------------
export interface KindInfo {
  id: string
  label: string
  scope: Scope
  statuses: string[]
  doneStatuses: string[]
  aiHint: string
  /** Data field -> its key in the wire format's flat `data` object, e.g. effort -> task_effort. */
  dataKeys: Record<string, string>
}

export interface DefaultCategoryInfo {
  name: string
  scope: Scope
  colour: string
  icon: string
  hint: string
}

export interface SorterContract {
  kinds: KindInfo[]
  defaultCategories: DefaultCategoryInfo[]
  outputSchema: Record<string, unknown>
}

// ---------------------------------------------------------------------------
// The sorter's answer after conversion from the wire format (packages/core SorterOutput).
// Claude returns the flat wire format (`outputSchema`); result.ts converts it, as
// fromWire() does in packages/core.
// ---------------------------------------------------------------------------
export interface SorterItem {
  ref: string
  kind: string
  title: string
  body: string | null
  category: string
  due_on: string | null
  person: string | null
  priority: Priority
  /** Ticked off in the dump (a "[x]" in a pasted list): saved as finished. Missing means false. */
  done?: boolean
  data: Record<string, unknown>
}

export interface SorterLink {
  from: string
  to: string
  reason: string
}

export interface SorterNewCategory {
  name: string
  scope: Scope
  reason: string
}

/** Sets the user logged in a dump ("squats 3x5 at 80"), saved to their Gym page. */
export interface SorterGymSet {
  exercise: string
  sets: number
  reps: number
  /** Kilograms; null for bodyweight. */
  weight: number | null
  /** The day it was done when the dump says another day; null for the dump's own day. */
  done_on: string | null
}

export interface SorterOutput {
  /** Photo dumps only: what the pages say, line by line, written out before sorting. */
  transcript?: string
  summary: string
  items: SorterItem[]
  links: SorterLink[]
  new_categories: SorterNewCategory[]
  /** Missing in answers from before gym logging; read as none. */
  gym_sets?: SorterGymSet[]
}

// ---------------------------------------------------------------------------
// Database rows (the columns this function reads or writes).
// ---------------------------------------------------------------------------
export type CaptureSource = 'text' | 'voice' | 'link' | 'share' | 'photo'
export type CaptureStatus = 'queued' | 'transcribing' | 'sorting' | 'done' | 'failed'

export interface CaptureRow {
  id: string
  user_id: string
  source: CaptureSource
  raw_text: string | null
  url: string | null
  audio_path: string | null
  /** A photo dump's photos in the private `photos` bucket: "<user id>/<capture id>-<n>.jpg". */
  image_paths?: string[] | null
  transcript: string | null
  summary: string | null
  status: CaptureStatus
  error: string | null
  created_at: string
  updated_at: string
  processed_at: string | null
}

export interface CategoryRow {
  id: string
  name: string
  scope: Scope
  status: 'active' | 'suggested' | 'archived'
  sort: number
  colour: string | null
  icon: string | null
}

export interface ItemEventRow {
  item_title: string | null
  field: string
  old_value: unknown
  new_value: unknown
  created_at: string
}

/** An existing item shown to the sorter so it can link to it instead of duplicating it. */
export interface ContextItem {
  id: string
  kind: string
  title: string
  category_id: string | null
}

export interface ItemRow {
  id: string
  user_id: string
  capture_id: string | null
  kind: string
  title: string
  body: string | null
  category_id: string | null
  status: string
  due_on: string | null
  person: string | null
  priority: Priority
  data: Record<string, unknown>
  reviewed: boolean
  pinned: boolean
  created_at: string
  updated_at: string
  done_at: string | null
}

export interface ItemLinkRow {
  id: string
  from_item: string
  to_item: string
  reason: string | null
  source: 'ai' | 'user'
}

// ---------------------------------------------------------------------------
// Rows this function inserts.
// ---------------------------------------------------------------------------
export interface CategoryInsert {
  id: string
  user_id: string
  name: string
  scope: Scope
  status: 'active' | 'suggested'
  sort: number
  colour: string | null
  icon: string | null
}

export interface ItemInsert {
  id: string
  user_id: string
  capture_id: string
  kind: string
  title: string
  body: string | null
  category_id: string | null
  status: string
  due_on: string | null
  person: string | null
  priority: Priority
  data: Record<string, unknown>
  reviewed: false
  /** Set when the item is saved already finished. */
  done_at: string | null
}

export interface LinkInsert {
  user_id: string
  from_item: string
  to_item: string
  reason: string | null
  source: 'ai'
}
