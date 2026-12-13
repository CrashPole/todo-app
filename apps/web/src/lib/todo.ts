// A to-do typed by hand on the To do page: saved as a task straight away, already kept,
// with no trip through the sorter. Dumping stays one tap away for anything messier.
import { addDays, type CategoryRow, type DateOnly, type Priority } from '@kuteos/core'
import { activeCategories } from './logic.ts'

/** The longest title a to-do typed by hand keeps. */
export const TASK_TITLE_MAX = 300

export interface NewTask {
  title: string
  categoryId?: string | null
  dueOn?: DateOnly | null
  /** Flagged: it shows under Urgent until it is done. */
  urgent?: boolean
  /** Optional short note saved as the task body (e.g. venue and time from Weekend). */
  body?: string | null
  /** Optional link (`https://` or `http://`) attached to the task in `data.url`. */
  url?: string | null
}

export interface TaskFields {
  title: string
  category_id: string | null
  due_on: DateOnly | null
  priority: Priority
  body?: string
  url?: string
}

/** The title of a to-do typed by hand: one line, spaces tidied, at most 300 characters. Null when empty. */
export function taskTitle(text: string): string | null {
  const title = text.replace(/\s+/g, ' ').trim().slice(0, TASK_TITLE_MAX).trim()
  return title || null
}

/** The fields a new task is saved with, or null when there is nothing to save. */
export function taskFields(input: NewTask): TaskFields | null {
  const title = taskTitle(input.title)
  if (!title) return null
  const due = input.dueOn && /^\d{4}-\d{2}-\d{2}$/.test(input.dueOn) ? input.dueOn : null
  const fields: TaskFields = {
    title,
    category_id: input.categoryId || null,
    due_on: due,
    priority: input.urgent ? 'high' : 'normal',
  }
  const body = typeof input.body === 'string' ? input.body.replace(/\s+/g, ' ').trim().slice(0, 1000).trim() : ''
  if (body) fields.body = body
  const url = typeof input.url === 'string' ? input.url.trim() : ''
  if (/^https?:\/\//i.test(url)) fields.url = url
  return fields
}

/** The categories a to-do can go under: the active life categories, in their own order. */
export function taskCategories(categories: readonly CategoryRow[]): CategoryRow[] {
  return activeCategories(categories).filter((c) => c.scope === 'life')
}

export type DueChoice = 'none' | 'today' | 'tomorrow' | 'week' | 'pick'

/** The due date a quick choice means, counted from today. "pick" keeps the date the owner chose. */
export function dueFor(choice: DueChoice, today: DateOnly, picked: DateOnly | null = null): DateOnly | null {
  switch (choice) {
    case 'today':
      return today
    case 'tomorrow':
      return addDays(today, 1)
    case 'week':
      return addDays(today, 7)
    case 'pick':
      return picked
    default:
      return null
  }
}
