// Weekend tab: finds Parties and Culture events for the coming Friday–Sunday using Gemini with
// Google Search grounding. Pure helpers kept apart from index.ts so everything can be tested
// without network calls (links.ts checks the event links). Only the typed city and short interest chips ever leave Kuteos.

import { cleanHost, fold, parseHttpsHost, sameSite, verifyEventLinks, type Fetch } from './links.ts'

export type { Fetch } from './links.ts'
export type WeekendCategory = 'parties' | 'culture'

export interface WeekendWindow {
  /** Local YYYY-MM-DD of `now`. */
  today: string
  /** Thursday before this weekend (YYYY-MM-DD). */
  thursday: string
  /** Friday starting the weekend (YYYY-MM-DD, ISO weekday 5). */
  friday: string
  /** Sunday ending the weekend (YYYY-MM-DD, ISO weekday 7). */
  sunday: string
  /** Earliest date still in the future (max of today and friday). */
  from: string
}

export interface WeekendLook {
  weekend_start: string
  category: WeekendCategory
  city: string
  interests: string[]
  looked_at: string
}

export interface FoundEvent {
  name: string
  venue: string
  starts_on: string
  start_time: string | null
  price: string | null
  reason: string
  link: string
}

export interface GroundingSources {
  uris: Set<string>
  hosts: string[]
}

export const CATEGORIES: readonly WeekendCategory[] = ['parties', 'culture']
export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash'
export const DEFAULT_DAILY_LIMIT = 6
export const GEMINI_TIMEOUT_MS = 45_000
export const MAX_EVENTS_PER_LIST = 10
export const MAX_INTERESTS = 20

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models'
const THURSDAY_REFRESH_HOUR = 6

// ---------------------------------------------------------------------------
// Local dates & the coming Friday–Sunday window
// ---------------------------------------------------------------------------

/** Local calendar date (YYYY-MM-DD) and hour (0..23) in `timeZone` (falls back to UTC). */
export function localDateTime(now: Date, timeZone: string): { date: string; hour: number } {
  const format = (zone: string) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00'
    const hour = Number(get('hour')) % 24
    return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number.isFinite(hour) ? hour : 0 }
  }
  try {
    return format(timeZone)
  } catch {
    return format('UTC')
  }
}

/** Adds `days` to a YYYY-MM-DD date string. */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
}

/** ISO weekday for a YYYY-MM-DD date: 1 = Monday .. 5 = Friday .. 7 = Sunday. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

/**
 * The coming Friday–Sunday window in `timeZone`.
 * Monday–Friday: this week's Friday–Sunday.
 * Saturday–Sunday: the ongoing weekend (Friday = yesterday or two days ago; `from` = today so past days drop off).
 */
export function comingWeekend(now: Date, timeZone: string): WeekendWindow {
  const { date: today } = localDateTime(now, timeZone)
  const day = isoWeekday(today)
  const friday = day <= 5 ? addDays(today, 5 - day) : addDays(today, -(day - 5))
  const thursday = addDays(friday, -1)
  const sunday = addDays(friday, 2)
  const from = today > friday ? today : friday
  return { today, thursday, friday, sunday, from }
}

const normKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const sameInterests = (a: readonly string[], b: readonly string[]) => {
  const na = [...new Set(a.map(normKey).filter(Boolean))].sort()
  const nb = [...new Set(b.map(normKey).filter(Boolean))].sort()
  return na.length === nb.length && na.every((v, i) => v === nb[i])
}

/**
 * Whether a category needs an automatic look now:
 * - Never without a city.
 * - Yes when never looked for this weekend, or when city or interests changed.
 * - Yes once Thursday morning (06:00 local) has arrived if the previous look ran earlier in the week.
 */
export function isAutoLookDue(
  look: WeekendLook | null,
  window: WeekendWindow,
  city: string,
  interests: readonly string[],
  now: Date,
  timeZone: string,
): boolean {
  const clean = cleanCity(city)
  if (!clean) return false
  if (!look || look.weekend_start !== window.friday) return true
  if (normKey(look.city) !== normKey(clean)) return true
  if (!sameInterests(look.interests, interests)) return true
  const nowLocal = localDateTime(now, timeZone)
  const pastThursdayMorning =
    nowLocal.date > window.thursday || (nowLocal.date === window.thursday && nowLocal.hour >= THURSDAY_REFRESH_HOUR)
  if (!pastThursdayMorning) return false
  const lookedMs = Date.parse(look.looked_at)
  if (!Number.isFinite(lookedMs)) return true
  const lookLocal = localDateTime(new Date(lookedMs), timeZone)
  return lookLocal.date < window.thursday || (lookLocal.date === window.thursday && lookLocal.hour < THURSDAY_REFRESH_HOUR)
}

// ---------------------------------------------------------------------------
// Input cleaning
// ---------------------------------------------------------------------------

export function cleanCity(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, 120)
}

export function cleanInterests(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const item = raw.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!item) continue
    const key = item.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length === MAX_INTERESTS) break
  }
  return out
}

// ---------------------------------------------------------------------------
// Gemini with Google Search grounding
// ---------------------------------------------------------------------------

const EVENTS_SCHEMA = {
  type: 'object',
  properties: {
    events: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Event, party, concert, exhibition or show name.' },
          venue: { type: 'string', description: 'Venue, club, museum, cinema or gallery name.' },
          date: { type: 'string', description: 'Event date in YYYY-MM-DD format within the requested weekend.' },
          time: { type: ['string', 'null'], description: 'Local 24-hour start time (HH:MM), or null if all-day.' },
          price: { type: ['string', 'null'], description: 'Short price such as "€15", "Free", or null if unknown.' },
          link: { type: 'string', description: 'Direct https:// link to the event, venue or ticket page found via Search.' },
          why: { type: 'string', description: 'One short sentence on why it fits the interests or is notable.' },
        },
        required: ['name', 'venue', 'date', 'time', 'price', 'link', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['events'],
  additionalProperties: false,
}

export function buildWeekendPrompt(
  city: string,
  category: WeekendCategory,
  interests: readonly string[],
  window: WeekendWindow,
): string {
  const scope =
    category === 'parties'
      ? 'parties, club nights, DJ sets, concerts, live music and music festivals'
      : 'exhibitions, museums, theatre, independent film, talks, galleries and classical concerts'
  const prefLine = interests.length
    ? `Interests to prioritise: ${interests.join(', ')}.`
    : category === 'parties'
      ? 'No specific genres given: pick standout nights, club events and concerts.'
      : 'No specific interests given: pick standout exhibitions, theatre, film and cultural events.'
  return [
    `Find real upcoming ${scope} in ${city} taking place between ${window.from} and ${window.sunday} (inclusive; the weekend is Friday ${window.friday} to Sunday ${window.sunday}).`,
    prefLine,
    `Return up to 8 distinct, verified events as JSON matching the schema.`,
    `Rules:`,
    `- Use Google Search to confirm each event is really happening in ${city} on the given date.`,
    `- Every date must be YYYY-MM-DD between ${window.from} and ${window.sunday}. Never include past events or different weekends.`,
    `- Every link must be a direct https:// URL to the event page, venue page, or ticket listing from the search results. Never invent or guess a URL.`,
    `- Copy each link exactly as the search result gives it: never change its path, section or language. If you only know the site, use its home page.`,
    `- For ongoing exhibitions open over the weekend, use ${window.from} (or the relevant weekend day) and time: null.`,
    `- Keep "why" to one concise sentence naming what makes it match.`,
    `- If you cannot find enough verified events, return fewer (or an empty list) rather than guessing.`,
  ].join('\n')
}

export function buildGeminiRequest(
  city: string,
  category: WeekendCategory,
  interests: readonly string[],
  window: WeekendWindow,
  model: string,
): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    responseJsonSchema: EVENTS_SCHEMA,
    maxOutputTokens: 8_000,
  }
  if (/^gemini-[34]\b/.test(model)) {
    generationConfig.thinkingConfig = { thinkingLevel: 'LOW' }
  }
  return {
    contents: [{ role: 'user', parts: [{ text: buildWeekendPrompt(city, category, interests, window) }] }],
    tools: [{ google_search: {} }],
    generationConfig,
  }
}

// ---------------------------------------------------------------------------
// Link & event validation
// ---------------------------------------------------------------------------

const KNOWN_EVENT_HOSTS = new Set([
  'ra.co',
  'residentadvisor.net',
  'shotgun.live',
  'dice.fm',
  'feverup.com',
  'bandsintown.com',
  'songkick.com',
  'meetup.com',
  'lu.ma',
  'luma.com',
  'xceed.me',
  'timeout.com',
  'agenda.brussels',
  'visit.brussels',
  'uitinvlaanderen.be',
  'uitinbrussel.be',
  'tixr.com',
  'universe.com',
  'stager.co',
  'partiful.com',
  'posh.vip',
  'skiddle.com',
  'wegow.com',
  'axs.com',
  'etix.com',
  'fnacspectacles.com',
  'billetweb.fr',
  'weezevent.com',
  'my.weezevent.com',
  'bozar.be',
  'abconcerts.be',
  'botanique.be',
  'fuse.be',
  'c12space.com',
  'flagey.be',
  'kvs.be',
  'kaaitheater.be',
  'atelier210.be',
  'vkconcerts.be',
  'cinema-galeries.be',
  'cinematek.be',
  'paradiso.nl',
  'melkweg.nl',
  'concertgebouw.nl',
  'rijksmuseum.nl',
  'stedelijk.nl',
  'eye.nl',
  'eyefilm.nl',
  'berghain.berlin',
  'tresorberlin.com',
])

const KNOWN_EVENT_PREFIXES = [
  'eventbrite.',
  'ticketmaster.',
  'ticketswap.',
  'eventim.',
  'seetickets.',
  'paylogic.',
  'ticketweb.',
  'stubhub.',
  'viagogo.',
  'billetweb.',
  'weezevent.',
  'fnac.',
]

const GENERIC_VENUE_WORDS = new Set(
  'club hall room house space center centre theatre theater museum gallery cinema music live bar cafe café city park hotel studio stage arts art cultural culture royal grand national concert concerts venue events event brussels bruxelles amsterdam berlin london paris'.split(
    ' ',
  ),
)

function isKnownEventHost(host: string): boolean {
  for (const known of KNOWN_EVENT_HOSTS) {
    if (sameSite(host, known)) return true
  }
  const labels = host.split('.')
  const root = labels.length >= 2 ? labels.slice(-2).join('.') : host
  const root3 = labels.length >= 3 ? labels.slice(-3).join('.') : root
  for (const prefix of KNOWN_EVENT_PREFIXES) {
    if (root.startsWith(prefix) || root3.startsWith(prefix)) return true
  }
  return false
}

function hostMatchesVenue(host: string, venue: string): boolean {
  const labels = host.split('.')
  const main = labels.slice(0, -1).join('')
  const foldedVenue = fold(venue)
  if (!foldedVenue || !main) return false
  const compactVenue = foldedVenue.replace(/\s+/g, '')
  if (compactVenue.length >= 3 && (main === compactVenue || (compactVenue.length >= 4 && main.includes(compactVenue)))) {
    return true
  }
  const tokens = foldedVenue.split(' ').filter((w) => w.length >= 4 && !GENERIC_VENUE_WORDS.has(w))
  if (tokens.some((t) => main.includes(t))) return true
  // Short distinctive venue name or acronym matching the host's primary label exactly (e.g. KVS → kvs.be, C12 → c12space.com).
  const firstLabel = labels[0] ?? ''
  const rawTokens = foldedVenue.split(' ').filter((w) => w.length >= 3 && !GENERIC_VENUE_WORDS.has(w))
  return rawTokens.some((t) => firstLabel === t || (t.length >= 3 && firstLabel.startsWith(t) && /\d/.test(t)))
}

/** Pulls verified URIs and hostnames from Gemini's `groundingMetadata.groundingChunks`. */
export function extractGroundingSources(candidate: unknown): GroundingSources {
  const uris = new Set<string>()
  const hostSet = new Set<string>()
  const meta = (candidate as { groundingMetadata?: { groundingChunks?: unknown } } | null)?.groundingMetadata
  const chunks = Array.isArray(meta?.groundingChunks) ? meta.groundingChunks : []
  for (const chunk of chunks) {
    const web = (chunk as { web?: { uri?: unknown; title?: unknown } } | null)?.web
    if (!web) continue
    if (typeof web.uri === 'string' && /^https:\/\//i.test(web.uri)) {
      uris.add(web.uri.trim())
      const h = parseHttpsHost(web.uri.trim())
      // Vertex AI grounding redirect URLs carry the real domain in `web.title`.
      if (h && !sameSite(h, 'vertexaisearch.cloud.google.com')) hostSet.add(h)
    }
    if (typeof web.title === 'string') {
      const t = web.title.trim().toLowerCase()
      if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(t)) hostSet.add(cleanHost(t))
    }
  }
  return { uris, hosts: [...hostSet] }
}

/**
 * Keeps a link only if it is valid https and either came from the grounding sources, sits on a
 * known ticket/event site, or sits on the event's venue domain.
 */
export function isTrustedEventLink(link: string, venue: string, grounded: GroundingSources): boolean {
  const trimmed = link.trim()
  const host = parseHttpsHost(trimmed)
  if (!host) return false
  if (grounded.uris.has(trimmed)) return true
  if (grounded.hosts.some((g) => sameSite(host, g))) return true
  if (isKnownEventHost(host)) return true
  if (hostMatchesVenue(host, venue)) return true
  return false
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

function cleanTime(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim())
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h < 0 || h > 23 || min < 0 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

function validDateInWindow(value: unknown, window: WeekendWindow): string | null {
  if (typeof value !== 'string') return null
  const s = value.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const ms = Date.parse(`${s}T00:00:00Z`)
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== s) return null
  if (s < window.from || s > window.sunday) return null
  return s
}

function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    // Strip markdown fences or surrounding prose if Gemini included them with grounding.
    const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed)?.[1]
    if (fenced) {
      try {
        return JSON.parse(fenced.trim())
      } catch {
        // continue
      }
    }
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/** Parses and filters Gemini's grounded event list against the weekend window and trusted links. */
export function parseGeminiEvents(response: unknown, window: WeekendWindow): FoundEvent[] {
  const candidate = (response as { candidates?: unknown[] } | null)?.candidates?.[0] as
    | { content?: { parts?: { text?: string; thought?: boolean }[] } }
    | undefined
  if (!candidate) return []
  const grounded = extractGroundingSources(candidate)
  const text = (candidate.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text!)
    .join('')
  const parsed = parseJsonLoose(text) as { events?: unknown } | null
  const rawList = Array.isArray(parsed?.events) ? parsed.events : []

  const seenLinks = new Set<string>()
  const seenKeys = new Set<string>()
  const out: FoundEvent[] = []
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue
    const r = item as Record<string, unknown>
    const name = typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim() : ''
    const venue = typeof r.venue === 'string' ? r.venue.replace(/\s+/g, ' ').trim() : ''
    const why = typeof r.why === 'string' ? r.why.replace(/\s+/g, ' ').trim() : ''
    const link = typeof r.link === 'string' ? r.link.trim() : ''
    const startsOn = validDateInWindow(r.date, window)
    if (!name || !venue || !why || !startsOn) continue
    if (!isTrustedEventLink(link, venue, grounded)) continue

    const linkKey = link.toLowerCase()
    const eventKey = `${fold(name)}|${fold(venue)}|${startsOn}`
    if (seenLinks.has(linkKey) || seenKeys.has(eventKey)) continue
    seenLinks.add(linkKey)
    seenKeys.add(eventKey)

    const priceRaw = typeof r.price === 'string' ? r.price.replace(/\s+/g, ' ').trim() : ''
    out.push({
      name: clip(name, 300),
      venue: clip(venue, 200),
      starts_on: startsOn,
      start_time: cleanTime(r.time),
      price: priceRaw ? clip(priceRaw, 100) : null,
      reason: clip(why, 500),
      link,
    })
    if (out.length === MAX_EVENTS_PER_LIST) break
  }
  out.sort((a, b) => a.starts_on.localeCompare(b.starts_on) || (a.start_time ?? '99:99').localeCompare(b.start_time ?? '99:99'))
  return out
}

export class WeekendError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
  }
}

/** Asks Gemini with Google Search grounding for events in `city` for `category` during `window`. */
export async function findWeekendEvents(
  city: string,
  category: WeekendCategory,
  interests: readonly string[],
  window: WeekendWindow,
  options: { apiKey: string; model?: string; fetch: Fetch; timeoutMs?: number; checkLinks?: boolean },
): Promise<FoundEvent[]> {
  const model = options.model?.trim() || DEFAULT_GEMINI_MODEL
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`
  const body = JSON.stringify(buildGeminiRequest(city, category, interests, window, model))
  let res: Response
  try {
    res = await options.fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': options.apiKey,
      },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? GEMINI_TIMEOUT_MS),
    })
  } catch {
    throw new WeekendError("Couldn't reach Gemini right now. Try again shortly.", 502)
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {})
    if (res.status === 429) {
      throw new WeekendError("Gemini's rate limit or allowance has been reached. Try again later.", 429)
    }
    throw new WeekendError(`Event search failed (${res.status}).`, 502)
  }
  const payload = await res.json().catch(() => null)
  if (!payload) throw new WeekendError('Gemini returned an unreadable response.', 502)
  const events = parseGeminiEvents(payload, window)
  if (options.checkLinks === false || events.length === 0) return events
  // Gemini often gets the site right and the page wrong: check each link and repair or drop it.
  const candidate = (payload as { candidates?: unknown[] }).candidates?.[0]
  const checked = await verifyEventLinks(events, extractGroundingSources(candidate).uris, options.fetch)
  const seen = new Set<string>()
  const out: FoundEvent[] = []
  for (const c of checked) {
    if (!c.link || seen.has(c.link.toLowerCase())) continue
    seen.add(c.link.toLowerCase())
    out.push({ ...c.event, link: c.link })
  }
  console.log(
    JSON.stringify({
      fn: 'weekend',
      links: checked.length,
      repaired: checked.filter((c) => c.changed && c.link).length,
      dropped: checked.filter((c) => !c.link).length,
    }),
  )
  return out
}
