// Where the Gratitude tab's prayer times come from, kept on this device: a Diyanet city (its
// official times, read through the `namaz` function and kept for the year), or a place whose
// times are worked out here (lib/namaz.ts). Plus the user's own minute adjustments per vakit.

import { clockIn, prayerTimes, qiblaBearing, qiblaHour, VAKITLER, zoneOffset, type NamazPlace, type VakitKey } from './namaz.ts'

/** A city (ilçe) on Diyanet's list. */
export interface DiyanetCity {
  id: string
  name: string
  country: string
  /** Province or state, when the country has them. */
  state: string | null
  /** Where it is and its time zone, when it could be found by name; else this device's zone. */
  lat: number | null
  lon: number | null
  tz: string | null
}

export type NamazSource = { kind: 'diyanet'; city: DiyanetCity } | { kind: 'konum'; place: NamazPlace }

export type Adjust = Record<VakitKey, number>

export interface NamazSettings {
  source: NamazSource | null
  adjust: Adjust
}

/** One day of Diyanet's table, as the `namaz` function returns it. */
export interface DiyanetDay {
  date: string
  hicri: string
  vakit: [string, string, string, string, string, string]
}

export interface DiyanetTimes {
  id: string
  /** When it was read (ms). */
  at: number
  qibla: number | null
  qiblaTime: string | null
  today: string | null
  days: DiyanetDay[]
}

export const SETTINGS_KEY = 'kuteos.namaz.v1'
export const TIMES_KEY = 'kuteos.namaz.diyanet.v1'
export const NAMAZ_EVENT = 'kuteos:namaz'

export const NO_ADJUST: Adjust = { imsak: 0, gunes: 0, ogle: 0, ikindi: 0, aksam: 0, yatsi: 0 }
/** The furthest one time can be moved, in minutes. */
export const ADJUST_MAX = 30

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 120

function readCity(v: unknown): DiyanetCity | null {
  const c = (v ?? {}) as Record<string, unknown>
  if (!str(c.id) || !/^\d+$/.test(c.id) || !str(c.name) || !str(c.country)) return null
  const lat = num(c.lat) && Math.abs(c.lat) <= 90 ? c.lat : null
  const lon = num(c.lon) && Math.abs(c.lon) <= 180 ? c.lon : null
  return {
    id: c.id,
    name: c.name,
    country: c.country,
    state: str(c.state) ? c.state : null,
    lat: lat !== null && lon !== null ? lat : null,
    lon: lat !== null && lon !== null ? lon : null,
    tz: str(c.tz) ? c.tz : null,
  }
}

function readPlace(v: unknown): NamazPlace | null {
  const p = (v ?? {}) as Record<string, unknown>
  if (!str(p.name) || !num(p.lat) || !num(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null
  return { name: p.name, lat: p.lat, lon: p.lon, tz: str(p.tz) ? p.tz : deviceZone() }
}

/** Reads the saved settings, dropping anything that doesn't fit. */
export function readSettings(raw: string | null): NamazSettings {
  let v: Record<string, unknown> = {}
  try {
    v = (JSON.parse(raw ?? '{}') ?? {}) as Record<string, unknown>
  } catch {
    // keep the defaults
  }
  const s = (v.source ?? {}) as Record<string, unknown>
  const city = s.kind === 'diyanet' ? readCity(s.city) : null
  const place = s.kind === 'konum' ? readPlace(s.place) : null
  const a = (v.adjust ?? {}) as Record<string, unknown>
  const adjust = { ...NO_ADJUST }
  for (const { key } of VAKITLER) {
    const n = a[key]
    if (num(n)) adjust[key] = Math.max(-ADJUST_MAX, Math.min(ADJUST_MAX, Math.round(n)))
  }
  return {
    source: city ? { kind: 'diyanet', city } : place ? { kind: 'konum', place } : null,
    adjust,
  }
}

/**
 * With no place chosen yet, the weather's place (if any), its times worked out on the device,
 * so Vakitler and Kıble have something to show from the start.
 */
export function withWeatherPlace(settings: NamazSettings, weather: { name: string; lat: number; lon: number } | null): NamazSettings {
  if (settings.source || !weather) return settings
  const name = weather.name === 'Current location' ? 'Konumum' : weather.name
  return { ...settings, source: { kind: 'konum', place: { name, lat: weather.lat, lon: weather.lon, tz: deviceZone() } } }
}

/** Reads a saved Diyanet table, or null when it doesn't fit. */
export function readTimes(raw: unknown): DiyanetTimes | null {
  const t = (raw ?? {}) as Record<string, unknown>
  if (!str(t.id) || !num(t.at) || !Array.isArray(t.days)) return null
  const days = t.days.filter((d): d is DiyanetDay => {
    const x = (d ?? {}) as Record<string, unknown>
    return (
      typeof x.date === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
      typeof x.hicri === 'string' &&
      Array.isArray(x.vakit) &&
      x.vakit.length === 6 &&
      x.vakit.every((v) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v))
    )
  })
  if (days.length === 0) return null
  return {
    id: t.id,
    at: t.at,
    qibla: num(t.qibla) ? t.qibla : null,
    qiblaTime: typeof t.qiblaTime === 'string' && /^\d{2}:\d{2}$/.test(t.qiblaTime) ? t.qiblaTime : null,
    today: typeof t.today === 'string' ? t.today : null,
    days,
  }
}

/**
 * Whether a saved table should be read again: another city, older than two weeks, or fewer
 * than ten days left in it.
 */
export function timesStale(times: DiyanetTimes | null, id: string, today: string, now = Date.now()): boolean {
  if (!times || times.id !== id) return true
  if (now - times.at > 14 * 86_400_000) return true
  const last = times.days[times.days.length - 1]!.date
  return daysApart(today, last) < 10
}

const daysApart = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

export function deviceZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

/** The time zone the times are on. */
export function sourceZone(source: NamazSource): string {
  return source.kind === 'konum' ? source.place.tz : (source.city.tz ?? deviceZone())
}

/** Where the source is, when known. */
export function sourcePoint(source: NamazSource): { lat: number; lon: number } | null {
  if (source.kind === 'konum') return source.place
  const { lat, lon } = source.city
  return lat !== null && lon !== null ? { lat, lon } : null
}

/** "14:24" on a date in a zone, as an instant. */
export function atClock(date: string, hhmm: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const [h, mi] = hhmm.split(':').map(Number) as [number, number]
  return new Date(Date.UTC(y, m - 1, d, h, mi) - zoneOffset(date, tz) * 60_000)
}

export interface DayTimes {
  times: Record<VakitKey, Date>
  /** Diyanet's own times (true), or worked out here (false). */
  official: boolean
  /** Diyanet's Hijri date for the day, when it came from the table. */
  hicri: string | null
}

/** The six times of a date, with the user's adjustments; null when nothing can give them. */
export function dayTimes(date: string, settings: NamazSettings, table: DiyanetTimes | null): DayTimes | null {
  const { source, adjust } = settings
  if (!source) return null
  const tz = sourceZone(source)
  let base: Record<VakitKey, Date> | null = null
  let official = false
  let hicri: string | null = null
  if (source.kind === 'diyanet' && table && table.id === source.city.id) {
    const row = table.days.find((d) => d.date === date)
    if (row) {
      base = {} as Record<VakitKey, Date>
      VAKITLER.forEach(({ key }, i) => {
        base![key] = atClock(date, row.vakit[i]!, tz)
      })
      official = true
      hicri = row.hicri
    }
  }
  if (!base) {
    const point = sourcePoint(source)
    if (!point) return null
    base = prayerTimes(date, { ...point, tz })
  }
  const times = {} as Record<VakitKey, Date>
  for (const { key } of VAKITLER) times[key] = new Date(base[key].getTime() + adjust[key] * 60_000)
  return { times, official, hicri }
}

/** The qibla of the source: Diyanet's own angle when it has one, else worked out. */
export function sourceQibla(source: NamazSource, table: DiyanetTimes | null): number | null {
  if (source.kind === 'diyanet' && table?.id === source.city.id && table.qibla !== null) return table.qibla
  const point = sourcePoint(source)
  return point ? qiblaBearing(point.lat, point.lon) : null
}

/** Kıble saati for a date as "12:31", or null when the sun is never in the qibla's direction. */
export function qiblaTimeText(date: string, source: NamazSource, table: DiyanetTimes | null): string | null {
  const point = sourcePoint(source)
  const tz = sourceZone(source)
  if (point) {
    const at = qiblaHour(date, { ...point, tz })
    return at ? clockIn(at, tz) : null
  }
  if (source.kind === 'diyanet' && table?.id === source.city.id && table.today === date && table.qiblaTime) {
    return table.qiblaTime === '00:00' ? null : table.qiblaTime
  }
  return null
}

/** The name to show for the source: "Bruksel, Belçika". */
export function sourceName(source: NamazSource): string {
  if (source.kind === 'konum') return source.place.name
  const { name, state, country } = source.city
  return [name, state && state !== name ? state : null, country].filter(Boolean).map((s) => titleCase(s!)).join(', ')
}

/**
 * "BRUKSEL" → "Bruksel", "İSTANBUL" → "İstanbul": Diyanet's names are in capitals, mostly
 * without Turkish letters, so a plain I stays a plain i.
 */
export function titleCase(s: string): string {
  // Mixed case already, or a short name like ABD that is an abbreviation.
  if (s !== s.toLocaleUpperCase('tr-TR') || s.trim().length <= 3) return s
  return s
    .split(/(\s+|-|\()/)
    .map((w) => (w.length > 1 ? w[0] + w.slice(1).replace(/İ/g, 'i').toLowerCase() : w))
    .join('')
}

/** Letters only, without accents, in capitals: to match Diyanet's names to a map's. */
export function plain(s: string): string {
  return s
    .toLocaleUpperCase('tr-TR')
    .replace(/İ/g, 'I')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z]/g, '')
}

/** Open-Meteo's place search, in Turkish. */
export function geocodeUrl(name: string): string {
  return `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: '10', language: 'tr', format: 'json' })}`
}

interface GeoResult {
  name: string
  lat: number
  lon: number
  tz: string
  country: string
  admin: string
}

export function readGeo(json: unknown): GeoResult[] {
  const results = (json as { results?: unknown } | null)?.results
  if (!Array.isArray(results)) return []
  return results
    .map((r) => (r ?? {}) as Record<string, unknown>)
    .filter((r) => str(r.name) && num(r.latitude) && num(r.longitude) && str(r.timezone))
    .map((r) => ({
      name: r.name as string,
      lat: r.latitude as number,
      lon: r.longitude as number,
      tz: r.timezone as string,
      country: str(r.country) ? r.country : '',
      admin: str(r.admin1) ? r.admin1 : '',
    }))
}

/** The search result that is this Diyanet city: same country, and the name or province agrees. */
export function matchCity(results: GeoResult[], city: Pick<DiyanetCity, 'name' | 'country' | 'state'>): GeoResult | null {
  const country = plain(city.country)
  const sameCountry = results.filter((r) => plain(r.country) === country)
  const name = plain(city.name)
  return (
    sameCountry.find((r) => plain(r.name) === name) ??
    (city.state ? sameCountry.find((r) => plain(r.admin) === plain(city.state!)) : undefined) ??
    sameCountry[0] ??
    null
  )
}

/** Searches results for "Places like this one": the city, then its province. */
export async function locateCity(
  city: Pick<DiyanetCity, 'name' | 'country' | 'state'>,
  fetcher: typeof fetch = fetch,
): Promise<{ lat: number; lon: number; tz: string } | null> {
  const names = [titleCase(city.name), city.state ? titleCase(city.state) : null].filter((n): n is string => !!n)
  for (const name of names) {
    try {
      const res = await fetcher(geocodeUrl(name))
      const hit = matchCity(readGeo(res.ok ? await res.json() : null), city)
      if (hit) return { lat: hit.lat, lon: hit.lon, tz: hit.tz }
    } catch {
      // try the next name
    }
  }
  return null
}

/** Places for "Konumumu kullan" / search in the computed mode. */
export function geoPlaces(json: unknown): NamazPlace[] {
  return readGeo(json).map((r) => ({
    name: [r.name, r.admin && r.admin !== r.name ? r.admin : null, r.country].filter(Boolean).join(', '),
    lat: r.lat,
    lon: r.lon,
    tz: r.tz,
  }))
}
