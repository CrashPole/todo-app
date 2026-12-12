// The weather for one point, from two free sources that need no key, normalized into one shape.
//
// Rain for the next two hours: Buienradar's five-minute radar forecast inside the Netherlands and
// Belgium, Open-Meteo's 15-minute forecast elsewhere or when Buienradar fails. Temperature, wind and
// the next 24 hours always come from Open-Meteo. Points are rounded to 2 decimals (about 1 km), which
// keeps the exact location private and lets nearby requests share the cache.

export interface RainStep {
  /** ISO time the step starts. */
  time: string
  /** Rain intensity in mm per hour; 0 is dry. */
  mmh: number
}

export interface HourStep {
  time: string
  temp: number | null
  /** Rain in that hour, mm. */
  mm: number | null
  /** Chance of rain, 0 to 100. */
  prob: number | null
}

export interface Weather {
  source: 'buienradar' | 'open-meteo'
  attribution: string
  /** Null when Open-Meteo could not be reached. */
  now: { temp: number; windBft: number; windDir: string } | null
  rain: RainStep[]
  hours: HourStep[]
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export const TIMEOUT_MS = 6_000
export const CACHE_MS = 5 * 60_000
const CACHE_MAX = 500

export const ATTRIBUTION = {
  buienradar: 'Rain forecast: Buienradar.nl. Weather: Open-Meteo.com',
  'open-meteo': 'Weather data by Open-Meteo.com',
} as const

/** Rounds a coordinate to 2 decimals. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100
}

/** The lat and lon of a request, rounded, or null when they are missing or impossible. */
export function readPoint(body: unknown): { lat: number; lon: number } | null {
  const b = body as { lat?: unknown; lon?: unknown } | null
  const lat = Number(b?.lat)
  const lon = Number(b?.lon)
  if (b?.lat === null || b?.lon === null || b?.lat === '' || b?.lon === '') return null
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null
  return { lat: round2(lat), lon: round2(lon) }
}

/** Roughly the Netherlands and Belgium, the area Buienradar's radar forecast covers. */
export function inBenelux(lat: number, lon: number): boolean {
  return lat >= 49.4 && lat <= 53.7 && lon >= 2.5 && lon <= 7.3
}

/** Beaufort force for a wind speed in m/s (WMO limits). */
export function beaufort(ms: number): number {
  const limits = [0.5, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7]
  const i = limits.findIndex((limit) => ms < limit)
  return i === -1 ? 12 : i
}

/** The compass point (N, NE, E, ...) the wind comes from. */
export function compass(degrees: number): string {
  const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return points[Math.round((((degrees % 360) + 360) % 360) / 45) % 8]
}

/** Buienradar's 0-255 value as mm/h. 0 means dry. */
export function buienradarMmh(value: number): number {
  if (value <= 0) return 0
  return Math.round(Math.pow(10, (value - 109) / 32) * 100) / 100
}

/** Minutes the Amsterdam clock is ahead of UTC at `at`. */
function amsterdamOffset(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value)
  const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
  return Math.round((local - Math.floor(at.getTime() / 60_000) * 60_000) / 60_000)
}

/**
 * Parses Buienradar's rain text: one `value|HH:MM` line per five minutes, in Amsterdam time.
 * The first time is placed nearest to `now`; later ones roll over midnight.
 */
export function parseRaintext(text: string, now: Date): RainStep[] {
  const steps: RainStep[] = []
  const offset = amsterdamOffset(now)
  const localNow = now.getTime() + offset * 60_000
  const day = Math.floor(localNow / 86_400_000) * 86_400_000
  let previous: number | null = null
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(\d{1,3})\s*\|\s*(\d{1,2}):(\d{2})$/)
    if (!m) continue
    let local = day + (Number(m[2]) * 60 + Number(m[3])) * 60_000
    if (previous === null) {
      if (local - localNow > 12 * 3_600_000) local -= 86_400_000
      else if (localNow - local > 12 * 3_600_000) local += 86_400_000
    } else {
      while (local <= previous) local += 86_400_000
    }
    previous = local
    steps.push({ time: new Date(local - offset * 60_000).toISOString(), mmh: buienradarMmh(Number(m[1])) })
  }
  return steps
}

interface OpenMeteo {
  current?: { temperature_2m?: number; wind_speed_10m?: number; wind_direction_10m?: number }
  minutely_15?: { time?: number[]; precipitation?: (number | null)[] }
  hourly?: {
    time?: number[]
    temperature_2m?: (number | null)[]
    precipitation?: (number | null)[]
    precipitation_probability?: (number | null)[]
  }
}

export function openMeteoUrl(lat: number, lon: number): string {
  const q = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current: 'temperature_2m,wind_speed_10m,wind_direction_10m',
    minutely_15: 'precipitation',
    hourly: 'temperature_2m,precipitation,precipitation_probability',
    forecast_minutely_15: '10',
    forecast_hours: '24',
    wind_speed_unit: 'ms',
    timeformat: 'unixtime',
    timezone: 'GMT',
  })
  return `https://api.open-meteo.com/v1/forecast?${q}`
}

export function buienradarUrl(lat: number, lon: number): string {
  return `https://gpsgadget.buienradar.nl/data/raintext?lat=${lat}&lon=${lon}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const iso = (unix: number) => new Date(unix * 1000).toISOString()

/** Current temperature and wind. */
export function openMeteoNow(data: OpenMeteo): Weather['now'] {
  const temp = num(data.current?.temperature_2m)
  const wind = num(data.current?.wind_speed_10m)
  const dir = num(data.current?.wind_direction_10m)
  if (temp === null || wind === null) return null
  return { temp: Math.round(temp * 10) / 10, windBft: beaufort(wind), windDir: dir === null ? '' : compass(dir) }
}

/**
 * Open-Meteo's 15-minute rain as steps. Each value is the rain of the 15 minutes *before* its time,
 * so a step starts 15 minutes earlier, and mm per quarter hour times 4 is mm/h.
 */
export function openMeteoRain(data: OpenMeteo): RainStep[] {
  const times = data.minutely_15?.time ?? []
  const rain = data.minutely_15?.precipitation ?? []
  return times.map((t, i) => ({ time: iso(t - 15 * 60), mmh: Math.round((num(rain[i]) ?? 0) * 4 * 100) / 100 }))
}

export function openMeteoHours(data: OpenMeteo): HourStep[] {
  const h = data.hourly
  return (h?.time ?? []).slice(0, 24).map((t, i) => ({
    time: iso(t),
    temp: num(h?.temperature_2m?.[i]),
    mm: num(h?.precipitation?.[i]),
    prob: num(h?.precipitation_probability?.[i]),
  }))
}

async function fetchText(fetcher: Fetch, url: string): Promise<string> {
  const res = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: '*/*' } })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return await res.text()
}

/** Fetches and normalizes the weather for a rounded point. Throws when there is nothing to show. */
export async function fetchWeather(lat: number, lon: number, fetcher: Fetch, now = new Date()): Promise<Weather> {
  const [meteo, radar] = await Promise.all([
    fetchText(fetcher, openMeteoUrl(lat, lon)).then((t) => JSON.parse(t) as OpenMeteo).catch(() => null),
    inBenelux(lat, lon)
      ? fetchText(fetcher, buienradarUrl(lat, lon))
          .then((t) => parseRaintext(t, now))
          .catch(() => null)
      : Promise.resolve(null),
  ])
  if (radar && radar.length > 0) {
    return {
      source: 'buienradar',
      attribution: ATTRIBUTION.buienradar,
      now: meteo ? openMeteoNow(meteo) : null,
      rain: radar,
      hours: meteo ? openMeteoHours(meteo) : [],
    }
  }
  if (!meteo) throw new Error('No weather source answered')
  return {
    source: 'open-meteo',
    attribution: ATTRIBUTION['open-meteo'],
    now: openMeteoNow(meteo),
    rain: openMeteoRain(meteo),
    hours: openMeteoHours(meteo),
  }
}

/** A small in-memory cache per rounded point; lives as long as the function instance. */
export class WeatherCache {
  private entries = new Map<string, { at: number; weather: Weather }>()

  constructor(private ttl = CACHE_MS) {}

  get(lat: number, lon: number, now = Date.now()): Weather | null {
    const hit = this.entries.get(`${lat},${lon}`)
    return hit && now - hit.at < this.ttl ? hit.weather : null
  }

  set(lat: number, lon: number, weather: Weather, now = Date.now()): void {
    const key = `${lat},${lon}`
    this.entries.delete(key)
    this.entries.set(key, { at: now, weather })
    if (this.entries.size > CACHE_MAX) this.entries.delete(this.entries.keys().next().value!)
  }
}
