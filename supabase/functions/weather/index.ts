// weather: rain for the next two hours, temperature, wind and the next 24 hours for one point.
//
// POST { lat, lon } with the user's session token in the Authorization header. The point is
// rounded to 2 decimals before anything is fetched or logged. Free sources, no key: Buienradar
// in the Netherlands and Belgium, Open-Meteo everywhere (see weather.ts). Cached 5 minutes.
//
// 200 { source, attribution, now, rain, hours }
// 4xx/5xx { error }

import { createClient } from '@supabase/supabase-js'
import { fetchWeather, readPoint, WeatherCache } from './weather.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const cache = new WeatherCache()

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
    const point = readPoint(await req.json().catch(() => null))
    if (!point) return json({ error: 'Send a lat and lon.' }, 400)
    const cached = cache.get(point.lat, point.lon)
    if (cached) return json(cached, 200)
    const weather = await fetchWeather(point.lat, point.lon, fetch)
    cache.set(point.lat, point.lon, weather)
    // The source only, never the place.
    console.log(JSON.stringify({ fn: 'weather', source: weather.source }))
    return json(weather, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'weather', error: String(error) }))
    return json({ error: "Couldn't reach the weather right now." }, 502)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
