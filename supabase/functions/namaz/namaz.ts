// Official prayer times from Diyanet İşleri Başkanlığı (namazvakitleri.diyanet.gov.tr).
// The site has no open API and browsers can't read it from another site, so this reads the
// public pages here and returns plain data: the country list, the cities and districts of a
// country, and a district's times (today's month ahead plus the calendar year), its qibla
// angle and its "kıble zamanı". Only that one host is ever fetched; ids must be digits.

export const DIYANET = 'https://namazvakitleri.diyanet.gov.tr'

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface Option {
  id: string
  name: string
}

export interface Regions {
  /** Provinces or states, when the country has them (Turkey, Germany…); else empty. */
  states: Option[]
  /** The districts (ilçe) to pick from; empty until a state is chosen where there are states. */
  districts: Option[]
}

export interface Day {
  /** YYYY-MM-DD */
  date: string
  /** "4 Recep 1448" */
  hicri: string
  /** İmsak, Güneş, Öğle, İkindi, Akşam, Yatsı as "HH:MM". */
  vakit: [string, string, string, string, string, string]
}

export interface Times {
  name: string
  /** Degrees clockwise from north, as Diyanet gives it. */
  qibla: number | null
  /** Today's "kıble zamanı" ("00:00" when there is none), for `today`. */
  qiblaTime: string | null
  /** The day the page was read for (its first row of the month table). */
  today: string | null
  days: Day[]
}

const MONTHS: Record<string, string> = {
  ocak: '01',
  şubat: '02',
  mart: '03',
  nisan: '04',
  mayıs: '05',
  haziran: '06',
  temmuz: '07',
  ağustos: '08',
  eylül: '09',
  ekim: '10',
  kasım: '11',
  aralık: '12',
}

const NAMED: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }

/** Turns HTML entities ("&#231;", "&amp;") back into text. */
export function decode(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : all
    }
    return NAMED[code.toLowerCase()] ?? all
  })
}

const strip = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()

/** "13 Aralık 2026 Pazar" → "2026-12-13". */
export function readDate(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})\s+(\S+)\s+(\d{4})/)
  if (!m) return null
  const month = MONTHS[m[2]!.toLocaleLowerCase('tr-TR')]
  return month ? `${m[3]}-${month}-${m[1]!.padStart(2, '0')}` : null
}

const TIME = /^\d{2}:\d{2}$/

/** Every row of every times table on a district page, one per date, in date order. */
export function parseDays(html: string): Day[] {
  const byDate = new Map<string, Day>()
  for (const table of html.match(/<table[^>]*vakit-table[\s\S]*?<\/table>/gi) ?? []) {
    for (const row of table.match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
      const cells = (row.match(/<td[^>]*>[\s\S]*?<\/td>/gi) ?? []).map(strip)
      if (cells.length < 8) continue
      const date = readDate(cells[0]!)
      const vakit = cells.slice(2, 8)
      if (!date || !vakit.every((t) => TIME.test(t))) continue
      byDate.set(date, { date, hicri: cells[1]!, vakit: vakit as Day['vakit'] })
    }
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

function cellAfter(html: string, title: RegExp): string | null {
  const m = html.match(new RegExp(`tpt-title">\\s*${title.source}\\s*</div>\\s*<div class="tpt-time">([^<]*)</div>`, 'i'))
  return m ? strip(m[1]!) : null
}

/** A district page: its name, qibla, today's kıble zamanı and all its days. */
export function parseTimes(html: string): Times {
  const title = html.match(/<title>([^<|]*?)\s+Namaz Vakitleri/i)
  const angle = cellAfter(html, /K(?:ı|&#305;)ble A(?:ç|&#231;)(?:ı|&#305;)s(?:ı|&#305;)/)
  const time = cellAfter(html, /K(?:ı|&#305;)ble Zaman(?:ı|&#305;)/)
  // The month table starts today: its first row is the day the page was read for.
  const month = html.match(/<table[^>]*vakit-table[\s\S]*?<\/table>/gi) ?? []
  const firstRow = month[1]?.match(/<td[^>]*>([\s\S]*?)<\/td>/i)
  const qibla = angle !== null && /^\d{1,3}$/.test(angle) ? Number(angle) : null
  return {
    name: title ? decode(title[1]!).trim() : '',
    qibla: qibla !== null && qibla < 360 ? qibla : null,
    qiblaTime: time !== null && TIME.test(time) ? time : null,
    today: firstRow ? readDate(strip(firstRow[1]!)) : null,
    days: parseDays(html),
  }
}

/** The country list from the home page's country menu. */
export function parseCountries(html: string): Option[] {
  const select = html.match(/<select[^>]*name="country"[\s\S]*?<\/select>/i)
  if (!select) return []
  const out: Option[] = []
  for (const m of select[0].matchAll(/<option[^>]*value="(\d+)"[^>]*>([^<]*)<\/option>/gi)) {
    const name = decode(m[2]!).trim()
    if (name) out.push({ id: m[1]!, name })
  }
  return out
}

/** The answer of Diyanet's region list (states and districts of a country or state). */
export function readRegions(json: unknown): Regions {
  const j = (json ?? {}) as { StateList?: unknown; StateRegionList?: unknown; HasStateList?: unknown }
  const list = (v: unknown, id: string, name: string): Option[] =>
    Array.isArray(v)
      ? v
          .map((r) => r as Record<string, unknown>)
          .filter((r) => /^\d+$/.test(String(r[id] ?? '')) && typeof r[name] === 'string')
          .map((r) => ({ id: String(r[id]), name: decode(String(r[name])).trim() }))
      : []
  const states = list(j.StateList, 'SehirID', 'SehirAdi')
  const districts = list(j.StateRegionList, 'IlceID', 'IlceAdi')
  // A country without provinces gives one state with the country's own name: hide it.
  return { states: states.length > 1 || districts.length === 0 ? states : [], districts }
}

export const isId = (v: unknown): v is string => typeof v === 'string' && /^\d{1,7}$/.test(v)

const HEADERS = { 'User-Agent': 'Kuteos (namaz vakitleri)', Accept: 'text/html,application/json' }

export async function fetchCountries(fetcher: Fetch): Promise<Option[]> {
  const res = await fetcher(`${DIYANET}/tr-TR`, { headers: HEADERS })
  if (!res.ok) throw new Error(`diyanet ${res.status}`)
  return parseCountries(await res.text())
}

export async function fetchRegions(country: string, state: string | null, fetcher: Fetch): Promise<Regions> {
  const q = new URLSearchParams({ ChangeType: state ? 'state' : 'country', CountryId: country, Culture: 'tr-TR' })
  if (state) q.set('StateId', state)
  const res = await fetcher(`${DIYANET}/tr-TR/home/GetRegList?${q}`, { headers: HEADERS })
  if (!res.ok) throw new Error(`diyanet ${res.status}`)
  return readRegions(await res.json())
}

export async function fetchTimes(district: string, fetcher: Fetch): Promise<Times> {
  const res = await fetcher(`${DIYANET}/tr-TR/${district}`, { headers: HEADERS })
  if (!res.ok) throw new Error(`diyanet ${res.status}`)
  const times = parseTimes(await res.text())
  if (times.days.length === 0) throw new Error('diyanet: no times on the page')
  return times
}

/** A small in-memory cache, so many devices asking for one district read Diyanet once. */
export class TtlCache<T> {
  private entries = new Map<string, { at: number; value: T }>()
  constructor(
    private ttl: number,
    private max = 200,
  ) {}

  get(key: string, now = Date.now()): T | null {
    const hit = this.entries.get(key)
    return hit && now - hit.at < this.ttl ? hit.value : null
  }

  set(key: string, value: T, now = Date.now()): void {
    this.entries.delete(key)
    this.entries.set(key, { at: now, value })
    if (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!)
  }
}
