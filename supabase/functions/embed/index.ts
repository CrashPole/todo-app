// embed: gives the caller's items the embeddings that "related items" search uses.
//
// POST with the user's session token in the Authorization header. Embeds one small batch
// of items that have none (new, edited, or from before this existed), newest first.
//
// 200 { embedded, remaining }: call again while `remaining` is above 0 and `embedded` too.
// 4xx/5xx { error }

import { createClient } from '@supabase/supabase-js'
import { embedPending, gteSmall, SupabaseEmbeddingStore } from '../_shared/embedding/embed.ts'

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
    const result = await embedPending(new SupabaseEmbeddingStore(db), gteSmall)
    // Counts only, never what the items say.
    console.log(JSON.stringify({ fn: 'embed', ...result }))
    return json(result, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'embed', error: String(error) }))
    return json({ error: "Couldn't prepare related items." }, 500)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
