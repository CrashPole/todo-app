// Papers in Read: today's research paper from the `papers` Edge Function, and the owner's
// save, skip and "more like this". Pure helpers; the fetching lives in views/PapersView.tsx.
// Everything here comes from OpenAlex or arXiv, so it is checked before it is shown: text is
// only ever rendered as text, and only http(s) links are opened.

export type PaperFeedback = 'saved' | 'skipped' | 'more'

export interface PaperPick {
  id: string
  local_date: string
  source: 'openalex' | 'arxiv'
  source_id: string
  title: string
  authors: string[]
  venue: string | null
  abstract: string | null
  url: string
  published_on: string | null
  open_access: boolean
  feedback: PaperFeedback | null
  item_id: string | null
}

export type PapersAnswer =
  | { status: 'ok'; pick: PaperPick }
  | { status: 'no-interests' }
  | { status: 'none-found' }
  | { status: 'unreachable' }

export const SNIPPET_CHARS = 320

/** How long a "nothing today" answer stands before Today asks the server again. */
export const MISS_WAIT_MS = 30 * 60_000

export interface PaperMiss {
  date: string
  interests: string
  at: number
  kind: 'none-found' | 'unreachable'
}

/**
 * A remembered "nothing today" answer that still holds, or null. Today shows the papers tile on
 * every visit; without this, each visit would run the whole OpenAlex and arXiv search again.
 */
export function freshMiss(value: unknown, date: string, interests: string, now: number): PaperMiss | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Partial<PaperMiss>
  if (v.date !== date || v.interests !== interests) return null
  if (v.kind !== 'none-found' && v.kind !== 'unreachable') return null
  if (typeof v.at !== 'number' || !Number.isFinite(v.at) || now - v.at < 0 || now - v.at >= MISS_WAIT_MS) return null
  return { date, interests, at: v.at, kind: v.kind }
}
export const SOURCE_LABEL: Record<PaperPick['source'], string> = { openalex: 'OpenAlex', arxiv: 'arXiv' }
const FEEDBACK = new Set<string>(['saved', 'skipped', 'more'])

/** The link if a browser can safely open it (http or https), else null. */
export function safeLink(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** The function's answer, checked; null when it isn't one the page understands. */
export function readAnswer(data: unknown): PapersAnswer | null {
  const d = data as { status?: unknown; pick?: Record<string, unknown> } | null
  if (d?.status === 'no-interests' || d?.status === 'none-found' || d?.status === 'unreachable') return { status: d.status }
  if (d?.status !== 'ok' || !d.pick || typeof d.pick !== 'object') return null
  const p = d.pick
  const title = text(p.title)
  const url = safeLink(p.url)
  const id = text(p.id)
  if (!title || !url || !id) return null
  return {
    status: 'ok',
    pick: {
      id,
      local_date: text(p.local_date) ?? '',
      source: p.source === 'arxiv' ? 'arxiv' : 'openalex',
      source_id: text(p.source_id) ?? '',
      title,
      authors: Array.isArray(p.authors) ? p.authors.filter((a): a is string => typeof a === 'string' && !!a.trim()) : [],
      venue: text(p.venue),
      abstract: text(p.abstract),
      url,
      published_on: text(p.published_on),
      open_access: p.open_access === true,
      feedback: typeof p.feedback === 'string' && FEEDBACK.has(p.feedback) ? (p.feedback as PaperFeedback) : null,
      item_id: text(p.item_id),
    },
  }
}

/** "Ada Lovelace, Alan Turing and Grace Hopper", or the first few and "et al.". */
export function authorsText(authors: readonly string[], max = 3): string {
  if (authors.length === 0) return ''
  if (authors.length > max) return `${authors.slice(0, max).join(', ')} et al.`
  if (authors.length === 1) return authors[0]
  return `${authors.slice(0, -1).join(', ')} and ${authors[authors.length - 1]}`
}

/** The start of the abstract, cut at a word, and whether there is more. */
export function snippet(abstract: string | null, max = SNIPPET_CHARS): { text: string; more: boolean } {
  const full = (abstract ?? '').replace(/\s+/g, ' ').trim()
  if (full.length <= max) return { text: full, more: false }
  const cut = full.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return { text: `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, '')}…`, more: true }
}

/** "Nature · 3 Dec 2026 · Open access" */
export function paperMeta(pick: Pick<PaperPick, 'venue' | 'published_on' | 'open_access'>): string {
  const date = pick.published_on && /^\d{4}-\d{2}-\d{2}$/.test(pick.published_on)
    ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
        new Date(`${pick.published_on}T00:00:00Z`),
      )
    : null
  return [pick.venue, date, pick.open_access ? 'Open access' : null].filter(Boolean).join(' · ')
}

/** True when Settings has something Papers can search for. */
export function hasInterests(interests: string | null | undefined): boolean {
  return !!interests && /[\p{L}\p{N}]{2}/u.test(interests)
}

/** The reading-list article a saved paper becomes. */
export function articleFromPick(pick: PaperPick): { title: string; body: string | null; url: string; site: string; author: string | null } {
  const short = snippet(pick.abstract, 400).text
  return {
    title: pick.title.slice(0, 500),
    body: short || null,
    url: pick.url,
    site: pick.venue ?? SOURCE_LABEL[pick.source],
    author: authorsText(pick.authors) || null,
  }
}

/** What the page says after the owner's choice. */
export const FEEDBACK_NOTE: Record<PaperFeedback, string> = {
  saved: 'Saved to your reading list.',
  skipped: 'Skipped. Later picks will lean away from papers like this.',
  more: 'Noted. Later picks will lean towards papers like this.',
}
