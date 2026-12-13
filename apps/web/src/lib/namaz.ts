// Prayer times (namaz vakitleri) and the qibla, worked out on this device for a place.
// Nothing is sent anywhere. The method follows Diyanet İşleri Başkanlığı: imsak at 18° and
// yatsı at 17° below the horizon, ikindi when a shadow is its own length plus its noon shadow,
// and Diyanet's temkin minutes (güneş −7, öğle +5, ikindi +4, akşam +7). From 45° north or
// south (most of Europe), as Diyanet's own tables there do, yatsı is at 16° and neither imsak
// nor yatsı goes further into the night than a share of it (18/87 and 16/87), which is what
// keeps summer nights possible. These are the fallback: the Gratitude tab shows Diyanet's own
// times when a Diyanet city is chosen.

export type VakitKey = 'imsak' | 'gunes' | 'ogle' | 'ikindi' | 'aksam' | 'yatsi'

export const VAKITLER: readonly { key: VakitKey; name: string }[] = [
  { key: 'imsak', name: 'İmsak' },
  { key: 'gunes', name: 'Güneş' },
  { key: 'ogle', name: 'Öğle' },
  { key: 'ikindi', name: 'İkindi' },
  { key: 'aksam', name: 'Akşam' },
  { key: 'yatsi', name: 'Yatsı' },
]

/** A place for prayer times: where it is and its own time zone. */
export interface NamazPlace {
  name: string
  lat: number
  lon: number
  /** IANA time zone, like Europe/Brussels. */
  tz: string
}

/** The Kaaba in Mecca. */
export const KAABA = { lat: 21.422487, lon: 39.826206 }

const FAJR_ANGLE = 18
const ISHA_ANGLE = 17
/** From this latitude on, Diyanet's European rule. */
const HIGH_LAT = 45
const HIGH_ISHA_ANGLE = 16
/** The night is shared out in 87ths far north: 18 of them before sunrise, 16 after sunset. */
const NIGHT_PARTS = 87
const RISE_SET_ANGLE = 0.833
/** Diyanet's temkin, in minutes. */
const TEMKIN: Record<VakitKey, number> = { imsak: 0, gunes: -7, ogle: 5, ikindi: 4, aksam: 7, yatsi: 0 }

const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI
const fix = (a: number, b: number) => {
  const x = a - b * Math.floor(a / b)
  return x < 0 ? x + b : x
}
const fixAngle = (a: number) => fix(a, 360)
const fixHour = (a: number) => fix(a, 24)

function julian(year: number, month: number, day: number): number {
  if (month <= 2) {
    year -= 1
    month += 12
  }
  const a = Math.floor(year / 100)
  const b = 2 - a + Math.floor(a / 4)
  return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + b - 1524.5
}

/** The sun's declination (degrees) and the equation of time (hours) at a Julian day. */
function sunPosition(jd: number): { decl: number; eqt: number } {
  const d = jd - 2451545.0
  const g = fixAngle(357.529 + 0.98560028 * d)
  const q = fixAngle(280.459 + 0.98564736 * d)
  const l = fixAngle(q + 1.915 * Math.sin(rad(g)) + 0.02 * Math.sin(rad(2 * g)))
  const e = 23.439 - 0.00000036 * d
  const ra = deg(Math.atan2(Math.cos(rad(e)) * Math.sin(rad(l)), Math.cos(rad(l)))) / 15
  const eqt = q / 15 - fixHour(ra)
  const decl = deg(Math.asin(Math.sin(rad(e)) * Math.sin(rad(l))))
  return { decl, eqt }
}

/** The UTC offset of a time zone on a date, in minutes (CET is +60). Falls back to the device. */
export function zoneOffset(date: string, tz: string): number {
  const noon = new Date(`${date}T12:00:00Z`)
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(noon)
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    const local = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'))
    return Math.round((local - noon.getTime()) / 60_000)
  } catch {
    return -noon.getTimezoneOffset()
  }
}

/** The six times for a place on a date ("YYYY-MM-DD" in the place's own calendar), as instants. */
export function prayerTimes(date: string, place: Pick<NamazPlace, 'lat' | 'lon' | 'tz'>): Record<VakitKey, Date> {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const { lat, lon } = place
  const jd = julian(y, m, d) - lon / (15 * 24)

  const midDay = (t: number) => fixHour(12 - sunPosition(jd + t).eqt)
  const sunAngleTime = (angle: number, t: number, before: boolean) => {
    const decl = sunPosition(jd + t).decl
    const noon = midDay(t)
    const cos = (-Math.sin(rad(angle)) - Math.sin(rad(decl)) * Math.sin(rad(lat))) / (Math.cos(rad(decl)) * Math.cos(rad(lat)))
    const span = deg(Math.acos(cos)) / 15
    return noon + (before ? -span : span)
  }
  const asrTime = (t: number) => {
    const decl = sunPosition(jd + t).decl
    const angle = -deg(Math.atan(1 / (1 + Math.tan(rad(Math.abs(lat - decl))))))
    return sunAngleTime(angle, t, false)
  }

  // One pass from rough guesses (in hours of the day), as the usual method does.
  const fajr = sunAngleTime(FAJR_ANGLE, 5 / 24, true)
  const sunrise = sunAngleTime(RISE_SET_ANGLE, 6 / 24, true)
  const dhuhr = midDay(12 / 24)
  const asr = asrTime(13 / 24)
  const sunset = sunAngleTime(RISE_SET_ANGLE, 18 / 24, false)
  const high = Math.abs(lat) >= HIGH_LAT
  const ishaAngle = high ? HIGH_ISHA_ANGLE : ISHA_ANGLE
  const isha = sunAngleTime(ishaAngle, 18 / 24, false)

  // Keep imsak and yatsı within their share of the night (far north in summer, the sky never
  // gets dark enough for the angles at all).
  const night = 24 - (sunset - sunrise)
  const parts = high ? NIGHT_PARTS : 60
  const safeFajr = sunrise - (FAJR_ANGLE / parts) * night
  const safeIsha = sunset + (ishaAngle / parts) * night
  const hours: Record<VakitKey, number> = {
    imsak: Number.isNaN(fajr) || sunrise - fajr > sunrise - safeFajr ? safeFajr : fajr,
    gunes: sunrise,
    ogle: dhuhr,
    ikindi: asr,
    aksam: sunset,
    yatsi: Number.isNaN(isha) || isha - sunset > safeIsha - sunset ? safeIsha : isha,
  }

  const offset = zoneOffset(date, place.tz)
  const base = Date.UTC(y, m - 1, d)
  const out = {} as Record<VakitKey, Date>
  for (const { key } of VAKITLER) {
    // Solar hours → the zone's clock, then temkin, then to the nearest minute.
    const local = hours[key] + offset / 60 - lon / 15
    const minutes = Math.round(local * 60 + TEMKIN[key])
    out[key] = new Date(base + (minutes - offset) * 60_000)
  }
  return out
}

/** The qibla: the direction of the Kaaba from a place, in degrees clockwise from north. */
export function qiblaBearing(lat: number, lon: number): number {
  const p1 = rad(lat)
  const p2 = rad(KAABA.lat)
  const dl = rad(KAABA.lon - lon)
  const b = Math.atan2(Math.sin(dl), Math.cos(p1) * Math.tan(p2) - Math.sin(p1) * Math.cos(dl))
  return fixAngle(deg(b))
}

/** Where the sun stands (degrees clockwise from north) and how high, at an instant. */
export function sunAzimuth(at: Date, lat: number, lon: number): { azimuth: number; altitude: number } {
  const jd = at.getTime() / 86_400_000 + 2440587.5
  const { decl, eqt } = sunPosition(jd)
  const utcHours = (at.getTime() / 3_600_000) % 24
  const solar = fixHour(utcHours + lon / 15 + eqt)
  const h = rad((solar - 12) * 15)
  const p = rad(lat)
  const dl = rad(decl)
  const altitude = deg(Math.asin(Math.sin(p) * Math.sin(dl) + Math.cos(p) * Math.cos(dl) * Math.cos(h)))
  const azimuth = fixAngle(deg(Math.atan2(-Math.sin(h), Math.tan(dl) * Math.cos(p) - Math.sin(p) * Math.cos(h))))
  return { azimuth, altitude }
}

/**
 * Kıble saati: the minute the sun stands in the direction of the Kaaba, so turning to the sun
 * is turning to the qibla. Null when the sun is never there while it is up that day.
 */
export function qiblaHour(date: string, place: Pick<NamazPlace, 'lat' | 'lon' | 'tz'>): Date | null {
  const times = prayerTimes(date, place)
  const qibla = qiblaBearing(place.lat, place.lon)
  // The real sunrise and sunset, without temkin.
  const from = times.gunes.getTime() + 7 * 60_000
  const to = times.aksam.getTime() - 7 * 60_000
  const diff = (t: number) => {
    const a = sunAzimuth(new Date(t), place.lat, place.lon).azimuth - qibla
    return ((a + 540) % 360) - 180
  }
  let prev = diff(from)
  for (let t = from + 60_000; t <= to; t += 60_000) {
    const cur = diff(t)
    if (prev <= 0 && cur > 0 && cur - prev < 90) {
      // Crossed this minute: take whichever side is closer.
      return new Date(Math.abs(prev) < Math.abs(cur) ? t - 60_000 : t)
    }
    prev = cur
  }
  return null
}

/** Which time comes next after an instant: today's, or tomorrow's imsak after yatsı. */
export function nextVakit(
  now: Date,
  today: Record<VakitKey, Date>,
  tomorrow: Record<VakitKey, Date>,
): { key: VakitKey; at: Date; tomorrow: boolean } {
  for (const { key } of VAKITLER) {
    if (today[key].getTime() > now.getTime()) return { key, at: today[key], tomorrow: false }
  }
  return { key: 'imsak', at: tomorrow.imsak, tomorrow: true }
}

/** A wait as "01:34:40". */
export function countdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** An instant as "14:24" on the place's own clock. */
export function clockIn(at: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(at)
  } catch {
    return at.toTimeString().slice(0, 5)
  }
}

/** Today's date ("YYYY-MM-DD") on the place's own clock. */
export function dateIn(at: Date, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  } catch {
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
  }
}

/** The day after a date. */
export function nextDay(date: string): string {
  const t = new Date(`${date}T12:00:00Z`)
  t.setUTCDate(t.getUTCDate() + 1)
  return t.toISOString().slice(0, 10)
}

const DIRECTIONS = ['Kuzey', 'Kuzeydoğu', 'Doğu', 'Güneydoğu', 'Güney', 'Güneybatı', 'Batı', 'Kuzeybatı']

/** "Güneydoğu" for 125°. */
export function directionName(bearing: number): string {
  return DIRECTIONS[Math.round(fixAngle(bearing) / 45) % 8]!
}

/** The signed turn from a heading to a bearing, in degrees: negative is to the left. */
export function turnTo(heading: number, bearing: number): number {
  return ((bearing - heading + 540) % 360) - 180
}

/**
 * Kerahat vakitleri, as Diyanet's fatwa gives them: from sunrise until about 40–50 minutes
 * after it, about 10 minutes before öğle, and from about 40–50 minutes before sunset until
 * akşam. The middle of each range is used, and the times shown are the day's own.
 */
export const KERAHAT_MINUTES = { dogus: 45, zeval: 10, batis: 45 } as const

export interface Kerahat {
  key: 'dogus' | 'zeval' | 'batis'
  name: string
  from: Date
  to: Date
}

export function kerahatVakitleri(times: Record<VakitKey, Date>): Kerahat[] {
  const min = 60_000
  return [
    { key: 'dogus', name: 'Güneş doğarken', from: times.gunes, to: new Date(times.gunes.getTime() + KERAHAT_MINUTES.dogus * min) },
    { key: 'zeval', name: 'Güneş tepedeyken', from: new Date(times.ogle.getTime() - KERAHAT_MINUTES.zeval * min), to: times.ogle },
    { key: 'batis', name: 'Güneş batarken', from: new Date(times.aksam.getTime() - KERAHAT_MINUTES.batis * min), to: times.aksam },
  ]
}

/** The kerahat time an instant falls in, if any. */
export function kerahatAt(now: Date, list: readonly Kerahat[]): Kerahat | null {
  const t = now.getTime()
  return list.find((k) => t >= k.from.getTime() && t < k.to.getTime()) ?? null
}
