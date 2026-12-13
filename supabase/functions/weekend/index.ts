// weekend: finds Parties and Culture events for the coming Friday–Sunday in the owner's typed city,
// using Gemini with Google Search grounding (GEMINI_API_KEY + SORTER_MODEL).
//
// POST { category?: 'parties' | 'culture', force?: boolean } with the user's session token in the
// Authorization header. POST { check_links: true } instead rechecks the links already stored for
// this weekend (plain fetches, no search): a broken one is repaired or, if the event was not saved,
// dropped; a saved event's to-do gets the repaired link too. Reads `weekend_prefs` (city, interests) and `profiles.time_zone` through the
// caller's RLS-scoped client. Only the city and the interests ever go to Gemini.
//
// 200 { status: 'ok' | 'no_city' | 'limit', weekend_start, events, looks, looked }
// 4xx/5xx { error }

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  CATEGORIES,
  cleanCity,
  cleanInterests,
  comingWeekend,
  DEFAULT_DAILY_LIMIT,
  findWeekendEvents,
  isAutoLookDue,
  type WeekendCategory,
  WeekendError,
  type WeekendLook,
} from './weekend.ts'
import { verifyEventLinks } from './links.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const EVENT_COLUMNS = 'id, weekend_start, category, city, name, venue, starts_on, start_time, price, reason, link, decision, item_id, fetched_at'
const LOOK_COLUMNS = 'weekend_start, category, city, interests, looked_at'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)

  try {
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? ''
    const db = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: auth, error: authError } = await db.auth.getUser(token)
    if (authError || !auth.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)

    const body = (await req.json().catch(() => null)) as { category?: unknown; force?: unknown; check_links?: unknown } | null
    const requested: WeekendCategory[] =
      body?.category === 'parties' || body?.category === 'culture' ? [body.category] : [...CATEGORIES]
    const force = body?.force === true
    const checkLinks = body?.check_links === true

    const [prefsRes, profileRes] = await Promise.all([
      db.from('weekend_prefs').select('city, parties_interests, culture_interests').maybeSingle(),
      db.from('profiles').select('time_zone').maybeSingle(),
    ])
    if (prefsRes.error) throw prefsRes.error
    const timeZone = typeof profileRes.data?.time_zone === 'string' && profileRes.data.time_zone ? profileRes.data.time_zone : 'UTC'
    const now = new Date()
    const window = comingWeekend(now, timeZone)

    const city = cleanCity(prefsRes.data?.city)
    if (!city) {
      return json({ status: 'no_city', weekend_start: window.friday, events: [], looks: [], looked: [] }, 200)
    }
    const byCategory: Record<WeekendCategory, string[]> = {
      parties: cleanInterests(prefsRes.data?.parties_interests),
      culture: cleanInterests(prefsRes.data?.culture_interests),
    }

    const [eventsRes, looksRes] = await Promise.all([
      db
        .from('weekend_events')
        .select(EVENT_COLUMNS)
        .eq('weekend_start', window.friday)
        .order('starts_on', { ascending: true })
        .order('start_time', { ascending: true, nullsFirst: false }),
      db.from('weekend_looks').select(LOOK_COLUMNS).eq('weekend_start', window.friday),
    ])
    if (eventsRes.error) throw eventsRes.error
    if (looksRes.error) throw looksRes.error

    const existingLooks = new Map<WeekendCategory, WeekendLook>()
    for (const row of (looksRes.data ?? []) as WeekendLook[]) {
      existingLooks.set(row.category, row)
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim()
    // The sorter's model, when it is a Gemini one: Search grounding needs Gemini, and the sorter
    // may be set to Claude.
    const sorterModel = Deno.env.get('SORTER_MODEL')?.trim() ?? ''
    const model = /^gemini-/i.test(sorterModel) ? sorterModel : undefined
    const limit = dailyLimit(Deno.env.get('WEEKEND_DAILY_LIMIT'))

    if (checkLinks) await recheckStoredLinks(db, (eventsRes.data ?? []) as StoredEvent[], window.from)

    const due = checkLinks
      ? []
      : requested.filter(
          (cat) => force || isAutoLookDue(existingLooks.get(cat) ?? null, window, city, byCategory[cat], now, timeZone),
        )

    let status: 'ok' | 'limit' = 'ok'
    const looked: WeekendCategory[] = []

    if (due.length > 0) {
      if (!apiKey) {
        return json({ error: 'Event search is not configured yet (missing Gemini API key).' }, 503)
      }
      // Remove stale past weekends quietly so the table stays small.
      await db.from('weekend_events').delete().lt('weekend_start', window.friday)
      await db.from('weekend_looks').delete().lt('weekend_start', window.friday)

      for (const cat of due) {
        const { data: slot, error: slotErr } = await db.rpc('take_weekend_slot', { daily_limit: limit })
        if (slotErr) throw slotErr
        if (slot !== true) {
          status = 'limit'
          break
        }
        const found = await findWeekendEvents(city, cat, byCategory[cat], window, { apiKey, model, fetch })
        looked.push(cat)

        // Keep saved and dismissed rows untouched; replace only undecided ones.
        const keptLinks = new Set(
          (eventsRes.data ?? [])
            .filter((e) => e.category === cat && e.decision !== 'new')
            .map((e) => String(e.link).toLowerCase()),
        )
        const delRes = await db
          .from('weekend_events')
          .delete()
          .eq('weekend_start', window.friday)
          .eq('category', cat)
          .eq('decision', 'new')
        if (delRes.error) throw delRes.error

        const toInsert = found
          .filter((ev) => !keptLinks.has(ev.link.toLowerCase()))
          .map((ev) => ({
            weekend_start: window.friday,
            category: cat,
            city,
            name: ev.name,
            venue: ev.venue,
            starts_on: ev.starts_on,
            start_time: ev.start_time,
            price: ev.price,
            reason: ev.reason,
            link: ev.link,
            fetched_at: now.toISOString(),
          }))
        if (toInsert.length > 0) {
          const ins = await db
            .from('weekend_events')
            .upsert(toInsert, { onConflict: 'user_id,weekend_start,category,link', ignoreDuplicates: true })
          if (ins.error) throw ins.error
        }

        const lookRow = {
          weekend_start: window.friday,
          category: cat,
          city,
          interests: byCategory[cat],
          looked_at: now.toISOString(),
        }
        const up = await db.from('weekend_looks').upsert(lookRow, { onConflict: 'user_id,weekend_start,category' })
        if (up.error) throw up.error
        console.log(JSON.stringify({ fn: 'weekend', category: cat, found: found.length, inserted: toInsert.length }))
      }
    }

    // Read back the authoritative lists (always excluding past days of an ongoing weekend).
    const [freshEvents, freshLooks] = await Promise.all([
      db
        .from('weekend_events')
        .select(EVENT_COLUMNS)
        .eq('weekend_start', window.friday)
        .gte('starts_on', window.from)
        .order('starts_on', { ascending: true })
        .order('start_time', { ascending: true, nullsFirst: false }),
      db.from('weekend_looks').select(LOOK_COLUMNS).eq('weekend_start', window.friday),
    ])
    if (freshEvents.error) throw freshEvents.error
    if (freshLooks.error) throw freshLooks.error

    return json(
      {
        status,
        weekend_start: window.friday,
        events: freshEvents.data ?? [],
        looks: freshLooks.data ?? [],
        looked,
      },
      200,
    )
  } catch (error) {
    if (error instanceof WeekendError) {
      console.error(JSON.stringify({ fn: 'weekend', status: error.status, error: error.message }))
      return json({ error: error.message }, error.status)
    }
    console.error(JSON.stringify({ fn: 'weekend', error: String(error).slice(0, 200) }))
    return json({ error: "Couldn't load weekend events right now." }, 502)
  }
})

interface StoredEvent {
  id: string
  weekend_start: string
  category: string
  city: string
  name: string
  venue: string
  starts_on: string
  start_time: string | null
  price: string | null
  reason: string
  link: string
  decision: string
  item_id: string | null
  fetched_at: string
}

// deno-lint-ignore no-explicit-any
type Db = SupabaseClient<any, 'public', 'public', any, any>

/**
 * Rechecks the stored links of this weekend's undecided and saved events. A repaired event is
 * stored again with the new link (the user may insert and delete their rows, not change a link)
 * and the old row removed; a saved one keeps its decision and to-do, and the to-do's link follows.
 * An undecided event with no working link is removed; a saved one is left as it is.
 */
async function recheckStoredLinks(db: Db, stored: StoredEvent[], from: string): Promise<void> {
  const live = stored.filter((e) => e.decision !== 'dismissed' && e.starts_on >= from)
  const checked = await verifyEventLinks(live, [], fetch)
  let repaired = 0
  let dropped = 0
  for (const { event: ev, link, changed } of checked) {
    if (!changed) continue
    if (!link) {
      if (ev.decision === 'new') {
        const del = await db.from('weekend_events').delete().eq('id', ev.id)
        if (!del.error) dropped++
      }
      continue
    }
    const { id: _id, ...row } = ev
    const ins = await db
      .from('weekend_events')
      .upsert({ ...row, link }, { onConflict: 'user_id,weekend_start,category,link', ignoreDuplicates: true })
      .select('id')
    if (ins.error) {
      console.error(JSON.stringify({ fn: 'weekend', recheck: 'insert', error: ins.error.message }))
      continue
    }
    // Already listed under the new link: keep a saved row rather than lose its decision.
    if ((ins.data ?? []).length === 0 && ev.decision === 'saved') continue
    await db.from('weekend_events').delete().eq('id', ev.id)
    repaired++
    if (ev.decision === 'saved' && ev.item_id) await moveTodoLink(db, ev.item_id, ev.link, link)
  }
  console.log(JSON.stringify({ fn: 'weekend', recheck: live.length, repaired, dropped }))
}

/** Points a saved event's to-do at the repaired link, if it still has the old one. */
async function moveTodoLink(db: Db, itemId: string, from: string, to: string): Promise<void> {
  const { data } = await db.from('items').select('data').eq('id', itemId).maybeSingle()
  const current = (data as { data?: Record<string, unknown> } | null)?.data
  if (!current || current.url !== from) return
  const up = await db.from('items').update({ data: { ...current, url: to } }).eq('id', itemId)
  if (up.error) console.error(JSON.stringify({ fn: 'weekend', recheck: 'todo', error: up.error.message }))
}

function dailyLimit(value: string | undefined): number {
  const text = value?.trim() ?? ''
  return /^\d{1,4}$/.test(text) ? Number(text) : DEFAULT_DAILY_LIMIT
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
