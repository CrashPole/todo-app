// Checks the links Gemini gives for weekend events, and repairs broken ones.
//
// With Search grounding Gemini only sees Google's redirect links, so it often names the right site
// with a made-up path, which leads to "page not found", or a made-up id that opens another event
// (a deep link whose page title shares no word with the event's name counts as broken too). Each link is fetched (plain GETs, no paid
// API). A broken one is replaced, in this order, by: a real page Google found for the event, a
// matching link on the site's home page, or the home page itself. Failing all of these, the event
// is dropped. Bot walls (401, 403, 412, 429…), server errors and timeouts count as "unknown" and keep
// their link, so venues that turn scripts away don't lose real events.

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export const LINK_TIMEOUT_MS = 6_000
const MAX_REDIRECTS = 5
const TITLE_BYTES = 64_000
const PAGE_BYTES = 512_000
const EVENT_BUDGET_MS = 20_000
const CONCURRENCY = 8
const MAX_GROUNDING = 24
const GROUNDING_HOST = 'vertexaisearch.cloud.google.com'

const HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en,nl;q=0.8,fr;q=0.7',
}

export const fold = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export const cleanHost = (host: string) => host.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')

/** The host of a public https link, without "www."; null for anything else. */
export function parseHttpsHost(link: string): string | null {
  if (!link || link.length > 1000 || !/^https:\/\//i.test(link)) return null
  try {
    const u = new URL(link)
    if (u.protocol !== 'https:') return null
    const host = cleanHost(u.hostname)
    if (!host.includes('.')) return null
    if (/\.(localhost|local|internal)$/.test(host)) return null
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[')) return null
    return host
  } catch {
    return null
  }
}

/** True when two hosts are the same site, or one is a subdomain of the other. */
export function sameSite(a: string, b: string): boolean {
  const ha = cleanHost(a)
  const hb = cleanHost(b)
  if (!ha || !hb) return false
  if (ha === hb) return true
  return ha.endsWith(`.${hb}`) || hb.endsWith(`.${ha}`)
}

export type LinkState = 'ok' | 'broken' | 'unknown'
export interface Page {
  state: LinkState
  /** Where the link ended up after redirects. */
  url: string
  html: string
}

const NOT_FOUND_TITLE =
  /(\b404\b|not found|niet gevonden|introuvable|nicht gefunden|no encontrad[ao]|non trovat[ao]|bulunamad[ıi])/i

/** The page's <title>, tidied. */
export function titleOf(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  return m ? m[1].replace(/\s+/g, ' ').trim() : ''
}

const segments = (url: string) => new URL(url).pathname.split('/').filter(Boolean)

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;|&#38;/gi, '&')
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&nbsp;|&#160;/gi, ' ')

const wordsOf = (s: string) => new Set(fold(decodeEntities(s)).split(' ').filter((w) => w.length >= 3 || /^\d{2,}$/.test(w)))

/** What a page says it is about: its title, og:title and first heading. */
export function pageHeadline(html: string): string {
  const og =
    /<meta[^>]+property\s*=\s*["']og:title["'][^>]*content\s*=\s*["']([^"']*)/i.exec(html)?.[1] ??
    /<meta[^>]+content\s*=\s*["']([^"']*)["'][^>]*property\s*=\s*["']og:title["']/i.exec(html)?.[1] ??
    ''
  const h1 = (/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '').replace(/<[^>]+>/g, ' ')
  return [titleOf(html), og, h1].join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * True when a deep link opens a page about something else: what the page says it is about shares
 * no word with the event's name, yet names at least three other things (so a page titled only with
 * the site's name, as some apps have, is given the benefit of the doubt).
 */
export function aboutSomethingElse(name: string, link: string, html: string): boolean {
  let deep: boolean
  try {
    deep = segments(link).length >= 2
  } catch {
    return false
  }
  const wanted = nameWords(name)
  if (!deep || wanted.length === 0) return false
  const said = wordsOf(pageHeadline(html))
  if (wanted.some((w) => said.has(w))) return false
  const host = fold(parseHttpsHost(link) ?? '').split(' ')
  const other = [...said].filter((w) => !host.some((h) => h.includes(w) || w.includes(h)))
  return other.length >= 3
}

/** A deep link that lands on the front page (or a language root like /en/) was not found. */
function landedOnFront(from: string, to: string): boolean {
  const a = segments(from)
  const b = segments(to)
  return a.length >= 2 && (b.length === 0 || (b.length === 1 && /^[a-z]{2}(-[a-z]{2})?$/i.test(b[0])))
}

async function readText(res: Response, max: number): Promise<string> {
  if (!res.body) return ''
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let out = ''
  let size = 0
  try {
    while (size < max) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      out += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  return out
}

const drain = (res: Response) => res.body?.cancel().catch(() => {})

/**
 * Fetches a link the way a browser would, following up to five redirects by hand (each must stay
 * on public https), and says whether the page is there: 404 or 410, a "not found" title, a deep
 * link bounced to the front page, or a site that doesn't resolve is broken; 2xx is ok; anything
 * else is unknown.
 */
export async function fetchPage(
  link: string,
  fetch: Fetch,
  options: { timeoutMs?: number; maxBytes?: number } = {},
): Promise<Page> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? LINK_TIMEOUT_MS)
  let url = link
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(url, { method: 'GET', redirect: 'manual', headers: HEADERS, signal })
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location')
        await drain(res)
        let next: string | null = null
        try {
          next = location ? new URL(location, url).href : null
        } catch {
          next = null
        }
        if (!next || !parseHttpsHost(next)) return { state: 'unknown', url, html: '' }
        url = next
        continue
      }
      if (res.status === 404 || res.status === 410) {
        await drain(res)
        return { state: 'broken', url, html: '' }
      }
      if (res.status >= 200 && res.status < 300) {
        const html = await readText(res, options.maxBytes ?? TITLE_BYTES)
        if (NOT_FOUND_TITLE.test(titleOf(html)) || landedOnFront(link, url)) return { state: 'broken', url, html }
        return { state: 'ok', url, html }
      }
      await drain(res)
      return { state: 'unknown', url, html: '' }
    }
    return { state: 'unknown', url, html: '' }
  } catch (err) {
    // A timeout may just be a slow site; a name that doesn't resolve or a bad certificate is broken.
    const name = (err as { name?: string } | null)?.name
    if (name === 'TimeoutError' || name === 'AbortError') return { state: 'unknown', url, html: '' }
    return { state: 'broken', url, html: '' }
  }
}

/** The real pages behind Google's grounding redirect links (other links are kept as they are). */
export async function resolveGrounding(uris: Iterable<string>, fetch: Fetch, timeoutMs = 5_000): Promise<string[]> {
  const list = [...new Set(uris)].slice(0, MAX_GROUNDING)
  const out = await Promise.all(
    list.map(async (uri) => {
      const host = parseHttpsHost(uri)
      if (!host) return null
      if (!sameSite(host, GROUNDING_HOST)) return uri
      try {
        const res = await fetch(uri, { method: 'GET', redirect: 'manual', headers: HEADERS, signal: AbortSignal.timeout(timeoutMs) })
        const location = res.headers.get('location')
        await drain(res)
        if (!location) return null
        const next = new URL(location, uri).href
        return parseHttpsHost(next) && !sameSite(parseHttpsHost(next)!, GROUNDING_HOST) ? next : null
      } catch {
        return null
      }
    }),
  )
  return [...new Set(out.filter((u): u is string => u !== null))]
}

const STOP_WORDS = new Set(
  'the and for with from van het een des les der die das und with your this that une aux par pour avec dans sur met voor bij'.split(' '),
)

/** The words of an event's name worth matching in a page address. */
export function nameWords(name: string): string[] {
  return [...new Set(fold(name).split(' ').filter((w) => (w.length >= 3 || /^\d{2,}$/.test(w)) && !STOP_WORDS.has(w)))]
}

function pathWords(url: string): Set<string> {
  let path: string
  try {
    path = new URL(url).pathname
    try {
      path = decodeURIComponent(path)
    } catch {
      // keep it encoded
    }
  } catch {
    return new Set()
  }
  return new Set(fold(path).split(' ').filter(Boolean))
}

/**
 * The candidate whose address shares the most words with the event's name, on `host`'s site when
 * given. It must share at least half the name's words (and at least two, or `minShared`).
 */
export function bestMatch(name: string, candidates: readonly string[], host: string | null, minShared = 2): string | null {
  const words = nameWords(name)
  if (words.length === 0) return null
  const need = Math.max(Math.min(minShared, words.length), Math.ceil(words.length / 2))
  let best: string | null = null
  let bestScore = 0
  for (const c of candidates) {
    const h = parseHttpsHost(c)
    if (!h || (host && !sameSite(h, host))) continue
    const path = pathWords(c)
    const score = words.filter((w) => path.has(w)).length
    if (score < need) continue
    if (score > bestScore || (score === bestScore && best !== null && c.length < best.length)) {
      best = c
      bestScore = score
    }
  }
  return best
}

/** The https links on a page, made absolute, without #fragments. */
export function pageLinks(html: string, base: string): string[] {
  const out = new Set<string>()
  const re = /<a\b[^>]*?\bhref\s*=\s*["']([^"'#\s]+)/gi
  let m: RegExpExecArray | null
  let seen = 0
  while ((m = re.exec(html)) && seen < 3000) {
    seen++
    try {
      const u = new URL(m[1].replace(/&amp;/g, '&'), base)
      if (u.protocol !== 'https:') continue
      u.hash = ''
      out.add(u.href)
    } catch {
      // not a link
    }
  }
  return [...out]
}

/** A working link for an event whose own link is broken, or null when none can be found. */
export async function repairLink(
  ev: { name: string; link: string },
  grounded: () => Promise<string[]>,
  fetch: Fetch,
): Promise<string | null> {
  const host = parseHttpsHost(ev.link)
  if (!host) return null
  const tried = new Set([ev.link.toLowerCase()])
  const works = async (url: string | null): Promise<string | null> => {
    if (!url || tried.has(url.toLowerCase())) return null
    tried.add(url.toLowerCase())
    const page = await fetchPage(url, fetch)
    if (page.state === 'broken' || (page.state === 'ok' && aboutSomethingElse(ev.name, url, page.html))) return null
    return url
  }

  // 1. A page Google really found for it: on the same site, or elsewhere if it matches closely.
  const found = await grounded()
  const fromSearch = (await works(bestMatch(ev.name, found, host))) ?? (await works(bestMatch(ev.name, found, null, 3)))
  if (fromSearch) return fromSearch

  // 2. A matching link on the site's home page, or else the home page itself.
  const front = await fetchPage(`https://${new URL(ev.link).hostname}/`, fetch, { maxBytes: PAGE_BYTES })
  if (front.state !== 'ok') return null
  return (await works(bestMatch(ev.name, pageLinks(front.html, front.url), host))) ?? front.url
}

export interface CheckedLink<T> {
  event: T
  /** The link to keep: the event's own, a repaired one, or null to drop the event. */
  link: string | null
  changed: boolean
}

async function pool<T, R>(list: readonly T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(list.length)
  let next = 0
  const worker = async () => {
    while (next < list.length) {
      const i = next++
      out[i] = await fn(list[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, worker))
  return out
}

/**
 * Checks every event's link, repairing broken ones (see repairLink). An event whose check runs
 * past its time budget keeps its link. Google's redirect links are only followed when needed.
 */
export async function verifyEventLinks<T extends { name: string; link: string }>(
  events: readonly T[],
  groundingUris: Iterable<string>,
  fetch: Fetch,
  options: { budgetMs?: number } = {},
): Promise<CheckedLink<T>[]> {
  let resolved: Promise<string[]> | null = null
  const grounded = () => (resolved ??= resolveGrounding(groundingUris, fetch))
  return pool(events, CONCURRENCY, async (ev) => {
    const keep: CheckedLink<T> = { event: ev, link: ev.link, changed: false }
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<CheckedLink<T>>((resolve) => {
      timer = setTimeout(() => resolve(keep), options.budgetMs ?? EVENT_BUDGET_MS)
    })
    const work = (async (): Promise<CheckedLink<T>> => {
      const page = await fetchPage(ev.link, fetch)
      const wrong = page.state === 'ok' && aboutSomethingElse(ev.name, ev.link, page.html)
      if (page.state !== 'broken' && !wrong) return keep
      const fixed = await repairLink(ev, grounded, fetch)
      // Repair can only offer the same address back (a home page): nothing to change then.
      if (fixed && fixed.toLowerCase() === ev.link.toLowerCase()) return keep
      return { event: ev, link: fixed, changed: true }
    })()
    try {
      return await Promise.race([work, timeout])
    } finally {
      clearTimeout(timer)
    }
  })
}
