import { doneStatuses } from './contract.ts'
import type { LinkPreview } from '../_shared/link-reader/types.ts'
import { ProcessError, toProcessError } from './errors.ts'
import { loadPhotos, photoPathsOf, type SortImage } from './photos.ts'
import { type SavePlan, planSave } from './plan.ts'
import { buildSystemPrompt, buildUserMessage, isoDate, type DumpInput } from './prompt.ts'
import type {
  CaptureRow,
  CategoryInsert,
  CategoryRow,
  ContextItem,
  ItemEventRow,
  ItemInsert,
  ItemLinkRow,
  ItemRow,
  LinkInsert,
  SorterContract,
  SorterGymSet,
  SorterOutput,
} from './types.ts'

/**
 * One run of `process-capture`: claim the capture, gather context, ask the sorter, save the
 * result. Database access and the sorter call are passed in, so this runs in tests with fakes.
 */

/** Database access for one signed-in user. Every call runs under that user's RLS. */
export interface Store {
  readonly userId: string
  getCapture(id: string): Promise<CaptureRow | null>
  /**
   * Sets status "sorting" if the capture is queued or failed, or has been stuck in
   * "sorting"/"transcribing" since before `staleBefore`. Returns null if it wasn't claimable.
   */
  claimCapture(id: string, staleBefore: string): Promise<CaptureRow | null>
  listCategories(): Promise<CategoryRow[]>
  /** Inserts categories; a row whose name is already taken is skipped. */
  insertCategories(rows: CategoryInsert[]): Promise<CategoryRow[]>
  reviveCategories(ids: string[]): Promise<CategoryRow[]>
  recentCorrections(limit: number): Promise<ItemEventRow[]>
  /** Newest open items, leaving out the ones made from `exceptCaptureId`. */
  recentOpenItems(limit: number, doneStatuses: string[], exceptCaptureId: string): Promise<ContextItem[]>
  /** Open items closest in meaning to the dump, leaving out the ones made from `exceptCaptureId`. */
  relatedItems(
    dumpText: string,
    limit: number,
    doneStatuses: string[],
    exceptCaptureId: string,
  ): Promise<ContextItem[]>
  /** Removes what an earlier failed run left behind (items the user hasn't accepted yet). */
  deleteUnreviewedItems(captureId: string): Promise<void>
  insertItems(rows: ItemInsert[]): Promise<ItemRow[]>
  insertLinks(rows: LinkInsert[]): Promise<ItemLinkRow[]>
  itemsForCapture(captureId: string): Promise<ItemRow[]>
  linksForItems(itemIds: string[]): Promise<ItemLinkRow[]>
  /** Marks the dump sorted. A transcript (from reading its photos) is saved with it when given. */
  finishCapture(id: string, summary: string, transcript?: string | null): Promise<void>
  /** Reads one file from the private `photos` bucket. */
  loadPhoto(path: string): Promise<Uint8Array>
  failCapture(id: string, error: string): Promise<void>
  /** Puts a claimed capture back in the queue, with a note saying why it wasn't sorted. */
  requeueCapture(id: string, note: string): Promise<void>
  /** Uses one of the user's sorts for today; false when they have none left. */
  takeSortSlot(dailyLimit: number): Promise<boolean>
  /** The exercise names in the user's gym routine; [] when there's none. */
  gymExercises(): Promise<string[]>
  /** Saves logged sets after any already done that day; resolves to how many were saved. */
  saveGymSets(rows: GymSetInsert[]): Promise<number>
}

/** Sets of one exercise done on one day, as logged in a dump. */
export interface GymSetInsert {
  local_date: string
  exercise: string
  sets: number
  reps: number
  weight: number | null
}

export interface SortRequest {
  system: string
  user: string
  /**
   * A photo dump's photos, in page order. With them the sorter first writes out what the
   * pages say (`transcript` in its answer), then sorts it.
   */
  images?: SortImage[]
}

export interface SortResult {
  output: SorterOutput
  /** The model that produced the answer (differs from the requested one after a fallback). */
  model: string
  usage: Record<string, unknown>
}

export type SortFn = (request: SortRequest) => Promise<SortResult>

/**
 * Phase 2 hook: voice dumps. This is where the audio in `capture.audio_path` will be sent to
 * a speech-to-text service (status "transcribing") and the transcript saved before sorting.
 */
export type TranscribeFn = (capture: CaptureRow) => Promise<string>

export interface Deps {
  store: Store
  sort: SortFn
  contract: SorterContract
  /** How many times one person can call the sorter per day (UTC). */
  dailyLimit: number
  transcribe?: TranscribeFn
  /** Reads the page behind a link dump. Without it, the sorter sees only the link. */
  readLink?: (url: string) => Promise<LinkPreview>
  timeZone?: string
  newId?: () => string
  now?: () => Date
  log?: (message: string, extra?: Record<string, unknown>) => void
}

export interface ProcessResult {
  capture_id: string
  status: 'done'
  /** True when the capture had already been sorted and nothing new was done. */
  already_done: boolean
  summary: string | null
  items: ItemRow[]
  links: ItemLinkRow[]
  /** Suggested categories created (or brought back) by this run. */
  new_categories: CategoryRow[]
  /** How many gym sets the dump logged on the Gym page. */
  gym_sets?: number
}

export const CONTEXT_LIMITS = {
  corrections: 20,
  recentItems: 30,
  relatedItems: 12,
}

/** A capture stuck in "sorting" this long is assumed abandoned and may be claimed again. */
export const STALE_AFTER_MS = 10 * 60 * 1000

export async function processCapture(deps: Deps, captureId: string): Promise<ProcessResult> {
  const { store, contract } = deps
  const now = deps.now ?? (() => new Date())
  const log = deps.log ?? (() => {})

  const capture = await store.getCapture(captureId)
  if (!capture) throw new ProcessError('That dump was not found.', 404, 'not_found')
  if (capture.status === 'done') return finished(store, capture)

  const staleBefore = new Date(now().getTime() - STALE_AFTER_MS).toISOString()
  const claimed = await store.claimCapture(captureId, staleBefore)
  if (!claimed) {
    const current = await store.getCapture(captureId)
    if (current?.status === 'done') return finished(store, current)
    throw new ProcessError('This dump is already being sorted.', 409, 'busy')
  }

  try {
    const dump = await dumpInput(claimed, deps.transcribe)
    // Before the sort slot: a dump that can't fit in one answer shouldn't cost one of today's sorts.
    checkLength(dump)
    // Also before it: photos that can't be loaded, or aren't in the owner's folder, cost nothing.
    const images = dump.photos ? await loadPhotos(claimed, store.userId, (path) => store.loadPhoto(path)) : []
    // Every attempt counts, retries included: each one can cost money.
    if (!(await store.takeSortSlot(deps.dailyLimit))) throw dailyLimitError(deps.dailyLimit)
    const categories = await ensureCategories(store, contract)
    const done = doneStatuses(contract)
    const reading = readPage(dump.url, deps.readLink)
    const [corrections, recent, related, page, gymExercises] = await Promise.all([
      store.recentCorrections(CONTEXT_LIMITS.corrections),
      store.recentOpenItems(CONTEXT_LIMITS.recentItems, done, captureId),
      reading.then(async (page) => {
        const text = relatedText(dump, page)
        if (!text) return []
        // Related items are a bonus: without them, the dump is still sorted.
        return await store.relatedItems(text, CONTEXT_LIMITS.relatedItems, done, captureId).catch((error) => {
          log('no related items', { capture_id: captureId, cause: String(error) })
          return [] as ContextItem[]
        })
      }),
      reading,
      // Only for naming logged sets: without them the dump is still sorted.
      Promise.resolve().then(() => store.gymExercises()).catch(() => [] as string[]),
    ])
    const existingItems = mergeItems(related, recent)

    const system = buildSystemPrompt(contract)
    const user = buildUserMessage(
      {
        dumpedAt: new Date(claimed.created_at),
        timeZone: deps.timeZone ?? 'UTC',
        categories,
        corrections,
        existingItems,
        dump,
        page,
        gymExercises,
      },
      contract,
    )
    const result = await deps.sort(images.length ? { system, user, images } : { system, user })
    if (page) log('read link', { capture_id: captureId, status: page.status })
    log('sorted', {
      capture_id: captureId,
      model: result.model,
      usage: result.usage,
      ...(images.length ? { images: images.length } : {}),
    })

    const plan = planSave(
      {
        output: result.output,
        userId: store.userId,
        captureId,
        categories,
        knownItemIds: new Set(existingItems.map((i) => i.id)),
        newId: deps.newId ?? (() => crypto.randomUUID()),
        now: now(),
      },
      contract,
    )
    if (plan.droppedLinks.length) log('dropped links', { capture_id: captureId, links: plan.droppedLinks })

    // A photo dump keeps what its pages say, so search and Dumps history work as for voice.
    const transcript = images.length ? result.output.transcript?.trim() || null : undefined
    const saved = await save(store, plan, captureId, result.output.summary, transcript)
    // After the dump is saved, so a failed run retried later can't log the same sets twice.
    // A workout that can't be saved doesn't undo the sort: it's in the summary to log by hand.
    let gymSets: number | undefined
    const logged = gymSetRows(result.output.gym_sets ?? [], gymExercises, isoDate(new Date(claimed.created_at), deps.timeZone ?? 'UTC'))
    if (logged.length) {
      try {
        gymSets = await store.saveGymSets(logged)
      } catch (error) {
        log('gym sets not saved', { capture_id: captureId, cause: String(error) })
        gymSets = 0
      }
    }
    return {
      capture_id: captureId,
      status: 'done',
      already_done: false,
      summary: result.output.summary,
      ...saved,
      ...(gymSets !== undefined ? { gym_sets: gymSets } : {}),
    }
  } catch (error) {
    const problem = toProcessError(error)
    log('failed', { capture_id: captureId, error: problem.message, cause: String(error) })
    try {
      if (problem.code === 'daily_limit') await store.requeueCapture(captureId, problem.message)
      else await store.failCapture(captureId, problem.message)
    } catch (markError) {
      log('could not mark capture failed', { capture_id: captureId, error: String(markError) })
    }
    throw problem
  }
}

/** "squats" and "Squat" are the same exercise. */
const exerciseKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase().replace(/(?<=\w)(e?s)$/, '')

/**
 * The sorter's logged sets as rows: named as in the user's routine where one matches, dated
 * the dump's day unless it said another day in the week before it.
 */
export function gymSetRows(sets: SorterGymSet[], routine: string[], dumpDay: string): GymSetInsert[] {
  const named = new Map(routine.map((n) => [exerciseKey(n), n]))
  const weekBefore = new Date(Date.parse(`${dumpDay}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10)
  return sets.map((s) => ({
    local_date: s.done_on && s.done_on <= dumpDay && s.done_on >= weekBefore ? s.done_on : dumpDay,
    exercise: named.get(exerciseKey(s.exercise)) ?? s.exercise,
    sets: s.sets,
    reps: s.reps,
    weight: s.weight,
  }))
}

async function finished(store: Store, capture: CaptureRow): Promise<ProcessResult> {
  const items = await store.itemsForCapture(capture.id)
  const links = items.length ? await store.linksForItems(items.map((i) => i.id)) : []
  return {
    capture_id: capture.id,
    status: 'done',
    already_done: true,
    summary: capture.summary,
    items,
    links,
    new_categories: [],
  }
}

/**
 * What to sort. Text and link dumps have their words already; voice dumps need a transcript.
 * A photo dump is read from its photos every time (any words typed with them come along as
 * context), so an earlier reading saved as its transcript is never sorted in their place.
 */
export async function dumpInput(capture: CaptureRow, transcribe?: TranscribeFn): Promise<DumpInput> {
  const photos = photoPathsOf(capture).length
  if (photos) return { source: capture.source, text: capture.raw_text ?? '', url: capture.url, photos }
  let text = capture.transcript ?? capture.raw_text ?? ''
  if (!text.trim() && !capture.url && capture.audio_path) {
    if (!transcribe) {
      throw new ProcessError(
        "Voice dumps can't be sorted yet. Type the dump instead, or wait for voice support.",
        422,
        'not_supported',
      )
    }
    text = await transcribe(capture)
  }
  if (!text.trim() && !capture.url) throw new ProcessError('This dump is empty.', 422, 'bad_request')
  return { source: capture.source, text, url: capture.url }
}

/**
 * The most a dump can hold and still fit in one sort. Each item takes a few hundred tokens of
 * the sorter's answer (all its fields are always filled in), and the answer, thinking
 * included, is capped at 32,000 tokens; a pasted list of 150 tasks would not fit. Kept
 * generous so a normal dump is never turned away; anything that slips past still fails
 * cleanly when the answer runs out of room.
 */
export const DUMP_LIMITS = { lines: 150, chars: 20_000 }

/** Turns away a dump too long to sort in one go, telling the user how to split it. */
export function checkLength(dump: DumpInput): void {
  const lines = dump.text.split(/\r?\n/).filter((line) => line.trim()).length
  const chars = dump.text.trim().length
  if (lines <= DUMP_LIMITS.lines && chars <= DUMP_LIMITS.chars) return
  const size = lines > DUMP_LIMITS.lines
    ? `${lines} lines; one sort takes up to ${DUMP_LIMITS.lines}`
    : `${thousands(chars)} characters; one sort takes up to ${thousands(DUMP_LIMITS.chars)}`
  throw new ProcessError(
    `This dump is too long to sort in one go (${size}). Your dump is saved and no sort was used: split the list into a few smaller dumps and sort each one.`,
    422,
    'bad_request',
  )
}

const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

function dailyLimitError(limit: number): ProcessError {
  return new ProcessError(
    `You've reached today's limit of ${limit} ${limit === 1 ? 'sort' : 'sorts'}. This dump is saved, and you can sort it tomorrow.`,
    429,
    'daily_limit',
  )
}

/** A page that can't be read never stops the dump from being sorted. */
async function readPage(url: string | null, readLink: Deps['readLink']): Promise<LinkPreview | null> {
  if (!url || !readLink) return null
  return await readLink(url).catch(() => null)
}

/** What to look for related items with: the user's words, and what a shared link is about. */
function relatedText(dump: DumpInput, page: LinkPreview | null): string {
  const about = page && page.status !== 'unavailable' ? [page.title, page.description] : []
  return [dump.text, ...about].map((part) => part?.trim()).filter(Boolean).join('\n')
}

/** The user's categories, creating the default set the first time anyone dumps. */
async function ensureCategories(store: Store, contract: SorterContract): Promise<CategoryRow[]> {
  const existing = await store.listCategories()
  if (existing.length > 0) return existing
  await store.insertCategories(
    contract.defaultCategories.map((c, i) => ({
      id: crypto.randomUUID(),
      user_id: store.userId,
      name: c.name,
      scope: c.scope,
      status: 'active' as const,
      sort: i,
      colour: c.colour,
      icon: c.icon,
    })),
  )
  // Re-read: the app may have created them at the same moment.
  return store.listCategories()
}

function mergeItems(...lists: ContextItem[][]): ContextItem[] {
  const seen = new Set<string>()
  return lists.flat().filter((item) => !seen.has(item.id) && !!seen.add(item.id))
}

async function save(
  store: Store,
  plan: SavePlan,
  captureId: string,
  summary: string,
  transcript: string | null | undefined,
) {
  try {
    await store.deleteUnreviewedItems(captureId)
    const created = plan.newCategories.length ? await store.insertCategories(plan.newCategories) : []
    const revived = plan.reviveCategoryIds.length ? await store.reviveCategories(plan.reviveCategoryIds) : []
    const items = plan.items.length ? await store.insertItems(plan.items) : []
    const links = plan.links.length ? await store.insertLinks(plan.links) : []
    if (transcript === undefined) await store.finishCapture(captureId, summary)
    else await store.finishCapture(captureId, summary, transcript)
    return { items, links, new_categories: [...created, ...revived] }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new ProcessError(`The dump was sorted but saving the items failed: ${detail}`, 500, 'save_failed')
  }
}
