// Keeps the shared feed cache fresh: a feed is read again when its copy is over STALE_MS old
// (sooner after an error), never more often. Feeds are fetched through the link reader's
// guarded fetch: http and https only, public addresses only (every redirect checked), a time
// limit and a size cap.

import { fetchPage, type FetchOptions } from '../_shared/link-reader/fetch-page.ts'
import { LinkError } from '../_shared/link-reader/types.ts'
import { discoverFeed, type Headline, looksLikeHtml, MAX_URL, parseFeed, type ParsedFeed } from './feed.ts'

/** A row of `news_feed_cache`. */
export interface CachedFeed {
  url: string
  title: string | null
  site: string | null
  items: Headline[]
  fetched_at: string
  error: string | null
}

export interface FeedStore {
  load(urls: string[]): Promise<CachedFeed[]>
  save(rows: CachedFeed[]): Promise<void>
}

export const STALE_MS = 3 * 3_600_000
export const ERROR_RETRY_MS = 30 * 60_000
export const MAX_FEEDS = 20
export const FEED_TIMEOUT_MS = 8_000
export const FEED_MAX_BYTES = 1_500_000
const CONCURRENCY = 4

const ACCEPT = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.5, */*;q=0.1'
// Feeds come with all sorts of content types; images, video and the like are refused.
const TYPES = /^\s*$|xml|rss|atom|rdf|text\/html|text\/plain|application\/octet-stream/i

/** A feed that couldn't be read. The message is safe to show the user. */
export class FeedError extends Error {}

const LINK_MESSAGES: Record<LinkError['code'], string> = {
  bad_url: 'Only public http and https addresses can be read.',
  private_address: 'That address points to a private network, so it isn\'t read.',
  unreachable: "The feed couldn't be reached.",
  timeout: 'The feed took too long to answer.',
  too_many_redirects: 'The feed redirects too many times.',
  http_error: 'The feed answered with an error.',
  not_a_page: "That address isn't an RSS or Atom feed.",
}

/** The feed addresses worth reading from a profile's list: http(s), unique, at most MAX_FEEDS. */
export function feedUrls(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string' || raw.length > MAX_URL || !/^https?:\/\//i.test(raw)) continue
    try {
      new URL(raw)
    } catch {
      continue
    }
    if (!out.includes(raw)) out.push(raw)
    if (out.length === MAX_FEEDS) break
  }
  return out
}

/** Reads one feed. A publisher's web page is followed to the feed it names, once. */
export async function readFeed(url: string, options: FetchOptions = {}): Promise<ParsedFeed> {
  const fetchOptions: FetchOptions = {
    timeoutMs: FEED_TIMEOUT_MS,
    maxBytes: FEED_MAX_BYTES,
    ...options,
    accept: ACCEPT,
    types: TYPES,
  }
  try {
    let page = await fetchPage(url, fetchOptions)
    let feed = parseFeed(page.html, page.finalUrl)
    if (!feed && looksLikeHtml(page.html, page.type)) {
      const found = discoverFeed(page.html, page.finalUrl)
      if (!found) throw new FeedError('This site has no RSS or Atom feed that Kuteos can find.')
      page = await fetchPage(found, fetchOptions)
      feed = parseFeed(page.html, page.finalUrl)
    }
    if (!feed) throw new FeedError("That address isn't an RSS or Atom feed.")
    return feed
  } catch (error) {
    if (error instanceof FeedError) throw error
    if (error instanceof LinkError) {
      const status = /\((\d{3})\)/.exec(error.message)?.[1]
      const message = LINK_MESSAGES[error.code] ?? "The feed couldn't be read."
      throw new FeedError(error.code === 'http_error' && status ? `The feed answered with an error (${status}).` : message)
    }
    throw new FeedError("The feed couldn't be read.")
  }
}

/** True when a cached copy should be read again. */
export function isStale(row: CachedFeed | undefined, now: Date): boolean {
  if (!row) return true
  const age = now.getTime() - Date.parse(row.fetched_at)
  if (!Number.isFinite(age)) return true
  return age >= (row.error ? ERROR_RETRY_MS : STALE_MS)
}

/**
 * The cached copy of each feed, in the order given, reading again (and saving) the ones that
 * are missing or stale. A feed that fails keeps its last headlines, with the error beside them.
 */
export async function freshFeeds(
  urls: string[],
  store: FeedStore,
  options: FetchOptions = {},
  now: Date = new Date(),
): Promise<CachedFeed[]> {
  const wanted = feedUrls(urls)
  if (wanted.length === 0) return []
  const cached = new Map((await store.load(wanted)).map((row) => [row.url, row]))
  const stale = wanted.filter((url) => isStale(cached.get(url), now))
  const fresh = await pool(stale, CONCURRENCY, async (url): Promise<CachedFeed> => {
    const old = cached.get(url)
    try {
      const feed = await readFeed(url, options)
      return { url, ...feed, fetched_at: now.toISOString(), error: null }
    } catch (error) {
      const message = error instanceof FeedError ? error.message : "The feed couldn't be read."
      return {
        url,
        title: old?.title ?? null,
        site: old?.site ?? null,
        items: old?.items ?? [],
        fetched_at: now.toISOString(),
        error: message,
      }
    }
  })
  if (fresh.length) {
    for (const row of fresh) cached.set(row.url, row)
    try {
      await store.save(fresh)
    } catch (error) {
      // The headlines still go back to the user; the next open tries the save again.
      console.error(JSON.stringify({ fn: 'news', error: `save failed: ${String(error)}` }))
    }
  }
  return wanted.map((url) => cached.get(url)!).filter(Boolean)
}

/** Runs `task` on every value, at most `limit` at a time, keeping the order. */
async function pool<T, R>(values: T[], limit: number, task: (value: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(values.length)
  let next = 0
  const worker = async () => {
    while (next < values.length) {
      const i = next++
      out[i] = await task(values[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker))
  return out
}
