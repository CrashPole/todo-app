// The small details on an item (due date, person, priority) and how the tray offers them.
// No Supabase or React in here, so it is easy to test.
import type { ItemRow, Priority } from '@kuteos/core'

export const PRIORITIES: readonly { id: Priority; label: string }[] = [
  { id: 'low', label: 'Low' },
  { id: 'normal', label: 'Normal' },
  { id: 'high', label: 'High' },
]

type Details = Pick<ItemRow, 'due_on' | 'person' | 'priority'>

/** True when the item has a due date, a person or a priority other than normal. */
export function hasDetails(item: Details): boolean {
  return Boolean(item.due_on || item.person?.trim() || item.priority !== 'normal')
}

/** Text for the tray's details button: invite adding them, or say they can be edited. */
export function detailsButtonLabel(item: Details): string {
  return hasDetails(item) ? 'Edit details' : 'Add date, person…'
}

/** A patch for a typed person name: blank clears it, and only a real change saves. */
export function personPatch(item: Pick<ItemRow, 'person'>, typed: string): { person: string | null } | null {
  const next = typed.trim() || null
  return next === (item.person?.trim() || null) ? null : { person: next }
}
