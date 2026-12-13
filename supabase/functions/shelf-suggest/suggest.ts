// The Shelf's suggestion of the week: a book, podcast or audiobook with the reason it was picked.
//
// Ideas come from Gemini (when there is a key and a sorting slot left today) or, failing that, from
// plain templates over the owner's own shelf, quotes and interests. Either way every idea is looked
// up in a free directory before it is shown: Open Library for books and audiobooks, the Apple
// Podcasts directory for podcasts. Only a title found there is returned, with the directory's link,
// so a suggestion is never invented. Journal and gratitude entries are never read.

import { parseInterests } from '../_shared/interests.ts'

export type Format = 'book' | 'podcast' | 'audiobook'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

/** What the owner has on their shelf, as the suggestion sees it. */
export interface ShelfEntry {
  title: string
  author: string | null
  format: Format
  status: 'want' | 'reading' | 'done'
}

export interface QuoteEntry {
  text: string
  author: string | null
  source: string | null
}

export interface SuggestContext {
  shelf: ShelfEntry[]
  quotes: QuoteEntry[]
  /** The research interests from Settings, as typed. */
  interests: string
  /** Titles suggested before, so the same one doesn't come back. */
  suggested: string[]
}

/** An idea for a suggestion, not yet checked. A null title asks for any well-known work by the creator. */
export interface Candidate {
  format: Format
  title: string | null
  creator: string | null
  /** Search words for a subject, when there is no title or creator (an interest). */
  topic?: string
  reason: string
}

/** A suggestion found in a directory. */
export interface Pick {
  format: Format
  title: string
  creator: string | null
  reason: string
  source: 'openlibrary' | 'itunes'
  url: string
  cover_url: string | null
}

export const LOOKUP_TIMEOUT_MS = 6_000
export const GEMINI_TIMEOUT_MS = 25_000
/** How many ideas are looked up before giving up, so a run stays well inside the function's time. */
export const MAX_LOOKUPS = 8
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
// Open Library asks automated clients to say who they are.
const USER_AGENT = 'Kuteos/2 (shelf suggestions)'

// ---------------------------------------------------------------------------
// Weeks and titles
// ---------------------------------------------------------------------------

/** True when `week` is a real date (YYYY-MM-DD) on a Monday, within eight days of `now`. */
export function validWeek(week: unknown, now: Date): week is string {
  if (typeof week !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(week)) return false
  const t = Date.parse(`${week}T00:00:00Z`)
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== week) return false
  if (new Date(t).getUTCDay() !== 1) return false
  return Math.abs(t - now.getTime()) <= 8 * 86_400_000
}

const foldText = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const TOPIC_STOP_WORDS = new Set(
  'a an and or of the in on for to with about from at by into under over through during without within as is are be that this its their my our your vs via using based'.split(' '),
)

/** Main words of an interest topic, folded and deduplicated, without stop words. */
export function topicWords(topic: string): string[] {
  return [...new Set(foldText(topic).split(' ').filter((w) => w.length >= 2 && !TOPIC_STOP_WORDS.has(w)))]
}

/** A title for comparing: lower case, no accents, no subtitle, no leading article, no punctuation. */
export function normalTitle(title: string): string {
  return foldText(title.split(/[:(]|\s[-–—]\s/)[0]).replace(/^(the|a|an)\s+/, '')
}

const words = (s: string) => normalTitle(s).split(' ').filter(Boolean)

/** Does a directory's creator list include the one asked for? Compares surnames, loosely. */
export function sameCreator(wanted: string | null, found: readonly string[]): boolean {
  if (!wanted?.trim()) return true
  const surname = words(wanted).at(-1)
  if (!surname) return true
  return found.some((name) => words(name).includes(surname))
}

/** A small stable number from a string, to vary the template picks from week to week. */
export function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

// ---------------------------------------------------------------------------
// Ideas from templates
// ---------------------------------------------------------------------------

function countBy<T>(list: T[], key: (t: T) => string | null): Map<string, { label: string; n: number }> {
  const out = new Map<string, { label: string; n: number }>()
  for (const t of list) {
    const label = key(t)?.trim()
    if (!label) continue
    const k = normalTitle(label)
    if (!k) continue
    const seen = out.get(k)
    if (seen) seen.n++
    else out.set(k, { label, n: 1 })
  }
  return out
}

/** Interests as single phrases: "machine learning, sleep; stoicism" gives three (ORCIDs stripped). */
export function interestTopics(interests: string): string[] {
  return parseInterests(interests, { max: 10, minLen: 3, maxLen: 60, clip: false, splitList: true })
}

/**
 * Ideas without the AI, from the owner's own things, best first: a book they keep quoting but
 * don't have on the shelf, more by an author or host they finished, more by an author they quote,
 * then something on one of their interests. The week rotates within each group.
 */
export function templateCandidates(ctx: SuggestContext, week: string): Candidate[] {
  const rotate = <T>(list: T[], salt: string): T[] => {
    if (list.length < 2) return list
    const start = hash(week + salt) % list.length
    return [...list.slice(start), ...list.slice(0, start)]
  }
  const out: Candidate[] = []

  const sources = [...countBy(ctx.quotes, (q) => q.source).values()].sort((a, b) => b.n - a.n)
  for (const { label, n } of sources) {
    const q = ctx.quotes.find((x) => x.source && normalTitle(x.source) === normalTitle(label))
    out.push({
      format: 'book',
      title: label,
      creator: q?.author ?? null,
      reason: n > 1 ? `You've saved ${n} quotes from it.` : 'You saved a quote from it.',
    })
  }

  const finished = ctx.shelf.filter((e) => e.status === 'done' && e.author)
  for (const e of rotate(finished, 'done')) {
    out.push({
      format: e.format,
      title: null,
      creator: e.author,
      reason:
        e.format === 'podcast'
          ? `You listened to ${e.title}; this is another show from ${e.author}.`
          : `You finished ${e.title}; this is another by ${e.author}.`,
    })
  }

  const quoted = [...countBy(ctx.quotes, (q) => q.author).values()].sort((a, b) => b.n - a.n)
  for (const { label, n } of quoted) {
    out.push({
      format: 'book',
      title: null,
      creator: label,
      reason: n > 1 ? `You've saved ${n} quotes by ${label}.` : `You saved a quote by ${label}.`,
    })
  }

  for (const topic of rotate(interestTopics(ctx.interests), 'topic')) {
    out.push({ format: 'book', title: null, creator: null, topic, reason: `On ${topic}, one of your interests.` })
  }
  return out
}

// ---------------------------------------------------------------------------
// Ideas from Gemini
// ---------------------------------------------------------------------------

const GEMINI_SCHEMA = {
  type: 'object',
  properties: {
    ideas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['book', 'podcast', 'audiobook'] },
          title: { type: 'string', description: 'The exact published title, without the author.' },
          creator: { type: 'string', description: 'Author, or host of the podcast.' },
          reason: {
            type: 'string',
            description: 'One sentence to the owner ("You ...") on why, naming what of theirs it builds on.',
          },
        },
        required: ['format', 'title', 'creator', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['ideas'],
  additionalProperties: false,
}

/** The prompt for Gemini: the owner's shelf, quotes (short) and interests. Nothing private beyond that. */
export function geminiPrompt(ctx: SuggestContext): string {
  const shelf = ctx.shelf
    .slice(0, 60)
    .map((e) => `- [${e.status}] ${e.format}: ${clip(e.title, 120)}${e.author ? ` by ${clip(e.author, 80)}` : ''}`)
  const quotes = ctx.quotes
    .slice(0, 25)
    .map((q) => `- "${clip(q.text, 160)}"${q.author ? ` (${clip(q.author, 60)}${q.source ? `, ${clip(q.source, 80)}` : ''})` : ''}`)
  const cleanInterests = parseInterests(ctx.interests, { max: 12, minLen: 2, maxLen: 200, clip: true, splitList: false }).join('; ')
  return [
    'Suggest one book, podcast or audiobook for this week to someone, from what they read, listen to, quote, and their interests.',
    'Give 5 ideas, best first. Each must be a real, published title that can be found in Open Library (books,',
    'audiobooks) or Apple Podcasts (podcasts); give its exact title and author or host. Never invent a title.',
    'Nothing already on their shelf or suggested before. Mix formats when it fits. Each reason is one plain',
    'sentence to them ("You ..."), naming the book, author, quote or interest it builds on.',
    '',
    `Shelf:\n${shelf.length ? shelf.join('\n') : '- (empty)'}`,
    `Quotes they saved:\n${quotes.length ? quotes.join('\n') : '- (none)'}`,
    `Interests: ${clip(cleanInterests, 600) || '(none given)'}`,
    `Suggested before: ${ctx.suggested.slice(0, 20).map((t) => clip(t, 100)).join('; ') || '(nothing)'}`,
  ].join('\n')
}

/** Asks Gemini for ideas. Any trouble (network, time, a bad answer) gives an empty list. */
export async function geminiCandidates(
  ctx: SuggestContext,
  options: { apiKey: string; model?: string; fetch: Fetch; timeoutMs?: number },
): Promise<Candidate[]> {
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL
  try {
    const res = await options.fetch(`${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: geminiPrompt(ctx) }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseJsonSchema: GEMINI_SCHEMA,
          maxOutputTokens: 4_000,
          thinkingConfig: { thinkingLevel: 'LOW' },
        },
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? GEMINI_TIMEOUT_MS),
    })
    if (!res.ok) {
      await res.body?.cancel()
      return []
    }
    const payload = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] }
    const text = (payload.candidates?.[0]?.content?.parts ?? [])
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('')
    return readIdeas(JSON.parse(text))
  } catch {
    return []
  }
}

/** Gemini's ideas, keeping only well-formed ones. */
export function readIdeas(value: unknown): Candidate[] {
  const ideas = (value as { ideas?: unknown } | null)?.ideas
  if (!Array.isArray(ideas)) return []
  const out: Candidate[] = []
  for (const idea of ideas.slice(0, 10)) {
    const i = idea as Record<string, unknown>
    const format = i?.format
    if (format !== 'book' && format !== 'podcast' && format !== 'audiobook') continue
    const title = typeof i.title === 'string' ? i.title.trim() : ''
    const reason = typeof i.reason === 'string' ? i.reason.trim() : ''
    if (!title || !reason) continue
    const creator = typeof i.creator === 'string' && i.creator.trim() ? i.creator.trim() : null
    out.push({ format, title: clip(title, 300), creator: creator && clip(creator, 300), reason: clip(reason, 500) })
  }
  // Prefer ideas that name both a title and an author/host, preserving Gemini's ranking within each group.
  out.sort((a, b) => Number(Boolean(b.creator)) - Number(Boolean(a.creator)))
  return out
}

// ---------------------------------------------------------------------------
// Looking ideas up
// ---------------------------------------------------------------------------

async function getJson(url: string, fetcher: Fetch, timeoutMs: number): Promise<unknown> {
  const res = await fetcher(url, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw new Error(`HTTP ${res.status}`)
  }
  return await res.json()
}

export interface OpenLibraryDoc {
  key?: unknown
  title?: unknown
  author_name?: unknown
  cover_i?: unknown
  subject?: unknown
  language?: unknown
  edition_count?: unknown
  ratings_count?: unknown
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/**
 * Whether an Open Library work found by a subject search is worth suggesting:
 * - in English (`language` includes `eng`),
 * - established (more than one edition, or at least one rating),
 * - shares at least two of the interest's main words (one for a single-word interest) with its
 *   title or subjects, compared folded as whole words or with a trailing "s".
 */
export function matchesSubjectBook(topic: string, doc: OpenLibraryDoc): boolean {
  const langs = strings(doc.language).map((l) => l.toLowerCase())
  if (!langs.includes('eng') && !langs.includes('en')) return false
  const editions = typeof doc.edition_count === 'number' && Number.isFinite(doc.edition_count) ? doc.edition_count : 0
  const ratings = typeof doc.ratings_count === 'number' && Number.isFinite(doc.ratings_count) ? doc.ratings_count : 0
  if (editions <= 1 && ratings <= 0) return false
  const wants = topicWords(topic)
  if (!wants.length) return false
  const need = wants.length === 1 ? 1 : 2
  const title = typeof doc.title === 'string' ? doc.title : ''
  const subjects = strings(doc.subject).slice(0, 60).join(' ')
  const haystack = ` ${foldText(title)} ${foldText(subjects)} `
  let hits = 0
  for (const w of wants) {
    if (haystack.includes(` ${w} `) || haystack.includes(` ${w}s `)) {
      hits++
      if (hits >= need) return true
    }
  }
  return false
}

export function openLibraryUrl(c: Candidate): string {
  const params = new URLSearchParams()
  if (c.title) params.set('title', c.title)
  if (c.creator) params.set('author', c.creator)
  if (!c.title && !c.creator && c.topic) {
    params.set('q', c.topic)
    params.set('language', 'eng')
  }
  if (!c.title) params.set('sort', 'editions')
  params.set('fields', 'key,title,author_name,cover_i,subject,language,edition_count,ratings_count')
  params.set('limit', c.title ? '5' : '20')
  return `https://openlibrary.org/search.json?${params}`
}

export function itunesUrl(c: Candidate): string {
  const params = new URLSearchParams({
    media: 'podcast',
    entity: 'podcast',
    term: c.title ?? c.creator ?? c.topic ?? '',
    limit: c.title ? '5' : '20',
  })
  // Without a title, look the host up by name.
  if (!c.title && c.creator) params.set('attribute', 'artistTerm')
  return `https://itunes.apple.com/search?${params}`
}

/** Finds an idea in Open Library; null when there is no match or it is already known. */
export async function lookUpBook(
  c: Candidate,
  known: Set<string>,
  fetcher: Fetch,
  timeoutMs = LOOKUP_TIMEOUT_MS,
): Promise<Pick | null> {
  const body = (await getJson(openLibraryUrl(c), fetcher, timeoutMs)) as { docs?: OpenLibraryDoc[] }
  const subjectSearch = !c.title && !c.creator && Boolean(c.topic)
  for (const doc of Array.isArray(body?.docs) ? body.docs : []) {
    const title = typeof doc.title === 'string' ? doc.title.trim() : ''
    const key = typeof doc.key === 'string' ? doc.key : ''
    if (!title || !/^\/works\/OL\d+W$/.test(key)) continue
    const authors = strings(doc.author_name)
    if (c.title && normalTitle(title) !== normalTitle(c.title)) continue
    if (!sameCreator(c.creator, authors)) continue
    if (subjectSearch && !matchesSubjectBook(c.topic!, doc)) continue
    if (known.has(normalTitle(title))) continue
    const cover = typeof doc.cover_i === 'number' && doc.cover_i > 0 ? doc.cover_i : null
    return {
      format: c.format,
      title: clip(title, 300),
      creator: authors[0] ? clip(authors.slice(0, 2).join(', '), 300) : null,
      reason: c.reason,
      source: 'openlibrary',
      url: `https://openlibrary.org${key}`,
      cover_url: cover ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
    }
  }
  return null
}

interface ItunesResult {
  collectionName?: unknown
  artistName?: unknown
  collectionViewUrl?: unknown
  artworkUrl600?: unknown
  artworkUrl100?: unknown
}

const httpsUrl = (v: unknown): string | null =>
  typeof v === 'string' && /^https:\/\/[^\s]+$/.test(v) && v.length <= 1000 ? v : null

/** Finds an idea in the Apple Podcasts directory; null when there is no match or it is already known. */
export async function lookUpPodcast(
  c: Candidate,
  known: Set<string>,
  fetcher: Fetch,
  timeoutMs = LOOKUP_TIMEOUT_MS,
): Promise<Pick | null> {
  const body = (await getJson(itunesUrl(c), fetcher, timeoutMs)) as { results?: ItunesResult[] }
  for (const r of Array.isArray(body?.results) ? body.results : []) {
    const title = typeof r.collectionName === 'string' ? r.collectionName.trim() : ''
    const artist = typeof r.artistName === 'string' ? r.artistName.trim() : ''
    const url = httpsUrl(r.collectionViewUrl)
    if (!title || !url) continue
    if (c.title && normalTitle(title) !== normalTitle(c.title)) continue
    if (!sameCreator(c.creator, [artist])) continue
    if (known.has(normalTitle(title))) continue
    return {
      format: 'podcast',
      title: clip(title, 300),
      creator: artist ? clip(artist, 300) : null,
      reason: c.reason,
      source: 'itunes',
      url,
      cover_url: httpsUrl(r.artworkUrl600) ?? httpsUrl(r.artworkUrl100),
    }
  }
  return null
}

/**
 * Looks ideas up in order and returns the first one found that isn't on the shelf or suggested
 * before. A directory that fails or times out only skips that idea.
 */
export async function firstReal(
  candidates: Candidate[],
  ctx: SuggestContext,
  fetcher: Fetch,
  options: { maxLookups?: number; timeoutMs?: number } = {},
): Promise<Pick | null> {
  const known = new Set([...ctx.shelf.map((e) => e.title), ...ctx.suggested].map(normalTitle))
  const tried = new Set<string>()
  let lookups = 0
  for (const c of candidates) {
    if (c.title && known.has(normalTitle(c.title))) continue
    const key = `${c.format === 'podcast' ? 'p' : 'b'}|${normalTitle(c.title ?? '')}|${normalTitle(c.creator ?? '')}|${c.topic ?? ''}`
    if (tried.has(key)) continue
    tried.add(key)
    if (lookups++ >= (options.maxLookups ?? MAX_LOOKUPS)) break
    try {
      const found =
        c.format === 'podcast'
          ? await lookUpPodcast(c, known, fetcher, options.timeoutMs)
          : await lookUpBook(c, known, fetcher, options.timeoutMs)
      if (found) return found
    } catch {
      // Unreachable or slow: try the next idea.
    }
  }
  return null
}

/**
 * The week's suggestion: Gemini's ideas first when `ask` is given, then the templates, each
 * checked in a directory. Null when nothing real was found.
 */
export async function suggest(
  ctx: SuggestContext,
  week: string,
  fetcher: Fetch,
  ask?: () => Promise<Candidate[]>,
): Promise<{ pick: Pick | null; by: 'ai' | 'template' | null }> {
  const ideas = ask ? await ask() : []
  if (ideas.length) {
    const pick = await firstReal(ideas, ctx, fetcher, { maxLookups: MAX_LOOKUPS })
    if (pick) return { pick, by: 'ai' }
  }
  const pick = await firstReal(templateCandidates(ctx, week), ctx, fetcher)
  return { pick, by: pick ? 'template' : null }
}
