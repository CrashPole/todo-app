// shelf-suggest: the Shelf's suggestion of the week, a real book, podcast or audiobook with its reason.
//
// POST { week: "YYYY-MM-DD" (the Monday, in the owner's time zone), another?: true } with the user's
// session token in the Authorization header. Returns the week's saved pick, or makes one: ideas from
// Gemini (GEMINI_API_KEY, using one of the day's sorting slots) or plain templates, each checked in
// Open Library or the Apple Podcasts directory (see suggest.ts), then saved to `shelf_picks` as the
// user. `another` replaces this week's pick with a different one. Reads only the owner's books,
// quotes and interests, never journal or gratitude entries.
//
// 200 { pick: ShelfPick | null }
// 4xx/5xx { error }

import { createClient } from '@supabase/supabase-js'
import { type Candidate, geminiCandidates, type QuoteEntry, type ShelfEntry, suggest, validWeek } from './suggest.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const PICK_COLUMNS = 'id, week, format, title, creator, reason, source, url, cover_url, created_at'
const DEFAULT_DAILY_LIMIT = 20

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)
  try {
    const key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? ''
    const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: auth, error: authError } = await db.auth.getUser(token)
    if (authError || !auth.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)

    const body = (await req.json().catch(() => null)) as { week?: unknown; another?: unknown } | null
    const week = body?.week
    if (!validWeek(week, new Date())) return json({ error: 'Send the Monday of this week as week.' }, 400)

    const { data: saved, error: savedError } = await db.from('shelf_picks').select(PICK_COLUMNS).eq('week', week).maybeSingle()
    if (savedError) throw savedError
    if (saved && body?.another !== true) return json({ pick: saved }, 200)

    const [items, profile, earlier] = await Promise.all([
      db.from('items').select('kind, title, body, status, data').in('kind', ['book', 'quote']).limit(500),
      db.from('profiles').select('research_interests').maybeSingle(),
      db.from('shelf_picks').select('title').order('week', { ascending: false }).limit(30),
    ])
    if (items.error) throw items.error
    const shelf: ShelfEntry[] = []
    const quotes: QuoteEntry[] = []
    for (const row of items.data ?? []) {
      const data = (row.data ?? {}) as Record<string, unknown>
      const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
      if (row.kind === 'book') {
        const format = data.format === 'podcast' || data.format === 'audiobook' ? data.format : 'book'
        const status = row.status === 'reading' || row.status === 'done' ? row.status : 'want'
        shelf.push({ title: row.title, author: text(data.author), format, status })
      } else if (row.status !== 'archived') {
        quotes.push({ text: text(row.body) ?? row.title, author: text(data.author), source: text(data.source) })
      }
    }
    const ctx = {
      shelf,
      quotes,
      interests: profile.data?.research_interests ?? '',
      suggested: (earlier.data ?? []).map((r) => r.title),
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
    const ask = apiKey
      ? async (): Promise<Candidate[]> => {
        // The AI shares the sorter's daily limit, so the bill stays capped.
        const { data: slot } = await db.rpc('take_sort_slot', { daily_limit: dailyLimit(Deno.env.get('SORTER_DAILY_LIMIT')) })
        if (slot !== true) return []
        return geminiCandidates(ctx, { apiKey, model: Deno.env.get('SHELF_MODEL'), fetch })
      }
      : undefined
    const { pick, by } = await suggest(ctx, week, fetch, ask)
    console.log(JSON.stringify({ fn: 'shelf-suggest', by, found: Boolean(pick) }))
    if (!pick) return json({ pick: saved ?? null }, 200)

    if (saved) {
      const { error } = await db.from('shelf_picks').delete().eq('id', saved.id)
      if (error) throw error
    }
    const { data: row, error } = await db.from('shelf_picks').insert({ week, ...pick }).select(PICK_COLUMNS).single()
    if (error) {
      // Another device saved this week's pick a moment earlier: show that one.
      if (error.code === '23505') {
        const again = await db.from('shelf_picks').select(PICK_COLUMNS).eq('week', week).maybeSingle()
        return json({ pick: again.data ?? null }, 200)
      }
      throw error
    }
    return json({ pick: row }, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'shelf-suggest', error: String(error) }))
    return json({ error: "Couldn't find a suggestion right now." }, 502)
  }
})

function dailyLimit(value: string | undefined): number {
  const text = value?.trim() ?? ''
  return /^\d{1,6}$/.test(text) ? Number(text) : DEFAULT_DAILY_LIMIT
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
