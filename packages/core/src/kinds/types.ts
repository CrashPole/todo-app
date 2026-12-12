import type { z } from 'zod'

/**
 * One kind of item Kuteos can hold (task, idea, article, ...).
 *
 * Adding a feature usually means adding one file like `task.ts` and listing it in
 * `kinds/index.ts`. The sorter's output schema, the database checks and the app's
 * filters all read from that list, so nothing else needs rewiring.
 */
export interface KindDefinition<Data extends z.ZodObject = z.ZodObject> {
  /** Stored in `items.kind`. Never rename once data exists. */
  id: string
  label: string
  plural: string
  /** Icon name; the app maps it to a glyph. */
  icon: string
  /** Statuses an item of this kind moves through. The first one is the starting status. */
  statuses: readonly [string, ...string[]]
  /** Statuses that count as finished (sets `done_at`, hides it from "Now"). */
  doneStatuses: readonly string[]
  /** Which category scope this kind is filed under. */
  scope: 'life' | 'reading'
  /**
   * Fields stored in `items.data` for this kind. Text and enum fields must be nullable; the
   * sorter fills them. Boolean fields (optional) are set in the app only and never reach the
   * sorter.
   */
  data: Data
  /** Tells the sorter when to choose this kind and what to pull out of the dump. */
  aiHint: string
}

export const defineKind = <Data extends z.ZodObject>(kind: KindDefinition<Data>) => kind
