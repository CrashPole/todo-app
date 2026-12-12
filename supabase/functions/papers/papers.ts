// Today's research paper: search two free sources, rank, keep one a day.
//
// OpenAlex (api.openalex.org/works, one search per interest) and arXiv (export.arxiv.org, one
// query for all interests) are asked for papers from the last WINDOW_DAYS days, and from the last
// WIDE_WINDOW_DAYS when that finds nothing new. OpenAlex needs a free API key (the
// OPENALEX_API_KEY secret, sent as a bearer token): without one it allows a network only a few
// searches a day, and an Edge Function shares its network with every other project. A cheap word
// match narrows the candidates to EMBED_MAX, which are embedded (title and the start of the
// abstract, for as long as EMBED_BUDGET_MS allows) with the built-in gte-small model
// (the same helper as "related items", so nothing leaves Supabase and nothing is paid for) and
// ranked by how close they are to the interests, nudged by the owner's earlier save, skip and
// "more like this", with a small bonus for open access. Interests are sent to the two sources;
// nothing else about the owner is.

import { embedText, type Embedder } from '../_shared/embedding/embed.ts'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>
export type Source = 'openalex' | 'arxiv'
export type Feedback = 'saved' | 'skipped' | 'more'

export interface Paper {
  source: Source
  /** Stable id: "doi:10.x/y", "openalex:W123" or "arxiv:2612.01234". */
  source_id: string
  title: string
  authors: string[]
  venue: string | null
  abstract: string | null
  /** Always http(s). */
  url: string
  /** YYYY-MM-DD, or null when the source didn't say. */
  published_on: string | null
  open_access: boolean
}

/** A stored pick, as the app gets it. */
export interface PaperPick extends Paper {
  id: string
  local_date: string
  feedback: Feedback | null
  item_id: string | null
}

export interface PastFeedback {
  feedback: Feedback
  embedding: number[]
}

export interface PaperStore {
  /** The owner's time zone and interests, or null when there is no profile yet. */
  profile(): Promise<{ time_zone: string; research_interests: string } | null>
  pickFor(date: string): Promise<PaperPick | null>
  /** source_ids of papers already picked, so none comes twice. */
  seenIds(): Promise<Set<string>>
  /** Earlier picks with feedback, newest first. */
  feedback(): Promise<PastFeedback[]>
  /** Stores the pick; null when another call stored one for that day first. */
  insert(date: string, paper: Paper, embedding: number[], score: number): Promise<PaperPick | null>
}

export type PickResult =
  | { status: 'ok'; pick: PaperPick }
  | { status: 'no-interests' }
  | { status: 'none-found' }
  /** Nothing found, and some source didn't answer: the search wasn't complete. */
  | { status: 'unreachable' }

export const TIMEOUT_MS = 12_000
/** Wait before the one retry after a 429 or 5xx, unless the answer says how long (capped). */
export const RETRY_MS = 1_500
export const RETRY_MAX_MS = 5_000
export const USER_AGENT = 'Kuteos/2 (+https://kuteos.com; research paper of the day)'
export const WINDOW_DAYS = 30
export const WIDE_WINDOW_DAYS = 180
/** Key words of one interest that arXiv must all find. */
export const ARXIV_WORDS = 4
export const MAX_TERMS = 4
export const PER_TERM = 8
export const ARXIV_MAX = 20
/**
 * Candidates embedded per pick. The free plan gives an Edge Function about 2 s of CPU, and ten
 * whole abstracts took more than that: the function was stopped with WORKER_RESOURCE_LIMIT.
 */
export const EMBED_MAX = 6
/** Characters of a paper embedded: the title and the start of the abstract are enough to rank. */
export const EMBED_CHARS = 600
/** Embedding stops once this much time has gone (always after at least one paper). */
export const EMBED_BUDGET_MS = 1_000
export const FEEDBACK_MAX = 30
export const WEIGHTS: Record<Feedback, number> = { more: 1, saved: 0.6, skipped: -0.6 }
export const FEEDBACK_SCALE = 0.3
export const OPEN_ACCESS_BONUS = 0.05

const LIMITS = { title: 1000, author: 200, authors: 20, venue: 300, abstract: 5000, url: 2000, id: 300 }

// ---------------------------------------------------------------------------
// Interests
// ---------------------------------------------------------------------------

const ORCID = /^(https?:\/\/orcid\.org\/)?\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i

/**
 * The search terms in the free-text interests: one per line or between semicolons; a line of
 * short comma-separated words ("machine learning, ecology") becomes one term per word group,
 * while a paper title with a comma stays whole. ORCIDs are left out (not searched yet).
 */
export function parseInterests(text: string, max = MAX_TERMS): string[] {
  const terms: string[] = []
  const seen = new Set<string>()
  for (const line of text.split(/[\r\n;]+/)) {
    const clean = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()
    if (!clean) continue
    const parts = clean.split(',').map((p) => p.trim()).filter(Boolean)
    const short = parts.length > 1 && parts.every((p) => p.split(/\s+/).length <= 4)
    for (const part of short ? parts : [clean]) {
      const term = part.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)
      if (term.length < 2 || ORCID.test(term)) continue
      const key = term.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      terms.push(term)
      if (terms.length >= max) return terms
    }
  }
  return terms
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/** The calendar date at `now` in `timeZone` (UTC if the zone is unknown). */
export function localDate(now: Date, timeZone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  try {
    return format(timeZone)
  } catch {
    return format('UTC')
  }
}

/** `date` (YYYY-MM-DD) minus `days`. */
export function daysBefore(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10)
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

// ---------------------------------------------------------------------------
// Cleaning outside text
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
    }
    return ENTITIES[code.toLowerCase()] ?? whole
  })
}

/** Plain text: tags dropped, entities decoded, control characters and extra spaces removed. */
export function plain(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const text = decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]*>/g, ' '))
    .replace(/<[^>]*>/g, ' ')
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** The URL if it is an absolute http(s) link, else null. */
export function webUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > LIMITS.url) return null
  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

function authorList(names: unknown[]): string[] {
  return names
    .map((n) => plain(n, LIMITS.author))
    .filter(Boolean)
    .slice(0, LIMITS.authors)
}

/** "10.1234/abc" from a DOI or a doi.org link, lower case, or null. */
export function doiOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const m = /(10\.\d{4,9}\/\S+)$/i.exec(value.trim())
  return m ? m[1].toLowerCase() : null
}

// ---------------------------------------------------------------------------
// OpenAlex
// ---------------------------------------------------------------------------

export function openAlexUrl(term: string, from: string, to: string): string {
  const q = new URLSearchParams({
    search: term,
    filter: `from_publication_date:${from},to_publication_date:${to},has_abstract:true`,
    sort: 'relevance_score:desc',
    'per-page': String(PER_TERM),
    select: 'id,doi,display_name,publication_date,authorships,primary_location,open_access,abstract_inverted_index',
  })
  return `https://api.openalex.org/works?${q}`
}

/** OpenAlex keeps abstracts as word -> positions; this puts the words back in order. */
export function invertedAbstract(index: unknown): string {
  if (!index || typeof index !== 'object') return ''
  const words: string[] = []
  for (const [word, positions] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue
    for (const p of positions) {
      if (Number.isInteger(p) && p >= 0 && p < 20_000) words[p] = word
    }
  }
  return words.filter((w) => w !== undefined).join(' ')
}

interface OpenAlexWork {
  id?: unknown
  doi?: unknown
  display_name?: unknown
  publication_date?: unknown
  authorships?: { author?: { display_name?: unknown } }[]
  primary_location?: { landing_page_url?: unknown; source?: { display_name?: unknown } | null } | null
  open_access?: { is_oa?: unknown; oa_url?: unknown } | null
  abstract_inverted_index?: unknown
}

export function parseOpenAlex(body: unknown): Paper[] {
  const results = (body as { results?: unknown })?.results
  if (!Array.isArray(results)) return []
  const papers: Paper[] = []
  for (const work of results as OpenAlexWork[]) {
    const title = plain(work?.display_name, LIMITS.title)
    const doi = doiOf(work?.doi)
    const oa = work?.open_access?.is_oa === true
    const url =
      (oa ? webUrl(work?.open_access?.oa_url) : null) ??
      (doi ? webUrl(`https://doi.org/${doi}`) : null) ??
      webUrl(work?.primary_location?.landing_page_url) ??
      webUrl(work?.id)
    const openAlexId = typeof work?.id === 'string' ? /W\d+$/.exec(work.id)?.[0] : undefined
    const sourceId = doi ? `doi:${doi}` : openAlexId ? `openalex:${openAlexId}` : null
    if (!title || !url || !sourceId || sourceId.length > LIMITS.id) continue
    const date = typeof work.publication_date === 'string' && DATE.test(work.publication_date) ? work.publication_date : null
    papers.push({
      source: 'openalex',
      source_id: sourceId,
      title,
      authors: authorList((work.authorships ?? []).map((a) => a?.author?.display_name)),
      venue: plain(work.primary_location?.source?.display_name, LIMITS.venue) || null,
      abstract: plain(invertedAbstract(work.abstract_inverted_index), LIMITS.abstract) || null,
      url,
      published_on: date,
      open_access: oa,
    })
  }
  return papers
}

// ---------------------------------------------------------------------------
// arXiv
// ---------------------------------------------------------------------------

/** Words too common in research to narrow a search. */
const GENERIC = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'about', 'using', 'via', 'are', 'its', 'our', 'their', 'this', 'that',
  'based', 'towards', 'toward', 'new', 'novel', 'study', 'studies', 'analysis', 'approach', 'approaches', 'method',
  'methods', 'framework', 'frameworks', 'domain', 'domains', 'application', 'applications', 'research', 'paper', 'papers',
])

/**
 * The words of one interest worth searching for, in order: no short or common words, but
 * acronyms such as "AI" kept as written.
 */
export function keyWords(term: string, max = ARXIV_WORDS): string[] {
  const out: string[] = []
  for (const word of term.split(/[^\p{L}\p{N}]+/u)) {
    if (!word) continue
    const acronym = /^[\p{Lu}\p{N}]{2,8}$/u.test(word) && /\p{Lu}/u.test(word)
    const lower = word.toLowerCase()
    if (!acronym && (lower.length < 3 || GENERIC.has(lower))) continue
    if (out.some((w) => w.toLowerCase() === lower)) continue
    out.push(acronym ? word : lower)
    if (out.length >= max) break
  }
  return out
}

/**
 * One query for every interest: each interest's key words must all appear (AND), and any
 * interest will do (OR). A whole interest in quotes asks for that exact phrase, which almost
 * no paper has. Null when no interest has a word to search for.
 */
export function arxivUrl(terms: string[]): string | null {
  const groups = terms.map((t) => keyWords(t)).filter((w) => w.length > 0)
  if (groups.length === 0) return null
  const query = groups.map((words) => `(${words.map((w) => `all:${w}`).join(' AND ')})`).join(' OR ')
  const q = new URLSearchParams({
    search_query: query,
    sortBy: 'submittedDate',
    sortOrder: 'descending',
    start: '0',
    max_results: String(ARXIV_MAX),
  })
  return `https://export.arxiv.org/api/query?${q}`
}

const tag = (xml: string, name: string): string | null => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml)
  return m ? m[1] : null
}

/** Reads arXiv's Atom feed. No XML parser in the runtime, and the feed is simple and regular. */
export function parseArxiv(xml: string): Paper[] {
  const papers: Paper[] = []
  for (const [, entry] of xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)) {
    const rawId = plain(tag(entry, 'id'), 500)
    const m = /arxiv\.org\/abs\/([^\s?#]+?)(v\d+)?$/i.exec(rawId)
    if (!m) continue
    const arxivId = m[1]
    const title = plain(tag(entry, 'title'), LIMITS.title)
    const url = webUrl(`https://arxiv.org/abs/${arxivId}`)
    if (!title || !url || arxivId.length > 100) continue
    const published = plain(tag(entry, 'published'), 40).slice(0, 10)
    const authors = [...entry.matchAll(/<author(?:\s[^>]*)?>([\s\S]*?)<\/author>/gi)].map(([, a]) => tag(a, 'name'))
    const journal = plain(tag(entry, 'arxiv:journal_ref'), LIMITS.venue)
    const category = /<arxiv:primary_category[^>]*\sterm="([^"]{1,40})"/i.exec(entry)?.[1]
    const doi = doiOf(plain(tag(entry, 'arxiv:doi'), 300))
    papers.push({
      source: 'arxiv',
      source_id: doi ? `doi:${doi}` : `arxiv:${arxivId}`,
      title,
      authors: authorList(authors),
      venue: journal || (category ? `arXiv (${plain(category, 40)})` : 'arXiv'),
      abstract: plain(tag(entry, 'summary'), LIMITS.abstract) || null,
      url,
      published_on: DATE.test(published) ? published : null,
      open_access: true,
    })
  }
  return papers
}

// ---------------------------------------------------------------------------
// Searching
// ---------------------------------------------------------------------------

export type Sleep = (ms: number) => Promise<void>
const pause: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One request to one source, for the logs: never the interest itself, only which one. */
export interface Attempt {
  source: Source
  /** Which interest (0 is the first) for OpenAlex; null for arXiv, which is asked about all at once. */
  term: number | null
  /** The HTTP status of the last try, or the error's name ("TimeoutError"). */
  outcome: number | string
  /** OpenAlex's reason for a refusal ("daily_budget"), when it gave one. */
  reason: string | null
  tries: number
  /** Papers read from the answer. */
  found: number
}

/** Whether the source answered (whatever it found). */
export const answered = (a: Attempt) => typeof a.outcome === 'number' && a.outcome >= 200 && a.outcome < 300

export interface SearchResult {
  papers: Paper[]
  attempts: Attempt[]
}

/** Worth one more try: a short rate limit or the server's own fault. A spent daily budget isn't. */
export function retryable(status: number, reason: string | null): boolean {
  return status >= 500 || (status === 429 && reason !== 'daily_budget')
}

/** How long to wait before retrying: Retry-After in seconds when given, at most RETRY_MAX_MS. */
export function retryDelay(retryAfter: string | null): number {
  const seconds = retryAfter === null || retryAfter.trim() === '' ? NaN : Number(retryAfter)
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * 1000, RETRY_MAX_MS) : RETRY_MS
}

/** The short reason in an OpenAlex refusal ({"reason": "daily_budget"}), or null. */
export function refusalReason(body: string): string | null {
  try {
    const reason = (JSON.parse(body) as { reason?: unknown } | null)?.reason
    return typeof reason === 'string' && /^[a-z_]{1,40}$/.test(reason) ? reason : null
  } catch {
    return null
  }
}

const errorName = (error: unknown) => {
  const name = error instanceof Error ? error.name : ''
  return /^[A-Za-z]{1,40}$/.test(name) && name !== 'Error' ? name : 'error'
}

/** Fetches a URL, retrying once after a 429 or 5xx. The text, or null with what went wrong. */
async function fetchText(
  fetcher: Fetch,
  url: string,
  headers: Record<string, string>,
  sleep: Sleep,
): Promise<{ text: string | null; outcome: number | string; reason: string | null; tries: number }> {
  for (let tries = 1; ; tries++) {
    let res: Response
    try {
      res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers })
    } catch (error) {
      return { text: null, outcome: errorName(error), reason: null, tries }
    }
    let body: string
    try {
      body = await res.text()
    } catch (error) {
      return { text: null, outcome: errorName(error), reason: null, tries }
    }
    if (res.ok) return { text: body, outcome: res.status, reason: null, tries }
    const reason = refusalReason(body)
    if (tries >= 2 || !retryable(res.status, reason)) return { text: null, outcome: res.status, reason, tries }
    await sleep(retryDelay(res.headers.get('retry-after')))
  }
}

const titleKey = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** One list without repeats (same id or same title); the first one seen wins. */
export function dedupe(papers: Paper[]): Paper[] {
  const ids = new Set<string>()
  const titles = new Set<string>()
  return papers.filter((p) => {
    const t = titleKey(p.title)
    if (ids.has(p.source_id) || titles.has(t)) return false
    ids.add(p.source_id)
    titles.add(t)
    return true
  })
}

export interface SearchOptions {
  /** The OpenAlex API key, sent as a bearer token. */
  apiKey?: string | null
  /** How far back to look. */
  days?: number
  sleep?: Sleep
}

/**
 * Recent papers from both sources for the terms, with how each request went. Never throws: a
 * source that is down gives no papers and an attempt that says why.
 */
export async function searchPapers(
  terms: string[],
  today: string,
  fetcher: Fetch,
  { apiKey = null, days = WINDOW_DAYS, sleep = pause }: SearchOptions = {},
): Promise<SearchResult> {
  const from = daysBefore(today, days)
  const openAlexHeaders: Record<string, string> = { Accept: 'application/json', 'User-Agent': USER_AGENT }
  if (apiKey) openAlexHeaders.Authorization = `Bearer ${apiKey}`
  const ask = async (
    source: Source,
    term: number | null,
    url: string,
    headers: Record<string, string>,
    parse: (text: string) => Paper[],
  ): Promise<{ papers: Paper[]; attempt: Attempt }> => {
    const { text, outcome, reason, tries } = await fetchText(fetcher, url, headers, sleep)
    let papers: Paper[] = []
    let result = outcome
    if (text !== null) {
      try {
        papers = parse(text)
      } catch {
        result = 'unreadable'
      }
    }
    return { papers, attempt: { source, term, outcome: result, reason, tries, found: papers.length } }
  }
  const arxiv = arxivUrl(terms)
  const results = await Promise.all([
    ...terms.map((term, i) =>
      ask('openalex', i, openAlexUrl(term, from, today), openAlexHeaders, (t) => parseOpenAlex(JSON.parse(t))),
    ),
    ...(arxiv
      ? [ask('arxiv', null, arxiv, { Accept: 'application/atom+xml', 'User-Agent': USER_AGENT }, parseArxiv)]
      : []),
  ])
  const papers = results.flatMap((r) => r.papers)
  return {
    papers: dedupe(papers.filter((p) => !p.published_on || (p.published_on >= from && p.published_on <= today))),
    attempts: results.map((r) => r.attempt),
  }
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'about', 'using', 'via', 'are', 'its', 'our'])

const words = (text: string) =>
  new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3 && !STOP.has(w)))

/** A cheap first pass: shared words with the interests, then open access, then newest. */
export function prerank(papers: Paper[], terms: string[], max = EMBED_MAX): Paper[] {
  const wanted = words(terms.join(' '))
  const overlap = (p: Paper) => {
    const have = words(`${p.title} ${p.abstract ?? ''}`)
    let n = 0
    for (const w of wanted) if (have.has(w)) n++
    return n
  }
  return papers
    .map((p, i) => ({ p, i, n: overlap(p) }))
    .sort(
      (a, b) =>
        b.n - a.n ||
        Number(b.p.open_access) - Number(a.p.open_access) ||
        (b.p.published_on ?? '').localeCompare(a.p.published_on ?? '') ||
        a.i - b.i,
    )
    .slice(0, max)
    .map((x) => x.p)
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0
}

/**
 * How well a paper fits: its closeness to the nearest interest, plus a weighted average of its
 * closeness to earlier picks the owner liked (more like this, saved) or skipped, plus a little
 * for open access.
 */
export function score(
  paper: Pick<Paper, 'open_access'>,
  embedding: number[],
  interests: number[][],
  past: PastFeedback[],
): number {
  const fit = interests.length ? Math.max(...interests.map((t) => cosine(embedding, t))) : 0
  let sum = 0
  let weight = 0
  for (const f of past) {
    const w = WEIGHTS[f.feedback]
    if (!w) continue
    sum += w * cosine(embedding, f.embedding)
    weight += Math.abs(w)
  }
  const taught = weight ? sum / weight : 0
  return fit + FEEDBACK_SCALE * taught + (paper.open_access ? OPEN_ACCESS_BONUS : 0)
}

/** What is embedded for a paper: the title, then the abstract, cut to EMBED_CHARS. */
export function paperText(paper: Pick<Paper, 'title' | 'abstract'>): string {
  return [paper.title, paper.abstract].filter(Boolean).join('\n').slice(0, EMBED_CHARS)
}

// ---------------------------------------------------------------------------
// Today's pick
// ---------------------------------------------------------------------------

export interface PickDeps {
  store: PaperStore
  fetcher: Fetch
  embed: Embedder
  now?: Date
  /** The OpenAlex API key, if the owner has set one. */
  apiKey?: string | null
  sleep?: Sleep
  /** Milliseconds, for the embedding budget. */
  clock?: () => number
  /** Told how each search went, and how much was embedded. Never the interests or titles. */
  log?: (entry: PickLog) => void
}

export type PickLog = { days: number; attempts: Attempt[] } | { embedded: number; shortlist: number; ms: number }

/** Today's pick: the stored one, or a new one found, ranked and stored now. */
export async function pickToday({
  store,
  fetcher,
  embed,
  now = new Date(),
  apiKey = null,
  sleep,
  clock = () => performance.now(),
  log,
}: PickDeps): Promise<PickResult> {
  const profile = await store.profile()
  const terms = parseInterests(profile?.research_interests ?? '')
  if (!profile || terms.length === 0) return { status: 'no-interests' }
  const today = localDate(now, profile.time_zone)
  const existing = await store.pickFor(today)
  if (existing) return { status: 'ok', pick: existing }

  const [seen, past] = await Promise.all([store.seenIds(), store.feedback()])
  const search = async (days: number) => {
    const found = await searchPapers(terms, today, fetcher, { apiKey, days, sleep })
    log?.({ days, attempts: found.attempts })
    return { fresh: found.papers.filter((p) => !seen.has(p.source_id)), attempts: found.attempts }
  }
  let { fresh, attempts } = await search(WINDOW_DAYS)
  // Nothing new this month: look further back, unless no source answered at all.
  if (fresh.length === 0 && attempts.some(answered)) ({ fresh, attempts } = await search(WIDE_WINDOW_DAYS))
  if (fresh.length === 0) return { status: attempts.every(answered) ? 'none-found' : 'unreachable' }

  const shortlist = prerank(fresh, terms)
  const started = clock()
  const interests: number[][] = []
  for (const term of terms) interests.push(await embedText(embed, term))
  let best: { paper: Paper; embedding: number[]; score: number } | null = null
  let embedded = 0
  for (const paper of shortlist) {
    // Best of those embedded so far, rather than being stopped for using too much CPU.
    if (best && clock() - started > EMBED_BUDGET_MS) break
    const embedding = await embedText(embed, paperText(paper))
    embedded++
    const s = score(paper, embedding, interests, past.slice(0, FEEDBACK_MAX))
    if (!best || s > best.score) best = { paper, embedding, score: s }
  }
  log?.({ embedded, shortlist: shortlist.length, ms: Math.round(clock() - started) })
  if (!best) return { status: 'none-found' }

  const stored = await store.insert(today, best.paper, best.embedding, best.score)
  if (stored) return { status: 'ok', pick: stored }
  // Another device asked at the same moment and stored its pick first.
  const raced = await store.pickFor(today)
  return raced ? { status: 'ok', pick: raced } : { status: 'none-found' }
}
