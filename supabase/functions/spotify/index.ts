// spotify: the Shelf's Spotify connection and suggestions.
//
// Deployed without the gateway's JWT check, because Spotify's sign-in comes back here as a plain
// GET. Every POST checks the user's session token itself.
//
// POST { op: 'status' }          → { configured, connected }
// POST { op: 'start' }           → { url }  the Spotify sign-in link (PKCE; state kept 15 minutes)
// POST { op: 'disconnect' }      → { ok }   forgets the tokens
// POST { op: 'listen', books }   → { configured, connected, books: [{ id, audiobook, episodes }], shows }
// GET  ?code&state | ?error&state → Spotify's answer to the sign-in: keeps the tokens, then sends
//                                   the tab to kuteos.com/spotify-done.html
//
// Tokens live in spotify_tokens, which only this function (the service role) can read. What is
// sent to Spotify: the titles and authors of the books the app lists (want and reading) and the
// topics in the owner's interests. Nothing else, and nothing is logged but counts.

import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  authorizeUrl,
  challengeFor,
  donePage,
  pickAudiobook,
  pickEpisodes,
  pickShows,
  randomToken,
  readBooks,
  SPOTIFY_CLIENT_ID,
  spotifyReason,
  STATE_TTL_MS,
  topicQueries,
  topicsFrom,
  TtlCache,
  type Audiobook,
  type Episode,
  type Show,
} from './spotify.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/spotify`
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API = 'https://api.spotify.com/v1'

interface Listen {
  configured: true
  connected: true
  books: { id: string; audiobook: Audiobook | null; episodes: Episode[] }[]
  shows: Show[]
  /** Spotify calls made and the ones that failed, by HTTP status: for finding out why a list is empty. */
  checked: { calls: number; failed: Record<string, number>; reason?: string }
}

const cache = new TtlCache<Listen>(6 * 3600_000)

function admin(): SupabaseClient {
  return createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method === 'GET') return callback(new URL(req.url))
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)
  try {
    const db = admin()
    const { data: auth, error: authError } = await db.auth.getUser(token)
    if (authError || !auth.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)
    const userId = auth.user.id
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const op = body?.op

    if (op === 'status') {
      if (!SPOTIFY_CLIENT_ID) return json({ configured: false, connected: false }, 200)
      const { data } = await db.from('spotify_tokens').select('user_id').eq('user_id', userId).maybeSingle()
      return json({ configured: true, connected: !!data }, 200)
    }

    if (op === 'start') {
      if (!SPOTIFY_CLIENT_ID) return json({ error: 'Spotify is not set up yet.' }, 409)
      const state = randomToken(32)
      const verifier = randomToken(48)
      // Links stay good for 15 minutes each, so a fresh one never spoils one being used; the
      // ones past that go.
      await db.from('spotify_auth_states').delete().lt('created_at', new Date(Date.now() - STATE_TTL_MS).toISOString())
      const { error } = await db.from('spotify_auth_states').insert({ state, user_id: userId, verifier })
      if (error) throw error
      return json({ url: authorizeUrl(SPOTIFY_CLIENT_ID, REDIRECT_URI, state, await challengeFor(verifier)) }, 200)
    }

    if (op === 'disconnect') {
      await db.from('spotify_tokens').delete().eq('user_id', userId)
      cache.drop(`${userId}:`)
      return json({ ok: true }, 200)
    }

    if (op === 'listen') {
      if (!SPOTIFY_CLIENT_ID) return json({ configured: false, connected: false }, 200)
      const access = await accessToken(db, userId)
      if (!access) return json({ configured: true, connected: false }, 200)
      const books = readBooks(body)
      const { data: profile } = await db.from('profiles').select('research_interests').eq('user_id', userId).maybeSingle()
      const topics = topicsFrom(String((profile as { research_interests?: unknown } | null)?.research_interests ?? ''))
      const key = `${userId}:${JSON.stringify(books)}:${topics.join('|')}`
      const hit = body?.fresh ? undefined : cache.get(key)
      if (hit) return json(hit, 200)
      const result = await listen(access, books, topics)
      cache.set(key, result)
      console.log(JSON.stringify({ fn: 'spotify', books: books.length, audiobooks: result.books.filter((b) => b.audiobook).length, shows: result.shows.length, checked: result.checked }))
      return json(result, 200)
    }

    return json({ error: 'Unknown request.' }, 400)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'spotify', error: String(error).slice(0, 200) }))
    return json({ error: "Couldn't reach Spotify right now." }, 502)
  }
})

/** Spotify's answer to a sign-in: swap the code for tokens and keep them for the user. */
async function callback(url: URL): Promise<Response> {
  const state = url.searchParams.get('state') ?? ''
  const code = url.searchParams.get('code')
  if (!SPOTIFY_CLIENT_ID || !/^[\w-]{32,128}$/.test(state)) return redirect(donePage(false, 'state'))
  const db = admin()
  const { data: row } = await db.from('spotify_auth_states').select('user_id, verifier, created_at').eq('state', state).maybeSingle()
  // A state works once.
  await db.from('spotify_auth_states').delete().eq('state', state)
  if (!row || Date.now() - new Date(row.created_at).getTime() > STATE_TTL_MS) return redirect(donePage(false, 'expired'))
  if (!code) return redirect(donePage(false, url.searchParams.get('error') ?? 'denied'))

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: SPOTIFY_CLIENT_ID,
      code_verifier: row.verifier,
    }),
  })
  const tokens = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok || typeof tokens?.refresh_token !== 'string' || typeof tokens.access_token !== 'string') {
    console.error(JSON.stringify({ fn: 'spotify', step: 'token', status: res.status }))
    return redirect(donePage(false, 'token'))
  }
  const { error } = await db.from('spotify_tokens').upsert({
    user_id: row.user_id,
    refresh_token: tokens.refresh_token,
    access_token: tokens.access_token,
    expires_at: new Date(Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 60_000).toISOString(),
    scope: typeof tokens.scope === 'string' ? tokens.scope : null,
  })
  if (error) return redirect(donePage(false, 'save'))
  cache.drop(`${row.user_id}:`)
  return redirect(donePage(true))
}

/** A working access token for the user, refreshed when it has run out; null when not connected. */
async function accessToken(db: SupabaseClient, userId: string): Promise<string | null> {
  const { data: row } = await db.from('spotify_tokens').select('refresh_token, access_token, expires_at').eq('user_id', userId).maybeSingle()
  if (!row) return null
  if (row.access_token && row.expires_at && new Date(row.expires_at).getTime() > Date.now()) return row.access_token
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: row.refresh_token, client_id: SPOTIFY_CLIENT_ID }),
  })
  const tokens = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok || typeof tokens?.access_token !== 'string') {
    // Access was taken back in Spotify: forget the tokens so the app offers to connect again.
    if (res.status === 400 || res.status === 401) await db.from('spotify_tokens').delete().eq('user_id', userId)
    return null
  }
  await db
    .from('spotify_tokens')
    .update({
      access_token: tokens.access_token,
      // Spotify may hand out a new refresh token; the old one then stops working.
      refresh_token: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : row.refresh_token,
      expires_at: new Date(Date.now() + (Number(tokens.expires_in) || 3600) * 1000 - 60_000).toISOString(),
    })
    .eq('user_id', userId)
  return tokens.access_token
}

type Checked = Listen['checked']

async function spotify(access: string, path: string, checked: Checked): Promise<unknown> {
  checked.calls++
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${access}` } }).catch(() => null)
  if (!res?.ok) {
    const status = String(res?.status ?? 'network')
    checked.failed[status] = (checked.failed[status] ?? 0) + 1
    // The first refusal's own words: they say what to fix (a user not registered, a lapsed Premium).
    if (res && !checked.reason) checked.reason = spotifyReason(await res.json().catch(() => null), res.status)
    console.error(JSON.stringify({ fn: 'spotify', step: path.split('?')[0], status, reason: checked.reason }))
    return null
  }
  return res.json().catch(() => null)
}

const search = (access: string, q: string, type: string, limit: number, checked: Checked) =>
  spotify(access, `/search?${new URLSearchParams({ q, type, limit: String(Math.min(limit, 10)) })}`, checked)

async function listen(access: string, books: { id: string; title: string; author: string | null }[], topics: string[]): Promise<Listen> {
  const checked: Checked = { calls: 0, failed: {} }
  const perBook = await Promise.all(
    books.map(async (book) => {
      const q = [book.title, book.author].filter(Boolean).join(' ')
      const [audio, episodes] = await Promise.all([search(access, q, 'audiobook', 5, checked), search(access, q, 'episode', 8, checked)])
      return { id: book.id, audiobook: pickAudiobook(book, audio), episodes: pickEpisodes(book, episodes) }
    }),
  )
  const saved = await spotify(access, '/me/shows?limit=50', checked)
  const skip = new Set(
    (((saved as { items?: { show?: { id?: string } }[] } | null)?.items ?? []).map((i) => i.show?.id).filter(Boolean) as string[]),
  )
  const shows: Show[] = []
  for (const topic of topics) {
    // The whole phrase first, then fewer key words, until one yields matching shows.
    for (const q of topicQueries(topic)) {
      const picked = pickShows(topic, await search(access, q, 'show', 10, checked), skip)
      if (!picked.length) continue
      for (const s of picked) skip.add(s.id)
      shows.push(...picked)
      break
    }
  }
  return { configured: true, connected: true, books: perBook, shows, checked }
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store' } })
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } })
}
