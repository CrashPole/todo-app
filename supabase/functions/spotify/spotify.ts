// Spotify for the Shelf: sign-in (Authorization Code with PKCE, so no client secret) and the
// searches behind the suggestions. Pure helpers, kept apart from index.ts so they can be tested.

/**
 * The Spotify app's Client ID, from the owner's Spotify developer dashboard. It is a public
 * identifier (it shows in every sign-in link), not a secret. Empty: Spotify isn't set up.
 */
export const SPOTIFY_CLIENT_ID = '34d07cbd95174788844128a0a7da8bdf'

export const SCOPES = 'user-library-read'
export const STATE_TTL_MS = 15 * 60_000
export const MAX_BOOKS = 6
export const MAX_TOPICS = 4

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** A random string for the state and the PKCE verifier (43–128 characters of base64url). */
export function randomToken(bytes = 48): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

/** The PKCE challenge for a verifier: base64url(SHA-256(verifier)). */
export async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  return b64url(new Uint8Array(digest))
}

export function authorizeUrl(clientId: string, redirectUri: string, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    scope: SCOPES,
  })
  return `https://accounts.spotify.com/authorize?${params}`
}

export interface BookIn {
  id: string
  title: string
  author: string | null
}

/** The books the app sends, checked: at most MAX_BOOKS, each with an id and a title. */
export function readBooks(body: unknown): BookIn[] {
  const list = (body as { books?: unknown } | null)?.books
  if (!Array.isArray(list)) return []
  const out: BookIn[] = []
  for (const b of list) {
    if (!b || typeof b !== 'object') continue
    const { id, title, author } = b as Record<string, unknown>
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) continue
    if (typeof title !== 'string' || !title.trim()) continue
    out.push({
      id,
      title: title.trim().slice(0, 200),
      author: typeof author === 'string' && author.trim() ? author.trim().slice(0, 120) : null,
    })
    if (out.length === MAX_BOOKS) break
  }
  return out
}

/** Up to MAX_TOPICS short topics from the free-text interests in Settings. */
export function topicsFrom(interests: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of interests.split(/[\n,;•·]+/)) {
    const t = raw.replace(/^[-*\s]+/, '').replace(/\s+/g, ' ').trim()
    if (t.length < 3 || t.length > 60) continue
    const key = t.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(t)
    if (out.length === MAX_TOPICS) break
  }
  return out
}

const STOP_WORDS = new Set(
  'a an and or of the in on for to with about from at by into under how what why when between its their my our your vs via using based'.split(' '),
)

/** Meaningful words in an interest, in order, with punctuation and stop words stripped. */
export function keyWords(topic: string): string[] {
  return topic
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w && !STOP_WORDS.has(w.toLowerCase()))
}

/**
 * Searches to try for one interest, most exact first. Spotify matches every word, so a research
 * phrase ("behavioural economics of household energy use") finds nothing as it is; its first
 * three key words, then two ("behavioural economics"), usually find shows.
 */
export function topicQueries(topic: string): string[] {
  const words = keyWords(topic)
  const out = [topic.trim()]
  for (const n of [3, 2]) if (words.length > n) out.push(words.slice(0, n).join(' '))
  return [...new Set(out.filter(Boolean))]
}

/** Lowercase words without accents or punctuation. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

/** A title to compare: folded, the subtitle after a colon or bracket and a leading article dropped. */
export function plainTitle(s: string): string {
  return fold(s.split(/[:(\[]/)[0]).replace(/^(the|a|an) /, '')
}

const lastName = (name: string) => plainTitle(name).split(' ').pop() ?? ''

/** Whether a Spotify audiobook is this book: same title, and the author too when known. */
export function sameBook(book: BookIn, name: string, authors: readonly string[]): boolean {
  const want = plainTitle(book.title)
  const got = plainTitle(name)
  // The same title once subtitles and editions are dropped: "Dune (Unabridged)" yes, "Dune Messiah" no.
  if (!want || got !== want) return false
  if (!book.author) return true
  const last = lastName(book.author)
  return authors.some((a) => lastName(a) === last)
}

/** Whether an episode is about the book: its title (or title words) in the name or notes. */
export function aboutBook(book: BookIn, name: string, description: string): boolean {
  const want = plainTitle(book.title)
  if (!want) return false
  const text = ` ${fold(name)} ${fold(description.slice(0, 2000))} `
  if (text.includes(` ${want} `)) return true
  const words = want.split(' ').filter((w) => w.length >= 4)
  return words.length >= 2 && words.every((w) => text.includes(` ${w} `))
}

export interface Audiobook {
  name: string
  by: string | null
  url: string
  image: string | null
}

export interface Episode {
  name: string
  url: string
  image: string | null
  date: string | null
  minutes: number | null
}

export interface Show {
  id: string
  name: string
  about: string | null
  url: string
  image: string | null
  topic: string
}

type Raw = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const spotifyUrl = (o: Raw) => {
  const u = str((o.external_urls as Raw | undefined)?.spotify)
  return u && /^https:\/\/open\.spotify\.com\//.test(u) ? u : null
}
const imageOf = (o: Raw) => {
  const images = Array.isArray(o.images) ? (o.images as Raw[]) : []
  // The smallest one at least 64 px wide: enough for a thumbnail.
  const fit = [...images].filter((i) => typeof i.url === 'string').sort((a, b) => Number(a.width ?? 0) - Number(b.width ?? 0))
  const pick = fit.find((i) => Number(i.width ?? 0) >= 64) ?? fit[fit.length - 1]
  const u = str(pick?.url)
  return u && /^https:\/\//.test(u) ? u : null
}
const itemsOf = (answer: unknown, key: string): Raw[] => {
  const items = ((answer as Raw | null)?.[key] as Raw | undefined)?.items
  return Array.isArray(items) ? (items.filter((i) => i && typeof i === 'object') as Raw[]) : []
}

/** The audiobook of a book from a search answer, if one matches. */
export function pickAudiobook(book: BookIn, answer: unknown): Audiobook | null {
  for (const a of itemsOf(answer, 'audiobooks')) {
    const name = str(a.name)
    const authors = Array.isArray(a.authors) ? (a.authors as Raw[]).map((x) => str(x.name)).filter((x): x is string => !!x) : []
    const url = spotifyUrl(a)
    if (name && url && sameBook(book, name, authors)) {
      return { name, by: authors.join(', ') || null, url, image: imageOf(a) }
    }
  }
  return null
}

/** Up to two episodes about a book from a search answer. */
export function pickEpisodes(book: BookIn, answer: unknown): Episode[] {
  const out: Episode[] = []
  for (const e of itemsOf(answer, 'episodes')) {
    const name = str(e.name)
    const url = spotifyUrl(e)
    if (!name || !url || !aboutBook(book, name, str(e.description) ?? '')) continue
    const ms = Number(e.duration_ms)
    out.push({
      name,
      url,
      image: imageOf(e),
      date: str(e.release_date),
      minutes: Number.isFinite(ms) && ms > 0 ? Math.round(ms / 60_000) : null,
    })
    if (out.length === 2) break
  }
  return out
}

/**
 * Whether a podcast matches an interest: its name or description mentions the interest's first
 * key word and at least one other (just the one for a single-word interest), folded, as whole
 * words or with a trailing "s".
 */
export function matchesTopic(topic: string, name: string, description: string): boolean {
  const wants = [...new Set(keyWords(topic).map(fold).filter(Boolean))]
  if (!wants.length) return false
  const text = ` ${fold(name)} ${fold(description.slice(0, 2000))} `
  const has = (w: string) => text.includes(` ${w} `) || text.includes(` ${w}s `)
  // The first key word names the field ("military" in "Military psychology and decision-making
  // under stress"); without it, two everyday words such as "decision making" and "stress" let a
  // productivity podcast through (seen live on 13 Dec).
  if (!has(wants[0])) return false
  return wants.length === 1 || wants.slice(1).some(has)
}

/** Shows for a topic from a search answer, keeping only matching ones not already followed or picked. */
export function pickShows(topic: string, answer: unknown, skip: ReadonlySet<string>, take = 2): Show[] {
  const out: Show[] = []
  for (const s of itemsOf(answer, 'shows')) {
    const id = str(s.id)
    const name = str(s.name)
    const url = spotifyUrl(s)
    if (!id || !name || !url || skip.has(id)) continue
    const about = str(s.description)
    if (!matchesTopic(topic, name, about ?? '')) continue
    out.push({ id, name, about: about ? about.slice(0, 240) : null, url, image: imageOf(s), topic })
    if (out.length === take) break
  }
  return out
}

/**
 * Where the sign-in tab lands afterwards: a small page on kuteos.com saying what happened. The
 * answer rides in the hash, so the service worker serves the page from its cache as it is.
 */
export function donePage(ok: boolean, reason = ''): string {
  const why = reason.replace(/[^\w-]/g, '').slice(0, 40) || 'failed'
  return `https://kuteos.com/spotify-done.html#${ok ? 'ok' : `error=${why}`}`
}

/**
 * Spotify's own words for a refused call, kept short and plain for the Shelf card, e.g.
 * "Check settings on developer.spotify.com/dashboard, the user may not be registered."
 */
export function spotifyReason(body: unknown, status: number): string {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message
  const text = typeof message === 'string' ? message.replace(/\s+/g, ' ').trim().slice(0, 160) : ''
  return text ? `${status}: ${text}` : String(status)
}

/** A small time-limited cache. */
export class TtlCache<T> {
  private map = new Map<string, { at: number; value: T }>()
  constructor(private ttl: number, private max = 200) {}
  get(key: string): T | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (Date.now() - hit.at > this.ttl) {
      this.map.delete(key)
      return undefined
    }
    return hit.value
  }
  set(key: string, value: T) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value as string)
    this.map.set(key, { at: Date.now(), value })
  }
  drop(prefix: string) {
    for (const k of [...this.map.keys()]) if (k.startsWith(prefix)) this.map.delete(k)
  }
}
