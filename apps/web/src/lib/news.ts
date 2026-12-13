// News: headlines from the feeds chosen in Settings. Pure helpers; the fetching lives in
// components/News.tsx and the reading of feeds in the `news` Edge Function.
// Everything from a feed is shown as text, and only http and https links are ever linked.
import type { ItemRow } from '@kuteos/core'

export interface Headline {
  title: string
  url: string
  published: string | null
  summary: string | null
  image: string | null
}

export interface NewsFeed {
  url: string
  title: string | null
  site: string | null
  items: Headline[]
  fetched_at: string
  error: string | null
}

/** A headline with the feed it came from, as listed on Today and the News page. */
export interface ShownHeadline extends Headline {
  feed: string
  source: string
}

/** A few well-known publishers with RSS feeds, offered in Settings and on an empty News page. */
export const SUGGESTED_FEEDS: readonly { name: string; url: string }[] = [
  { name: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml' },
  { name: 'The Guardian', url: 'https://www.theguardian.com/world/rss' },
  { name: 'NOS Nieuws', url: 'https://feeds.nos.nl/nosnieuwsalgemeen' },
  { name: 'NPR News', url: 'https://feeds.npr.org/1001/rss.xml' },
  { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
  { name: 'Nature', url: 'https://www.nature.com/nature.rss' },
]

/** How often the app asks again; the server reads each feed at most every few hours. */
export const NEWS_REFRESH_MS = 30 * 60_000
export const NEWS_KEY = 'kuteos.news.v2'
export const TODAY_HEADLINES = 5

/** An http(s) address, or null for anything else (javascript:, data:, broken). */
export function webLink(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null

function readHeadline(value: unknown): Headline | null {
  const v = value as Partial<Headline> | null
  if (!v || typeof v !== 'object') return null
  const title = text(v.title, 300)
  const url = webLink(v.url)
  if (!title || !url) return null
  const published = typeof v.published === 'string' && Number.isFinite(Date.parse(v.published)) ? v.published : null
  return { title, url, published, summary: text(v.summary, 300), image: webLink(v.image) }
}

/** Feed rows as sent by the function or read from news_feed_cache; anything malformed is dropped. */
export function readFeeds(value: unknown): NewsFeed[] {
  if (!Array.isArray(value)) return []
  const out: NewsFeed[] = []
  for (const raw of value as Partial<NewsFeed>[]) {
    const url = webLink(raw?.url)
    if (!url) continue
    out.push({
      url: raw.url as string,
      title: text(raw.title, 300),
      site: webLink(raw.site),
      items: Array.isArray(raw.items) ? raw.items.map(readHeadline).filter((h): h is Headline => h !== null) : [],
      fetched_at: typeof raw.fetched_at === 'string' ? raw.fetched_at : '',
      error: text(raw.error, 300),
    })
  }
  return out
}

/** The function's answer, `{ feeds }`, or null when it isn't one. */
export function readNews(value: unknown): NewsFeed[] | null {
  const feeds = (value as { feeds?: unknown } | null)?.feeds
  return Array.isArray(feeds) ? readFeeds(feeds) : null
}

/** "bbc.co.uk" from an address. */
export function hostName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** What to call a feed: its own title, else its site's name. */
export function sourceName(feed: Pick<NewsFeed, 'title' | 'site' | 'url'>): string {
  return feed.title ?? hostName(feed.site ?? feed.url)
}

/** The publisher for a feed address, if it is one of the suggestions. */
export function suggestionName(url: string): string | null {
  return SUGGESTED_FEEDS.find((s) => s.url === url)?.name ?? null
}

/**
 * Headlines from the feeds still followed, newest first (undated ones after, in feed order),
 * without repeats across feeds. `limit` keeps the first few.
 */
export function headlines(feeds: readonly NewsFeed[], followed: readonly string[], limit = Infinity): ShownHeadline[] {
  const wanted = new Set(followed)
  const seen = new Set<string>()
  const all: (ShownHeadline & { order: number })[] = []
  for (const feed of feeds) {
    if (!wanted.has(feed.url)) continue
    const source = sourceName(feed)
    feed.items.forEach((item, i) => {
      if (seen.has(item.url)) return
      seen.add(item.url)
      all.push({ ...item, feed: feed.url, source, order: i })
    })
  }
  const time = (h: Headline) => (h.published ? Date.parse(h.published) : -Infinity)
  all.sort((a, b) => time(b) - time(a) || a.order - b.order)
  return all.slice(0, limit).map(({ order: _order, ...h }) => h)
}

/** "Just now", "25 min ago", "3 h ago", "Yesterday", "12 Dec". Null without a date. */
export function ageText(published: string | null, now: Date, zone?: string): string | null {
  if (!published) return null
  const t = Date.parse(published)
  if (!Number.isFinite(t)) return null
  const minutes = Math.floor((now.getTime() - t) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (minutes < 48 * 60) return 'Yesterday'
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: zone }).format(new Date(t))
}

/** The addresses already on the reading list, so a headline shows as saved. */
export function savedLinks(items: readonly ItemRow[]): Set<string> {
  const out = new Set<string>()
  for (const item of items) {
    if (item.kind !== 'article') continue
    const url = (item.data as { url?: unknown } | null)?.url
    if (typeof url === 'string') out.add(url)
  }
  return out
}

const NEWSLETTER_HOST = /(^|\.)(substack\.com|buttondown\.(email|com)|beehiiv\.com|ghost\.io|kit\.com|convertkit\.com)$/i

export const FILTER_NEWS = '__news__'
export const FILTER_NEWSLETTERS = '__newsletters__'

/**
 * True when a followed feed looks like a newsletter (Substack, Buttondown, Beehiiv, Ghost, or a
 * custom-domain Substack whose feed sits at `/feed` with `/p/` post links). Used to keep weekly
 * newsletters one tap apart from fast-moving news headlines.
 */
export function isNewsletterFeed(
  feed: Pick<NewsFeed, 'url' | 'site'> & { items?: readonly Pick<Headline, 'url'>[] },
): boolean {
  for (const raw of [feed.url, feed.site]) {
    if (!raw) continue
    try {
      if (NEWSLETTER_HOST.test(new URL(raw).hostname)) return true
    } catch {
      // ignore malformed URL
    }
  }
  const items = feed.items ?? []
  if (items.some((i) => /\/\/([^/]+\.)?substack\.com\//i.test(i.url))) return true
  if (
    /\/feed\/?$/i.test(feed.url) &&
    items.length > 0 &&
    items.filter((i) => /\/p\/[^/?#]+/.test(i.url)).length >= Math.ceil(items.length / 2)
  ) {
    return true
  }
  return false
}

/**
 * Resolves the active publisher/kind filter on Read → News so removing a feed or losing one of the
 * two kinds (News vs Newsletters) falls back to All instead of showing an empty list.
 */
export function activeNewsFilter(
  selected: string | null,
  sources: readonly { url: string; newsletter: boolean }[],
): string | null {
  if (!selected) return null
  const newsletters = sources.filter((s) => s.newsletter).length
  const hasBothKinds = newsletters > 0 && newsletters < sources.length
  if (selected === FILTER_NEWS || selected === FILTER_NEWSLETTERS) {
    return hasBothKinds ? selected : null
  }
  return sources.some((s) => s.url === selected) ? selected : null
}

/** Filters headlines by All (`null`), `FILTER_NEWS`, `FILTER_NEWSLETTERS`, or one feed URL. */
export function filterHeadlines(
  all: readonly ShownHeadline[],
  filter: string | null,
  newsletterUrls: ReadonlySet<string>,
): ShownHeadline[] {
  if (filter === FILTER_NEWSLETTERS) return all.filter((h) => newsletterUrls.has(h.feed))
  if (filter === FILTER_NEWS) return all.filter((h) => !newsletterUrls.has(h.feed))
  if (filter) return all.filter((h) => h.feed === filter)
  return [...all]
}

/** Feeds that couldn't be read last time, for one quiet line each. */
export function failingFeeds(feeds: readonly NewsFeed[], followed: readonly string[]): { name: string; error: string }[] {
  return feeds
    .filter((f) => f.error && followed.includes(f.url))
    .map((f) => ({ name: f.title ?? suggestionName(f.url) ?? hostName(f.url), error: f.error as string }))
}
