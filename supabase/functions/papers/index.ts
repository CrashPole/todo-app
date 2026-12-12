// papers: today's research paper for the caller.
//
// POST with the user's session token in the Authorization header (the body is ignored). Reads
// the research interests from their profile, and the first call of their day searches OpenAlex
// (with the OPENALEX_API_KEY secret, a free key) and arXiv (no key), ranks the results with the built-in embedding model and stores one
// pick in paper_picks (see papers.ts); later calls that day return the same pick. Save, skip and
// "more like this" are written by the app straight to paper_picks.feedback, and steer later picks.
//
// 200 { status: 'ok', pick } | { status: 'no-interests' } | { status: 'none-found' } | { status: 'unreachable' }
// 4xx/5xx { error }
//
// Each search is logged with how every request went: the HTTP status or error, OpenAlex's reason
// for a refusal, the tries and how many papers came back; then how many papers were embedded and
// how long that took. Interests and titles are never logged.

import { createClient } from '@supabase/supabase-js'
import { gteSmall } from '../_shared/embedding/embed.ts'
import { pickToday } from './papers.ts'
import { SupabasePaperStore } from './store.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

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
    const { data, error } = await db.auth.getUser(token)
    if (error || !data.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)
    const apiKey = Deno.env.get('OPENALEX_API_KEY')?.trim() || null
    const result = await pickToday({
      store: new SupabasePaperStore(db),
      fetcher: fetch,
      embed: gteSmall,
      apiKey,
      log: (entry) => console.log(JSON.stringify({ fn: 'papers', key: apiKey !== null, ...entry })),
    })
    // The outcome and source only, never the interests or the paper.
    console.log(JSON.stringify({ fn: 'papers', status: result.status, source: 'pick' in result ? result.pick.source : null }))
    return json(result, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'papers', error: String(error) }))
    return json({ error: "Couldn't find today's paper." }, 500)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
