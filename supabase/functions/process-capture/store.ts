import type { SupabaseClient } from '@supabase/supabase-js'
import type { GymSetInsert, Store } from './pipeline.ts'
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
} from './types.ts'

const CAPTURE_COLUMNS =
  'id,user_id,source,raw_text,url,audio_path,image_paths,transcript,summary,status,error,created_at,updated_at,processed_at'
const CATEGORY_COLUMNS = 'id,name,scope,status,sort,colour,icon'
// Everything except `embedding`, which only the server uses.
const ITEM_COLUMNS =
  'id,user_id,capture_id,kind,title,body,category_id,status,due_on,person,priority,data,reviewed,pinned,created_at,updated_at,done_at'
const LINK_COLUMNS = 'id,from_item,to_item,reason,source'

const UNIQUE_VIOLATION = '23505'

/** Related items only help the sorter, so it doesn't wait long for them. */
const EMBED_TIMEOUT_MS = 8_000
const MAX_EMBED_CHARS = 2_000
/** gte-small scores even unrelated texts around 0.7, so this only leaves out the clearly unrelated. */
const MIN_SIMILARITY = 0.75

/**
 * The Store backed by Supabase. The client carries the caller's JWT, so Row Level Security
 * limits every query to that user's rows.
 */
export class SupabaseStore implements Store {
  constructor(
    private readonly db: SupabaseClient,
    readonly userId: string,
  ) {}

  async getCapture(id: string): Promise<CaptureRow | null> {
    const { data, error } = await this.db.from('captures').select(CAPTURE_COLUMNS).eq('id', id).maybeSingle()
    check(error, 'reading the dump')
    return data as CaptureRow | null
  }

  async claimCapture(id: string, staleBefore: string): Promise<CaptureRow | null> {
    const { data, error } = await this.db
      .from('captures')
      .update({ status: 'sorting', error: null })
      .eq('id', id)
      .or(`status.in.(queued,failed),and(status.in.(sorting,transcribing),updated_at.lt."${staleBefore}")`)
      .select(CAPTURE_COLUMNS)
      .maybeSingle()
    check(error, 'claiming the dump')
    return data as CaptureRow | null
  }

  async listCategories(): Promise<CategoryRow[]> {
    const { data, error } = await this.db.from('categories').select(CATEGORY_COLUMNS).order('sort')
    check(error, 'reading categories')
    return (data ?? []) as CategoryRow[]
  }

  async insertCategories(rows: CategoryInsert[]): Promise<CategoryRow[]> {
    const { data, error } = await this.db.from('categories').insert(rows).select(CATEGORY_COLUMNS)
    if (!error) return (data ?? []) as CategoryRow[]
    if (error.code !== UNIQUE_VIOLATION) check(error, 'creating categories')
    // Some names already exist (e.g. the app created the defaults at the same moment):
    // insert one by one and skip those.
    const created: CategoryRow[] = []
    for (const row of rows) {
      const one = await this.db.from('categories').insert(row).select(CATEGORY_COLUMNS).maybeSingle()
      if (one.error?.code === UNIQUE_VIOLATION) continue
      check(one.error, 'creating a category')
      if (one.data) created.push(one.data as CategoryRow)
    }
    return created
  }

  async reviveCategories(ids: string[]): Promise<CategoryRow[]> {
    const { data, error } = await this.db
      .from('categories')
      .update({ status: 'suggested' })
      .in('id', ids)
      .eq('status', 'archived')
      .select(CATEGORY_COLUMNS)
    check(error, 'restoring categories')
    return (data ?? []) as CategoryRow[]
  }

  async recentCorrections(limit: number): Promise<ItemEventRow[]> {
    const { data, error } = await this.db
      .from('item_events')
      .select('item_title,field,old_value,new_value,created_at')
      .order('created_at', { ascending: false })
      .limit(limit)
    check(error, 'reading recent corrections')
    return (data ?? []) as ItemEventRow[]
  }

  async recentOpenItems(limit: number, doneStatuses: string[], exceptCaptureId: string): Promise<ContextItem[]> {
    let query = this.db
      .from('items')
      .select('id,kind,title,category_id')
      .or(`capture_id.is.null,capture_id.neq.${exceptCaptureId}`)
    if (doneStatuses.length) query = query.not('status', 'in', `(${doneStatuses.join(',')})`)
    const { data, error } = await query.order('created_at', { ascending: false }).limit(limit)
    check(error, 'reading open items')
    return (data ?? []) as ContextItem[]
  }

  async relatedItems(
    dumpText: string,
    limit: number,
    doneStatuses: string[],
    exceptCaptureId: string,
  ): Promise<ContextItem[]> {
    // The `embed` function does the embedding: it runs on its own computing allowance, so
    // it can't cut this sort short.
    const embedded = await this.db.functions.invoke<{ embedding?: number[] }>('embed', {
      body: { text: dumpText.slice(0, MAX_EMBED_CHARS) },
      timeout: EMBED_TIMEOUT_MS,
    })
    if (embedded.error) throw new Error(`Couldn't embed the dump: ${embedded.error.message}`)
    const embedding = embedded.data?.embedding
    if (!Array.isArray(embedding)) return []
    const found = await this.db.rpc('match_items', {
      query_embedding: JSON.stringify(embedding),
      // Finished items and this dump's own are dropped below, so ask for more than needed.
      match_count: Math.min(limit * 3, 50),
      min_similarity: MIN_SIMILARITY,
    })
    check(found.error, 'looking for related items')
    const ids = ((found.data ?? []) as { id: string }[]).map((m) => m.id)
    if (!ids.length) return []
    let query = this.db
      .from('items')
      .select('id,kind,title,category_id')
      .in('id', ids)
      .or(`capture_id.is.null,capture_id.neq.${exceptCaptureId}`)
    if (doneStatuses.length) query = query.not('status', 'in', `(${doneStatuses.join(',')})`)
    const { data, error } = await query
    check(error, 'reading related items')
    // Closest first, as match_items ordered them.
    const rank = new Map(ids.map((id, i) => [id, i]))
    return ((data ?? []) as ContextItem[])
      .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
      .slice(0, limit)
  }

  async deleteUnreviewedItems(captureId: string): Promise<void> {
    const { error } = await this.db.from('items').delete().eq('capture_id', captureId).eq('reviewed', false)
    check(error, 'clearing an earlier attempt')
  }

  async insertItems(rows: ItemInsert[]): Promise<ItemRow[]> {
    const { data, error } = await this.db.from('items').insert(rows).select(ITEM_COLUMNS)
    check(error, 'saving items')
    // Return them in the sorter's order.
    const order = new Map(rows.map((r, i) => [r.id, i]))
    return ((data ?? []) as ItemRow[]).sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  }

  async insertLinks(rows: LinkInsert[]): Promise<ItemLinkRow[]> {
    const { data, error } = await this.db.from('item_links').insert(rows).select(LINK_COLUMNS)
    check(error, 'saving links')
    return (data ?? []) as ItemLinkRow[]
  }

  async itemsForCapture(captureId: string): Promise<ItemRow[]> {
    const { data, error } = await this.db
      .from('items')
      .select(ITEM_COLUMNS)
      .eq('capture_id', captureId)
      .order('created_at')
    check(error, 'reading sorted items')
    return (data ?? []) as ItemRow[]
  }

  async linksForItems(itemIds: string[]): Promise<ItemLinkRow[]> {
    const ids = itemIds.join(',')
    const { data, error } = await this.db
      .from('item_links')
      .select(LINK_COLUMNS)
      .or(`from_item.in.(${ids}),to_item.in.(${ids})`)
    check(error, 'reading links')
    return (data ?? []) as ItemLinkRow[]
  }

  async finishCapture(id: string, summary: string, transcript?: string | null): Promise<void> {
    const { error } = await this.db
      .from('captures')
      .update({
        summary,
        status: 'done',
        error: null,
        processed_at: new Date().toISOString(),
        ...(transcript !== undefined ? { transcript } : {}),
      })
      .eq('id', id)
    check(error, 'marking the dump as sorted')
  }

  /** The exercise names in the user's gym routine; [] when there's none (or no gym tables yet). */
  async gymExercises(): Promise<string[]> {
    const { data, error } = await this.db.from('gym_routines').select('days').maybeSingle()
    if (error || !data) return []
    const days = Array.isArray(data.days) ? data.days : []
    const names = days.flatMap((d: { exercises?: { name?: unknown }[] } | null) =>
      (Array.isArray(d?.exercises) ? d.exercises : []).map((e) => (typeof e?.name === 'string' ? e.name.trim() : '')),
    )
    return [...new Set(names.filter((n: string) => n.length > 0 && n.length <= 60))]
  }

  /**
   * Saves logged sets as the signed-in user, numbered after the sets already done that day
   * for the same exercise (whatever its case), up to 20 a day.
   */
  async saveGymSets(rows: GymSetInsert[]): Promise<number> {
    const dates = [...new Set(rows.map((r) => r.local_date))]
    const { data, error } = await this.db.from('gym_sets').select('local_date, exercise, set_no').in('local_date', dates)
    check(error, 'reading the gym sets')
    const key = (date: string, exercise: string) => `${date}|${exercise.trim().toLowerCase()}`
    const top = new Map<string, { exercise: string; setNo: number }>()
    for (const s of (data ?? []) as { local_date: string; exercise: string; set_no: number }[]) {
      const k = key(s.local_date, s.exercise)
      const was = top.get(k)
      if (!was || s.set_no > was.setNo) top.set(k, { exercise: was?.exercise ?? s.exercise, setNo: Math.max(s.set_no, was?.setNo ?? 0) })
    }
    const insert: { local_date: string; exercise: string; set_no: number; reps: number; weight: number | null }[] = []
    for (const r of rows) {
      const k = key(r.local_date, r.exercise)
      const at = top.get(k) ?? { exercise: r.exercise, setNo: 0 }
      for (let i = 0; i < r.sets && at.setNo < 20; i++) {
        at.setNo++
        insert.push({ local_date: r.local_date, exercise: at.exercise, set_no: at.setNo, reps: r.reps, weight: r.weight })
      }
      top.set(k, at)
    }
    if (!insert.length) return 0
    const { error: insertError } = await this.db.from('gym_sets').insert(insert)
    check(insertError, 'saving the gym sets')
    return insert.length
  }

  /** Downloads a voice recording as the signed-in user (the voice bucket allows only their own folder). */
  async loadAudio(path: string): Promise<Uint8Array> {
    const { data, error } = await this.db.storage.from('voice').download(path)
    check(error, 'loading the recording')
    if (!data) throw new Error('Storage returned no recording')
    return new Uint8Array(await data.arrayBuffer())
  }

  /** Keeps the written-out words of a voice dump, so a retried sort doesn't write them out again. */
  async saveTranscript(id: string, transcript: string): Promise<void> {
    const { error } = await this.db.from('captures').update({ transcript }).eq('id', id)
    check(error, 'saving what the recording says')
  }

  /**
   * Downloads a photo as the signed-in user, so the bucket's own-folder policy applies on
   * top of the path check in photos.ts.
   */
  async loadPhoto(path: string): Promise<Uint8Array> {
    const { data, error } = await this.db.storage.from('photos').download(path)
    check(error, 'loading a photo')
    if (!data) throw new Error('Storage returned no photo')
    return new Uint8Array(await data.arrayBuffer())
  }

  async failCapture(id: string, message: string): Promise<void> {
    const { error } = await this.db.from('captures').update({ status: 'failed', error: message }).eq('id', id)
    check(error, 'marking the dump as failed')
  }

  async requeueCapture(id: string, note: string): Promise<void> {
    const { error } = await this.db.from('captures').update({ status: 'queued', error: note }).eq('id', id)
    check(error, 'putting the dump back in the queue')
  }

  async takeSortSlot(dailyLimit: number): Promise<boolean> {
    const { data, error } = await this.db.rpc('take_sort_slot', { daily_limit: dailyLimit })
    check(error, 'checking the daily limit')
    return data === true
  }
}

function check(error: { message: string } | null, doing: string): void {
  if (error) throw new Error(`Database error while ${doing}: ${error.message}`)
}
