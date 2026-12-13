// namaz: official Diyanet prayer times for the Gratitude tab (see namaz.ts).
//
// POST with the user's session token in the Authorization header, and one of:
//   { op: 'countries' }                        → 200 { countries: [{ id, name }] }
//   { op: 'regions', country, state? }         → 200 { states: [...], districts: [...] }
//   { op: 'times', district }                  → 200 { name, qibla, qiblaTime, today, days }
// Ids are Diyanet's own, digits only. Nothing about the user is sent to Diyanet or logged.
// 4xx/5xx { error }

import { createClient } from '@supabase/supabase-js'
import { fetchCountries, fetchRegions, fetchTimes, isId, type Option, type Regions, type Times, TtlCache } from './namaz.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const DAY = 24 * 60 * 60_000
const countries = new TtlCache<Option[]>(DAY, 1)
const regions = new TtlCache<Regions>(DAY)
const times = new TtlCache<Times>(6 * 60 * 60_000)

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

    const body = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>
    if (body.op === 'countries') {
      const hit = countries.get('all') ?? (await fetchCountries(fetch))
      if (hit.length) countries.set('all', hit)
      return json({ countries: hit }, 200)
    }
    if (body.op === 'regions') {
      if (!isId(body.country) || (body.state !== undefined && body.state !== null && !isId(body.state))) {
        return json({ error: 'Send a country (and a state) id.' }, 400)
      }
      const state = isId(body.state) ? body.state : null
      const k = `${body.country}/${state ?? ''}`
      const hit = regions.get(k) ?? (await fetchRegions(body.country, state, fetch))
      regions.set(k, hit)
      return json(hit, 200)
    }
    if (body.op === 'times') {
      if (!isId(body.district)) return json({ error: 'Send a district id.' }, 400)
      const hit = times.get(body.district) ?? (await fetchTimes(body.district, fetch))
      times.set(body.district, hit)
      console.log(JSON.stringify({ fn: 'namaz', op: 'times', days: hit.days.length }))
      return json(hit, 200)
    }
    return json({ error: 'Unknown op.' }, 400)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'namaz', error: String(error) }))
    return json({ error: "Couldn't reach Diyanet right now." }, 502)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
