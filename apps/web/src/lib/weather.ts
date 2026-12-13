// Rain and weather on Today: the plain sentence, the chart's numbers, and where the device is.
// Pure helpers; the fetching lives in components/Weather.tsx.
//
// Intensity, in mm/h. Common scales differ: the UK Met Office calls under 0.5 slight and over 4
// heavy; the American Meteorological Society puts the lines at 2.5 and 7.6. Kuteos uses round
// numbers between the two, which read well on a phone-sized chart:
//   dry under 0.1 (radar noise, nothing you'd feel), light under 1, moderate under 5, heavy 5 and up.

export interface RainStep {
  time: string
  mmh: number
}

export interface HourStep {
  time: string
  temp: number | null
  mm: number | null
  prob: number | null
}

export interface WeatherReport {
  source: 'buienradar' | 'open-meteo'
  attribution: string
  now: { temp: number; windBft: number; windDir: string } | null
  rain: RainStep[]
  hours: HourStep[]
}

export const DRY_BELOW = 0.1
export const LIGHT_BELOW = 1
export const MODERATE_BELOW = 5
/** The chart's top; heavier rain is drawn at full height. */
export const CHART_MAX = 10
export const WINDOW_MS = 2 * 3_600_000
export const REFRESH_MS = 5 * 60_000

export type Intensity = 'dry' | 'light' | 'moderate' | 'heavy'

export function intensity(mmh: number): Intensity {
  if (mmh < DRY_BELOW) return 'dry'
  if (mmh < LIGHT_BELOW) return 'light'
  if (mmh < MODERATE_BELOW) return 'moderate'
  return 'heavy'
}

const wet = (s: RainStep) => s.mmh >= DRY_BELOW
const at = (s: RainStep) => Date.parse(s.time)

/** HH:MM on the device clock (or in `zone`). */
export function clock(time: string | number, zone?: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).format(
    new Date(time),
  )
}

/** The steps from the one under way now to two hours ahead, in time order. */
export function rainWindow(rain: RainStep[], now: Date, windowMs = WINDOW_MS): RainStep[] {
  const t = now.getTime()
  const sorted = rain.filter((s) => Number.isFinite(at(s))).sort((a, b) => at(a) - at(b))
  const step = stepMs(sorted)
  const ahead = sorted.filter((s) => at(s) + step > t)
  const end = ahead.length ? at(ahead[0]) + windowMs : 0
  return ahead.filter((s) => at(s) < end)
}

/** Length of a step: the gap to the next one, five minutes if there is only one. */
function stepMs(steps: RainStep[]): number {
  return steps.length > 1 ? at(steps[1]) - at(steps[0]) : 5 * 60_000
}

function minutesText(ms: number): string {
  const minutes = Math.max(5, Math.round(ms / 300_000) * 5)
  if (minutes < 60) return `${minutes} minutes`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  const hours = `${h} hour${h === 1 ? '' : 's'}`
  return m ? `${hours} ${m} minutes` : hours
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/**
 * One plain sentence about the next two hours: "Dry for the next two hours", "Dry until 17:30",
 * "Light rain from 16:25 for about 20 minutes", "Rain now, dry from 16:50". Null without data.
 */
export function rainSentence(rain: RainStep[], now: Date, zone?: string): string | null {
  const steps = rainWindow(rain, now)
  if (steps.length === 0) return null
  const step = stepMs(steps)
  if (wet(steps[0])) {
    const dry = steps.findIndex((s) => !wet(s))
    return dry === -1 ? 'Rain for the next two hours' : `Rain now, dry from ${clock(steps[dry].time, zone)}`
  }
  const first = steps.findIndex(wet)
  if (first === -1) return 'Dry for the next two hours'
  const after = steps.slice(first)
  const end = after.findIndex((s) => !wet(s))
  if (end === -1) return `Dry until ${clock(steps[first].time, zone)}`
  const spell = after.slice(0, end)
  const peak = intensity(Math.max(...spell.map((s) => s.mmh)))
  const length = at(after[end]) - at(steps[first]) || step
  return `${capital(peak)} rain from ${clock(steps[first].time, zone)} for about ${minutesText(length)}`
}

/** A bar's height as a share (0 to 1) of the chart: square-root scale, so light rain still shows. */
export function barShare(mmh: number, max = CHART_MAX): number {
  if (!(mmh > 0)) return 0
  return Math.sqrt(Math.min(mmh, max) / max)
}

/** Which steps get a time label below the chart: about every half hour (or `everyMs`). */
export function labelSteps(steps: { time: string }[], everyMs = 30 * 60_000): number[] {
  const out: number[] = []
  let last = -Infinity
  steps.forEach((s, i) => {
    const t = Date.parse(s.time)
    if (t - last >= everyMs) {
      out.push(i)
      last = t
    }
  })
  return out
}

/** Where "now" falls across the steps, 0 to 1, or null when it is outside them. */
export function nowShare(steps: { time: string }[], now: Date): number | null {
  if (steps.length === 0) return null
  const first = Date.parse(steps[0].time)
  const step = steps.length > 1 ? Date.parse(steps[1].time) - first : 5 * 60_000
  const total = step * steps.length
  const share = (now.getTime() - first) / total
  return share >= 0 && share <= 1 ? share : null
}

/** "6°, wind 4 Bft SW". */
export function nowText(now: WeatherReport['now']): string | null {
  if (!now) return null
  return `${Math.round(now.temp)}°, wind ${now.windBft} Bft${now.windDir ? ` ${now.windDir}` : ''}`
}

export interface NextHourRain {
  willRain: boolean
  rainingNow: boolean
  text: string
}

/**
 * Compact forecast for the next 60 minutes, for the Weather chip beside Today's greeting:
 * "Dry next hour", "Rain in 20 min", "Rain now", "Rain until 18:15". Null without data.
 */
export function nextHourRain(rain: RainStep[], now: Date, zone?: string): NextHourRain | null {
  const steps = rainWindow(rain, now, 3_600_000)
  if (steps.length === 0) return null
  if (wet(steps[0])) {
    const dry = steps.findIndex((s) => !wet(s))
    return {
      willRain: true,
      rainingNow: true,
      text: dry === -1 ? 'Rain next hour' : `Rain until ${clock(steps[dry].time, zone)}`,
    }
  }
  const first = steps.findIndex(wet)
  if (first === -1) return { willRain: false, rainingNow: false, text: 'Dry next hour' }
  const diffMin = Math.max(5, Math.round((at(steps[first]) - now.getTime()) / 300_000) * 5)
  return {
    willRain: true,
    rainingNow: false,
    text: diffMin <= 55 ? `Rain in ${diffMin} min` : `Rain at ${clock(steps[first].time, zone)}`,
  }
}

/** The Weather chip's words: the next hour's rain, else why there's none to show, else the place. */
export function chipText(
  rain: NextHourRain | null,
  hasReport: boolean,
  status: string,
  placeName: string,
): string {
  if (rain) return rain.text
  if (status === 'offline') return 'Offline'
  if (hasReport || status === 'failed') return placeName
  return 'Checking rain…'
}

/** Current temperature in °C (from `report.now`, falling back to the nearest hour). */
export function currentTemp(report: WeatherReport | null, now: Date): number | null {
  if (!report) return null
  if (report.now && Number.isFinite(report.now.temp)) return Math.round(report.now.temp)
  const upcoming = nextHours(report.hours, now)
  const t = upcoming[0]?.temp
  return typeof t === 'number' && Number.isFinite(t) ? Math.round(t) : null
}

/** The next 24 hours, from the hour under way now. */
export function nextHours(hours: HourStep[], now: Date): HourStep[] {
  const t = now.getTime() - 3_600_000
  return hours.filter((h) => Date.parse(h.time) > t).slice(0, 24)
}

/** Parses a weather answer, or null when it isn't one. */
export function readReport(value: unknown): WeatherReport | null {
  const v = value as Partial<WeatherReport> | null
  if (!v || typeof v !== 'object') return null
  if (v.source !== 'buienradar' && v.source !== 'open-meteo') return null
  if (!Array.isArray(v.rain) || !Array.isArray(v.hours)) return null
  return {
    source: v.source,
    attribution: typeof v.attribution === 'string' ? v.attribution : '',
    now: v.now && typeof v.now.temp === 'number' ? v.now : null,
    rain: v.rain.filter((s) => s && typeof s.time === 'string' && typeof s.mmh === 'number'),
    hours: v.hours.filter((h) => h && typeof h.time === 'string'),
  }
}

// ---------- Where ----------

export interface Place {
  name: string
  lat: number
  lon: number
}

export const PLACE_KEY = 'kuteos.weather.place'
export const REPORT_KEY = 'kuteos.weather.last'

const round2 = (n: number) => Math.round(n * 100) / 100

export function readPlace(raw: string | null): Place | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<Place>
    if (typeof p.name !== 'string' || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null
    return { name: p.name, lat: round2(p.lat), lon: round2(p.lon) }
  } catch {
    return null
  }
}

/** The place chosen on this device. It stays on the device, never on the server. */
export function loadPlace(storage: Pick<Storage, 'getItem'> | null = safeStorage()): Place | null {
  try {
    return readPlace(storage?.getItem(PLACE_KEY) ?? null)
  } catch {
    return null
  }
}

export function savePlace(place: Place | null, storage: Pick<Storage, 'setItem' | 'removeItem'> | null = safeStorage()): void {
  try {
    if (!storage) return
    if (place) storage.setItem(PLACE_KEY, JSON.stringify({ name: place.name, lat: round2(place.lat), lon: round2(place.lon) }))
    else storage.removeItem(PLACE_KEY)
  } catch {
    // Private mode or full storage: the place lasts this session only.
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Open-Meteo's free geocoding search; nothing but the typed name is sent. */
export function geocodeUrl(name: string): string {
  const q = new URLSearchParams({ name: name.trim(), count: '5', language: 'en', format: 'json' })
  return `https://geocoding-api.open-meteo.com/v1/search?${q}`
}

/** Places from a geocoding answer, named "Utrecht, Utrecht, Netherlands" without repeats. */
export function readPlaces(json: unknown): Place[] {
  const results = (json as { results?: unknown[] } | null)?.results
  if (!Array.isArray(results)) return []
  const out: Place[] = []
  for (const r of results as Record<string, unknown>[]) {
    if (typeof r?.name !== 'string' || typeof r.latitude !== 'number' || typeof r.longitude !== 'number') continue
    const parts = [r.name, r.admin1, r.country].filter((p): p is string => typeof p === 'string' && p.length > 0)
    const name = parts.filter((p, i) => parts.indexOf(p) === i).join(', ')
    out.push({ name, lat: round2(r.latitude), lon: round2(r.longitude) })
  }
  return out
}
