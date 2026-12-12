// news: headlines from the feeds the user follows (profiles.news_feeds).
//
// POST {} with the user's session token in the Authorization header. Feeds are read into the
// shared cache table news_feed_cache at most every few hours (see news.ts); only this function,
// with the service role, writes that table. Users can read the rows of feeds they follow.
//
// 200 { feeds: [{ url, title, site, items: [{ title, url, published, summary }], fetched_at, error }] }
// 4xx/5xx { error }

import { createClient } from '@supabase/supabase-js'
import { type CachedFeed, type FeedStore, feedUrls, freshFeeds } from './news.ts'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const COLUMNS = 'url, title, site, items, fetched_at, error'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS })
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? ''
    const key = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? ''
    const userDb = createClient(url, key, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data, error } = await userDb.auth.getUser(token)
    if (error || !data.user) return json({ error: 'Your session has expired. Sign in again.' }, 401)

    // The user's own list, read through their own session (RLS).
    const profile = await userDb.from('profiles').select('news_feeds').maybeSingle()
    if (profile.error) throw profile.error
    const urls = feedUrls(profile.data?.news_feeds)
    if (urls.length === 0) return json({ feeds: [] }, 200)

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const store: FeedStore = {
      async load(list) {
        const { data, error } = await admin.from('news_feed_cache').select(COLUMNS).in('url', list)
        if (error) throw error
        return (data ?? []) as CachedFeed[]
      },
      async save(rows) {
        const { error } = await admin.from('news_feed_cache').upsert(rows, { onConflict: 'url' })
        if (error) throw error
      },
    }
    const feeds = await freshFeeds(urls, store, { enrichThumbnails: true })
    // Counts only, never the addresses.
    console.log(JSON.stringify({ fn: 'news', feeds: feeds.length, failing: feeds.filter((f) => f.error).length }))
    return json({ feeds }, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'news', error: String(error) }))
    return json({ error: "Couldn't load the news right now." }, 502)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}
