import { kindInfo } from './contract.ts'
import { ProcessError, tooLongToSortError } from './errors.ts'
import type {
  Priority,
  Scope,
  SorterContract,
  SorterGymSet,
  SorterItem,
  SorterLink,
  SorterNewCategory,
  SorterOutput,
} from './types.ts'

/**
 * Turns the sorter's reply into a checked SorterOutput. Both Gemini and Claude answer in
 * the contract's flat wire format ("" for none, data fields keyed `<kind>_<field>`); this
 * converts it the same way fromWire() in packages/core does. Structured outputs already
 * guarantee the shape, so the rest guards against refusals, truncation and small slips (a
 * blank title, an impossible date), with messages the user can read.
 */

/** The parts of a Messages API response this needs (keeps this file free of the SDK). */
export interface MessageLike {
  stop_reason: string | null
  stop_details?: { category?: string | null; explanation?: string | null } | null
  content: Array<{ type: string; text?: string }>
}

export function readSorterMessage(message: MessageLike, contract: SorterContract): SorterOutput {
  if (message.stop_reason === 'refusal') {
    const category = message.stop_details?.category
    throw new ProcessError(
      'The sorter declined to sort this dump' +
        (category ? ` (safety category "${category}")` : '') +
        '. Try rewording it, or split out the part that might have triggered this.',
      502,
      'sorter_failed',
    )
  }
  if (message.stop_reason === 'max_tokens') {
    throw tooLongToSortError()
  }

  // With a server-side fallback, a `fallback` block marks where another model took over. On a
  // stream the fallback continues the partial text; otherwise only the text after the last
  // fallback block is the answer. Try the whole text first, then the part after the boundary.
  const texts = (blocks: MessageLike['content']) =>
    blocks.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
  const lastFallback = message.content.findLastIndex((b) => b.type === 'fallback')
  const candidates = [texts(message.content)]
  if (lastFallback >= 0) candidates.push(texts(message.content.slice(lastFallback + 1)))

  let lastError: unknown
  for (const text of candidates) {
    try {
      return parseSorterOutput(text, contract)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError
}

export function parseSorterOutput(text: string, contract: SorterContract): SorterOutput {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw invalid('the reply was not valid JSON')
  }
  const root = asObject(raw, 'the reply')

  const items: SorterItem[] = []
  const seenRefs = new Set<string>()
  asArray(root.items, 'items').forEach((value, i) => {
    const item = parseItem(value, i, contract)
    if (!item) return
    if (seenRefs.has(item.ref)) item.ref = `${item.ref}#${i + 1}`
    seenRefs.add(item.ref)
    items.push(item)
  })

  const links: SorterLink[] = asArray(root.links, 'links').map((value, i) => {
    const link = asObject(value, `links[${i}]`)
    return {
      from: asString(link.from, `links[${i}].from`).trim(),
      to: asString(link.to, `links[${i}].to`).trim(),
      reason: asString(link.reason, `links[${i}].reason`).trim(),
    }
  })

  const newCategories: SorterNewCategory[] = asArray(root.new_categories, 'new_categories')
    .map((value, i) => {
      const category = asObject(value, `new_categories[${i}]`)
      return {
        name: cleanName(asString(category.name, `new_categories[${i}].name`)),
        scope: asScope(category.scope, `new_categories[${i}].scope`),
        reason: asString(category.reason, `new_categories[${i}].reason`).trim(),
      }
    })
    .filter((c) => c.name.length > 0)

  // Gym sets are a bonus: a line that doesn't make sense is skipped, never the whole dump.
  const gymSets: SorterGymSet[] = (Array.isArray(root.gym_sets) ? root.gym_sets : [])
    .flatMap((value): SorterGymSet[] => {
      if (!value || typeof value !== 'object') return []
      const g = value as Record<string, unknown>
      const exercise = typeof g.exercise === 'string' ? g.exercise.replace(/\s+/g, ' ').trim().slice(0, 60) : ''
      const sets = Math.round(Number(g.sets))
      const reps = Math.round(Number(g.reps))
      const weight = Number(g.weight_kg)
      if (!exercise || !Number.isFinite(sets) || sets < 1 || !Number.isFinite(reps) || reps < 0) return []
      return [
        {
          exercise,
          sets: Math.min(20, sets),
          reps: Math.min(1000, reps),
          weight: Number.isFinite(weight) && weight > 0 ? Math.min(2000, Math.round(weight * 4) / 4) : null,
          done_on: validDate(nullableText(g.done_on)),
        },
      ]
    })
    .slice(0, 40)

  return {
    // Only asked for with photos; kept as written, apart from blank lines at either end.
    ...(typeof root.transcript === 'string' ? { transcript: root.transcript.replace(/^\s*\n|\s+$/g, '') } : {}),
    summary: asString(root.summary, 'summary').trim(),
    items,
    links,
    new_categories: newCategories,
    // Only when asked for (answers from before gym logging have none).
    ...(Array.isArray(root.gym_sets) ? { gym_sets: gymSets } : {}),
  }
}

function parseItem(value: unknown, i: number, contract: SorterContract): SorterItem | null {
  const where = `items[${i}]`
  const item = asObject(value, where)
  const kind = asString(item.kind, `${where}.kind`)
  const info = kindInfo(contract, kind)
  if (!info) throw invalid(`${where} has an unknown kind "${kind}"`)
  const marked = stripListMarker(asString(item.title, `${where}.title`))
  const title = marked.title
  if (!title) return null // nothing to show; skip rather than fail the whole dump
  const wireData = item.data && typeof item.data === 'object' && !Array.isArray(item.data)
    ? (item.data as Record<string, unknown>)
    : {}
  return {
    ref: asString(item.ref, `${where}.ref`).trim() || `n${i + 1}`,
    kind,
    title,
    body: nullableText(item.body),
    category: cleanName(asString(item.category, `${where}.category`)),
    due_on: validDate(nullableText(item.due_on)),
    person: nullableText(item.person),
    priority: asPriority(item.priority),
    done: item.done === true || marked.ticked,
    // Only this kind's fields, under their own names; "" (none) becomes null.
    data: Object.fromEntries(
      Object.entries(info.dataKeys).map(([field, key]) => [field, nullableText(wireData[key])]),
    ),
  }
}

/** A bullet, a number ("3.", "3)") or a tick box at the start of a line from a pasted list. */
const LIST_MARKER = /^(?:[-*+•·◦▪‣]\s+|\d{1,3}[.)]\s+|\[[ xX✓✔]?\]\s*|[☐☑✓✔✅]\s*)/u
const TICKED = /^(?:\[[xX✓✔]\]|[☑✓✔✅])/u

/**
 * Removes list markers left over from a to-do list pasted from another app ("- [ ] Call
 * grandma" becomes "Call grandma"), and says whether the item was ticked off ("[x]").
 * The prompt asks the sorter to do this too; this catches the times it doesn't.
 */
export function stripListMarker(raw: string): { title: string; ticked: boolean } {
  let title = raw.trim()
  let ticked = false
  for (let i = 0; i < 4; i++) {
    const match = LIST_MARKER.exec(title)
    if (!match) break
    const rest = title.slice(match[0].length).trim()
    if (!rest) break // a title that is only a marker is left alone
    if (TICKED.test(match[0])) ticked = true
    title = rest
  }
  return { title, ticked }
}

/** Category names are stored trimmed, single-spaced and at most 60 characters. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 60).trim()
}

/** A real calendar date in YYYY-MM-DD form, or null. */
export function validDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null
}

function nullableText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text ? text : null
}

function asPriority(value: unknown): Priority {
  return value === 'low' || value === 'high' ? value : 'normal'
}

function asScope(value: unknown, where: string): Scope {
  if (value === 'life' || value === 'reading') return value
  throw invalid(`${where} must be "life" or "reading"`)
}

function asObject(value: unknown, where: string): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
  throw invalid(`${where} is not an object`)
}

function asArray(value: unknown, where: string): unknown[] {
  if (Array.isArray(value)) return value
  throw invalid(`${where} is not a list`)
}

function asString(value: unknown, where: string): string {
  if (typeof value === 'string') return value
  throw invalid(`${where} is not text`)
}

function invalid(detail: string): ProcessError {
  return new ProcessError(
    `The sorter's answer couldn't be read (${detail}). Please try again.`,
    502,
    'sorter_failed',
  )
}
