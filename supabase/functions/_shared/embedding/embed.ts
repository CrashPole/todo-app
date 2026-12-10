// Turns items into embeddings (lists of numbers that are close together when the meaning
// is), with Supabase's built-in gte-small model. It is free and runs inside the Edge
// Function, so nothing leaves Supabase.
import type { SupabaseClient } from '@supabase/supabase-js'

/** Matches items.embedding in the database. */
export const DIMENSIONS = 384
/** gte-small reads about 512 tokens; text past this would be cut off anyway. */
const MAX_CHARS = 2000
/** Items per call. Small, because the free plan gives an Edge Function little CPU time. */
export const BATCH_SIZE = 10

export type Embedder = (text: string) => Promise<number[]>

export interface PendingItem {
  id: string
  title: string
  body: string | null
  updated_at: string
}

export interface EmbeddingStore {
  /** Newest items without an embedding, and how many there are in all. */
  pending(limit: number): Promise<{ items: PendingItem[]; total: number }>
  /** Stores an embedding; false if the item was changed or deleted since it was read. */
  save(item: PendingItem, embedding: number[]): Promise<boolean>
}

export interface EmbedResult {
  embedded: number
  /** Items still without an embedding. */
  remaining: number
}

export function itemText(item: Pick<PendingItem, 'title' | 'body'>): string {
  return [item.title, item.body]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_CHARS)
}

/** Embeds a piece of text, checking that the answer has the shape the database expects. */
export async function embedText(embed: Embedder, text: string): Promise<number[]> {
  const embedding = await embed(text.trim().slice(0, MAX_CHARS))
  if (embedding.length !== DIMENSIONS || !embedding.every(Number.isFinite)) {
    throw new Error('The embedding model gave an answer of the wrong shape.')
  }
  return embedding
}

/** Embeds one batch of the user's items that have no embedding yet. */
export async function embedPending(store: EmbeddingStore, embed: Embedder, limit = BATCH_SIZE): Promise<EmbedResult> {
  const { items, total } = await store.pending(limit)
  let embedded = 0
  for (const item of items) {
    const embedding = await embedText(embed, itemText(item))
    if (await store.save(item, embedding)) embedded++
  }
  return { embedded, remaining: Math.max(0, total - embedded) }
}

/** The client carries the caller's JWT, so Row Level Security limits this to their own items. */
export class SupabaseEmbeddingStore implements EmbeddingStore {
  constructor(private readonly db: SupabaseClient) {}

  async pending(limit: number) {
    const { data, error, count } = await this.db
      .from('items')
      .select('id,title,body,updated_at', { count: 'exact' })
      .is('embedding', null)
      .order('created_at', { ascending: false })
      .limit(limit)
    if (error) throw new Error(`Database error while reading items to embed: ${error.message}`)
    const items = (data ?? []) as PendingItem[]
    return { items, total: count ?? items.length }
  }

  async save(item: PendingItem, embedding: number[]): Promise<boolean> {
    const { data, error } = await this.db
      .from('items')
      .update({ embedding: JSON.stringify(embedding) })
      .eq('id', item.id)
      // Changed since it was read: leave it for the next run.
      .eq('updated_at', item.updated_at)
      .select('id')
    if (error) throw new Error(`Database error while saving an embedding: ${error.message}`)
    return (data ?? []).length > 0
  }
}

interface AiSession {
  run(input: string, options: { mean_pool: boolean; normalize: boolean }): Promise<unknown>
}

let session: AiSession | null = null

/** Supabase's built-in model. `Supabase` is a global that only exists inside Edge Functions. */
export const gteSmall: Embedder = async (text) => {
  const runtime = (globalThis as { Supabase?: { ai: { Session: new (model: string) => AiSession } } }).Supabase
  if (!runtime) throw new Error('The built-in embedding model is only available in an Edge Function.')
  session ??= new runtime.ai.Session('gte-small')
  return Array.from((await session.run(text, { mean_pool: true, normalize: true })) as ArrayLike<number>)
}
