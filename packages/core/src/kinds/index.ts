import { article } from './article.ts'
import { book } from './book.ts'
import { idea } from './idea.ts'
import { job } from './job.ts'
import { note } from './note.ts'
import { quote } from './quote.ts'
import { task } from './task.ts'
import type { KindDefinition } from './types.ts'

export { defineKind } from './types.ts'
export { BOOK_FORMATS, type BookFormat } from './book.ts'
export type { KindDefinition } from './types.ts'

/** Every kind Kuteos knows about. Add new kinds here. */
export const KINDS = [task, idea, note, article, job, quote, book] as const

export type KindId = (typeof KINDS)[number]['id']

export const KIND_IDS = KINDS.map((k) => k.id) as [KindId, ...KindId[]]

const byId = new Map<string, KindDefinition>(KINDS.map((k) => [k.id, k]))

export function getKind(id: string): KindDefinition | undefined {
  return byId.get(id)
}

export function isDoneStatus(kindId: string, status: string): boolean {
  return getKind(kindId)?.doneStatuses.includes(status) ?? false
}
