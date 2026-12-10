import type { SupabaseClient } from '@supabase/supabase-js'
import type { Store } from './pipeline.ts'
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
  'id,user_id,source,raw_text,url,audio_path,transcript,summary,status,error,created_at,updated_at,processed_at'
const CATEGORY_COLUMNS = 'id,name,scope,status,sort,colour,icon'
// Everything except `embedding`, which only the server uses.
const ITEM_COLUMNS =
  'id,user_id,capture_id,kind,title,body,category_id,status,due_on,person,priority,data,reviewed,pinned,created_at,updated_at,done_at'
const LINK_COLUMNS = 'id,from_item,to_item,reason,source'

const UNIQUE_VIOLATION = '23505'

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

  relatedItems(_dumpText: string, _limit: number): Promise<ContextItem[]> {
    // Phase 4: embed the dump with the built-in gte-small model and search with match_items:
    //   const session = new Supabase.ai.Session('gte-small')
    //   const embedding = await session.run(dumpText, { mean_pool: true, normalize: true })
    //   const { data } = await this.db.rpc('match_items',
    //     { query_embedding: embedding, match_count: limit })
    // Until items have embeddings, the sorter sees the most recent open items instead.
    return Promise.resolve([])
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

  async finishCapture(id: string, summary: string): Promise<void> {
    const { error } = await this.db
      .from('captures')
      .update({ summary, status: 'done', error: null, processed_at: new Date().toISOString() })
      .eq('id', id)
    check(error, 'marking the dump as sorted')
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
