// process-capture: sorts one brain dump into items with Gemini (default when GEMINI_API_KEY
// is set) or Claude.
//
// POST { capture_id: uuid, timezone?: "Europe/London" }
// with the user's session token in the Authorization header (supabase.functions.invoke
// sends it). Every database call runs as that user, so Row Level Security applies.
//
// 200 { capture_id, status: "done", already_done, summary, items, links, new_categories }
// 4xx/5xx { error, code, capture_id? }. When sorting fails the capture is also left with
// status "failed" and the same `error`, and calling again retries it. Past the daily limit
// (429 daily_limit) it goes back to "queued" instead, to be sorted another day.
//
// Secrets: GEMINI_API_KEY (or ANTHROPIC_API_KEY).
// Optional: SORTER_PROVIDER ("gemini" | "claude"), SORTER_MODEL, SORTER_EFFORT, SORTER_DEADLINE_MS,
// SORTER_DAILY_LIMIT (sorts per person per day, 20 by default).

import { createClient } from '@supabase/supabase-js'
import { embedPending, gteSmall, SupabaseEmbeddingStore } from '../_shared/embedding/embed.ts'
import { readLink } from '../_shared/link-reader/read-link.ts'
import { CONTRACT } from './contract.ts'
import { ProcessError, toProcessError } from './errors.ts'
import { dailyLimit } from './limit.ts'
import { processCapture } from './pipeline.ts'
import { createSorter, resolveSorterConfig } from './sorter.ts'
import { SupabaseStore } from './store.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  let captureId: string | undefined
  try {
    if (req.method !== 'POST') throw new ProcessError('Use POST.', 405, 'bad_request')
    const body = await readBody(req)
    captureId = body.captureId

    const authorization = req.headers.get('Authorization') ?? ''
    const token = authorization.replace(/^Bearer\s+/i, '')
    if (!token) throw new ProcessError('Sign in first.', 401, 'unauthorized')

    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEY'), {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await db.auth.getUser(token)
    if (error || !data.user) throw new ProcessError('Your session has expired. Sign in again.', 401, 'unauthorized')

    const sorterConfig = resolveSorterConfig((name) => Deno.env.get(name))

    const result = await processCapture(
      {
        store: new SupabaseStore(db, data.user.id),
        sort: createSorter({ ...sorterConfig, contract: CONTRACT }),
        readLink: (url) => readLink(url),
        contract: CONTRACT,
        dailyLimit: dailyLimit(Deno.env.get('SORTER_DAILY_LIMIT')),
        timeZone: body.timeZone,
        // Logs ids, models and token counts only, never the dump itself.
        log: (message, extra) => console.log(JSON.stringify({ fn: 'process-capture', message, ...extra })),
      },
      body.captureId,
    )
    if (!result.already_done && result.items.length) inBackground(embedItems(new SupabaseEmbeddingStore(db)))
    return json(result, 200)
  } catch (error) {
    const problem = toProcessError(error)
    if (problem.httpStatus >= 500) console.error(JSON.stringify({ fn: 'process-capture', error: String(error) }))
    return json({ error: problem.message, code: problem.code, capture_id: captureId }, problem.httpStatus)
  }
})

/** Best effort: items this misses are embedded the next time the app opens. */
async function embedItems(store: SupabaseEmbeddingStore): Promise<void> {
  try {
    await embedPending(store, gteSmall)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'process-capture', message: 'embedding failed', error: String(error) }))
  }
}

/** Keeps the worker alive until `work` is done, without making the app wait for it. */
function inBackground(work: Promise<void>): void {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(work: Promise<void>): void } }).EdgeRuntime
  runtime?.waitUntil(work)
}

async function readBody(req: Request): Promise<{ captureId: string; timeZone: string }> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    throw new ProcessError('Send a JSON body like {"capture_id": "..."}.', 400, 'bad_request')
  }
  const { capture_id, timezone } = (body ?? {}) as { capture_id?: unknown; timezone?: unknown }
  if (typeof capture_id !== 'string' || !UUID.test(capture_id)) {
    throw new ProcessError('`capture_id` must be the id of a dump.', 400, 'bad_request')
  }
  return { captureId: capture_id, timeZone: validTimeZone(timezone) ?? 'UTC' }
}

function validTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: value })
    return value
  } catch {
    return undefined
  }
}

function env(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name)
    if (value) return value
  }
  throw new ProcessError(`Server misconfigured: ${names[0]} is not set.`, 500, 'internal')
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
