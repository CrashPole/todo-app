// paper_picks and profiles through supabase-js. The client carries the caller's JWT, so Row
// Level Security keeps every read and write to their own rows.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Feedback, Paper, PaperPick, PaperStore, PastFeedback } from './papers.ts'

/** What the app gets back: everything but the embedding and the score. */
export const PICK_COLUMNS =
  'id,local_date,source,source_id,title,authors,venue,abstract,url,published_on,open_access,feedback,item_id'

const FEEDBACK = new Set<Feedback>(['saved', 'skipped', 'more'])

/** pgvector comes back from PostgREST as the text "[0.1,0.2,...]". */
export function readVector(value: unknown): number[] | null {
  let list: unknown = value
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value)
    } catch {
      return null
    }
  }
  return Array.isArray(list) && list.length > 0 && list.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? (list as number[])
    : null
}

export class SupabasePaperStore implements PaperStore {
  constructor(private readonly db: SupabaseClient) {}

  async profile() {
    const { data, error } = await this.db.from('profiles').select('time_zone,research_interests').maybeSingle()
    if (error) throw new Error(`Database error while reading the profile: ${error.message}`)
    return (data as { time_zone: string; research_interests: string } | null) ?? null
  }

  async pickFor(date: string): Promise<PaperPick | null> {
    const { data, error } = await this.db.from('paper_picks').select(PICK_COLUMNS).eq('local_date', date).maybeSingle()
    if (error) throw new Error(`Database error while reading today's paper: ${error.message}`)
    return (data as PaperPick | null) ?? null
  }

  async seenIds(): Promise<Set<string>> {
    const { data, error } = await this.db
      .from('paper_picks')
      .select('source_id')
      .order('local_date', { ascending: false })
      .limit(1000)
    if (error) throw new Error(`Database error while reading earlier papers: ${error.message}`)
    return new Set(((data ?? []) as { source_id: string }[]).map((r) => r.source_id))
  }

  async feedback(): Promise<PastFeedback[]> {
    const { data, error } = await this.db
      .from('paper_picks')
      .select('feedback,embedding')
      .not('feedback', 'is', null)
      .not('embedding', 'is', null)
      .order('feedback_at', { ascending: false, nullsFirst: false })
      .limit(30)
    if (error) throw new Error(`Database error while reading paper feedback: ${error.message}`)
    return ((data ?? []) as { feedback: Feedback; embedding: unknown }[]).flatMap((row) => {
      const embedding = readVector(row.embedding)
      return embedding && FEEDBACK.has(row.feedback) ? [{ feedback: row.feedback, embedding }] : []
    })
  }

  async insert(date: string, paper: Paper, embedding: number[], score: number): Promise<PaperPick | null> {
    const { data, error } = await this.db
      .from('paper_picks')
      .insert({ ...paper, local_date: date, embedding: JSON.stringify(embedding), score })
      .select(PICK_COLUMNS)
      .single()
    if (error) {
      // Unique (user_id, local_date): another call stored today's pick first.
      if (error.code === '23505') return null
      throw new Error(`Database error while saving today's paper: ${error.message}`)
    }
    return data as PaperPick
  }
}
