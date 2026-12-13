// Dini günler: Diyanet İşleri Başkanlığı's official religious days for 2026–2029, as published
// on vakithesaplama.diyanet.gov.tr (Dini Günler, 2026 to 2029). The Hijri date is Diyanet's.
// Also the Hijri date of any day (Diyanet's month starts where known, else Umm al-Qura), the
// "1 ay 26 gün" wording, and the calendar file (dini-gunler.ics) built from the same table.

export type DiniGunKey =
  | 'ucAylar'
  | 'regaib'
  | 'mirac'
  | 'berat'
  | 'ramazan'
  | 'kadir'
  | 'ramazanArefe'
  | 'ramazanBayrami'
  | 'kurbanArefe'
  | 'kurbanBayrami'
  | 'hicriYilbasi'
  | 'asure'
  | 'mevlid'

export interface DiniGun {
  /** YYYY-MM-DD */
  date: string
  key: DiniGunKey
  name: string
  /** Hijri day, month (1–12) and year. */
  hicri: [number, number, number]
}

const NAMES: Record<DiniGunKey, string> = {
  ucAylar: 'Üç Ayların Başlangıcı',
  regaib: 'Regaib Kandili',
  mirac: 'Miraç Kandili',
  berat: 'Berat Kandili',
  ramazan: 'Ramazan Başlangıcı',
  kadir: 'Kadir Gecesi',
  ramazanArefe: 'Ramazan Bayramı Arifesi',
  ramazanBayrami: 'Ramazan Bayramı',
  kurbanArefe: 'Kurban Bayramı Arifesi',
  kurbanBayrami: 'Kurban Bayramı',
  hicriYilbasi: 'Hicri Yılbaşı',
  asure: 'Aşure Günü',
  mevlid: 'Mevlid Kandili',
}

export const HICRI_AYLAR = [
  'Muharrem',
  'Safer',
  'Rebiülevvel',
  'Rebiülahir',
  'Cemaziyelevvel',
  'Cemaziyelahir',
  'Recep',
  'Şaban',
  'Ramazan',
  'Şevval',
  'Zilkade',
  'Zilhicce',
] as const

// date, key, Hijri day, month, year. Bayram days carry their day number in the name.
type Row = [string, DiniGunKey, number, number, number]
const ROWS: Row[] = [
  ['2026-01-15', 'mirac', 26, 7, 1447],
  ['2026-02-02', 'berat', 14, 8, 1447],
  ['2026-02-19', 'ramazan', 1, 9, 1447],
  ['2026-03-16', 'kadir', 26, 9, 1447],
  ['2026-03-19', 'ramazanArefe', 29, 9, 1447],
  ['2026-03-20', 'ramazanBayrami', 1, 10, 1447],
  ['2026-03-21', 'ramazanBayrami', 2, 10, 1447],
  ['2026-03-22', 'ramazanBayrami', 3, 10, 1447],
  ['2026-05-26', 'kurbanArefe', 9, 12, 1447],
  ['2026-05-27', 'kurbanBayrami', 10, 12, 1447],
  ['2026-05-28', 'kurbanBayrami', 11, 12, 1447],
  ['2026-05-29', 'kurbanBayrami', 12, 12, 1447],
  ['2026-05-30', 'kurbanBayrami', 13, 12, 1447],
  ['2026-06-16', 'hicriYilbasi', 1, 1, 1448],
  ['2026-06-25', 'asure', 10, 1, 1448],
  ['2026-08-24', 'mevlid', 11, 3, 1448],
  ['2026-12-10', 'ucAylar', 1, 7, 1448],
  ['2026-12-10', 'regaib', 1, 7, 1448],
  ['2027-01-04', 'mirac', 26, 7, 1448],
  ['2027-01-22', 'berat', 14, 8, 1448],
  ['2027-02-08', 'ramazan', 1, 9, 1448],
  ['2027-03-05', 'kadir', 26, 9, 1448],
  ['2027-03-08', 'ramazanArefe', 29, 9, 1448],
  ['2027-03-09', 'ramazanBayrami', 1, 10, 1448],
  ['2027-03-10', 'ramazanBayrami', 2, 10, 1448],
  ['2027-03-11', 'ramazanBayrami', 3, 10, 1448],
  ['2027-05-15', 'kurbanArefe', 9, 12, 1448],
  ['2027-05-16', 'kurbanBayrami', 10, 12, 1448],
  ['2027-05-17', 'kurbanBayrami', 11, 12, 1448],
  ['2027-05-18', 'kurbanBayrami', 12, 12, 1448],
  ['2027-05-19', 'kurbanBayrami', 13, 12, 1448],
  ['2027-06-06', 'hicriYilbasi', 1, 1, 1449],
  ['2027-06-15', 'asure', 10, 1, 1449],
  ['2027-08-13', 'mevlid', 11, 3, 1449],
  ['2027-11-29', 'ucAylar', 1, 7, 1449],
  ['2027-12-02', 'regaib', 4, 7, 1449],
  ['2027-12-24', 'mirac', 26, 7, 1449],
  ['2028-01-11', 'berat', 14, 8, 1449],
  ['2028-01-28', 'ramazan', 1, 9, 1449],
  ['2028-02-22', 'kadir', 26, 9, 1449],
  ['2028-02-25', 'ramazanArefe', 29, 9, 1449],
  ['2028-02-26', 'ramazanBayrami', 1, 10, 1449],
  ['2028-02-27', 'ramazanBayrami', 2, 10, 1449],
  ['2028-02-28', 'ramazanBayrami', 3, 10, 1449],
  ['2028-05-04', 'kurbanArefe', 9, 12, 1449],
  ['2028-05-05', 'kurbanBayrami', 10, 12, 1449],
  ['2028-05-06', 'kurbanBayrami', 11, 12, 1449],
  ['2028-05-07', 'kurbanBayrami', 12, 12, 1449],
  ['2028-05-08', 'kurbanBayrami', 13, 12, 1449],
  ['2028-05-25', 'hicriYilbasi', 1, 1, 1450],
  ['2028-06-03', 'asure', 10, 1, 1450],
  ['2028-08-02', 'mevlid', 11, 3, 1450],
  ['2028-11-18', 'ucAylar', 1, 7, 1450],
  ['2028-11-23', 'regaib', 6, 7, 1450],
  ['2028-12-13', 'mirac', 26, 7, 1450],
  ['2028-12-30', 'berat', 14, 8, 1450],
  ['2029-01-16', 'ramazan', 1, 9, 1450],
  ['2029-02-10', 'kadir', 26, 9, 1450],
  ['2029-02-13', 'ramazanArefe', 29, 9, 1450],
  ['2029-02-14', 'ramazanBayrami', 1, 10, 1450],
  ['2029-02-15', 'ramazanBayrami', 2, 10, 1450],
  ['2029-02-16', 'ramazanBayrami', 3, 10, 1450],
  ['2029-04-23', 'kurbanArefe', 9, 12, 1450],
  ['2029-04-24', 'kurbanBayrami', 10, 12, 1450],
  ['2029-04-25', 'kurbanBayrami', 11, 12, 1450],
  ['2029-04-26', 'kurbanBayrami', 12, 12, 1450],
  ['2029-04-27', 'kurbanBayrami', 13, 12, 1450],
  ['2029-05-14', 'hicriYilbasi', 1, 1, 1451],
  ['2029-05-23', 'asure', 10, 1, 1451],
  ['2029-07-23', 'mevlid', 11, 3, 1451],
  ['2029-11-07', 'ucAylar', 1, 7, 1451],
  ['2029-11-08', 'regaib', 2, 7, 1451],
  ['2029-12-02', 'mirac', 26, 7, 1451],
  ['2029-12-20', 'berat', 14, 8, 1451],
]

/** The last day the table covers. */
export const TABLE_END = '2029-12-31'

function nameOf([, key, day, month]: Row): string {
  if (key === 'ramazanBayrami') return `${NAMES[key]} (${day}. gün)`
  if (key === 'kurbanBayrami') return `${NAMES[key]} (${day - 9}. gün)`
  return NAMES[key]
}

export const DINI_GUNLER: readonly DiniGun[] = ROWS.map((r) => ({
  date: r[0],
  key: r[1],
  name: nameOf(r),
  hicri: [r[2], r[3], r[4]],
}))

/** The religious days from a date on (that day included). */
export function upcoming(from: string, days: readonly DiniGun[] = DINI_GUNLER): DiniGun[] {
  return days.filter((d) => d.date >= from)
}

/** "26 Recep 1448" */
export function hicriText([day, month, year]: readonly [number, number, number]): string {
  return `${day} ${HICRI_AYLAR[month - 1]} ${year}`
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000)
const fromDayNumber = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)
export const addDays = (date: string, n: number) => fromDayNumber(dayNumber(date) + n)
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from)

/** The wait from one date to a later one in months and days: "1 ay 26 gün", "22 gün", "Bugün". */
export function untilText(from: string, to: string): string {
  const total = daysBetween(from, to)
  if (total <= 0) return 'Bugün'
  if (total === 1) return 'Yarın'
  const [fy, fm, fd] = from.split('-').map(Number) as [number, number, number]
  let months = 0
  for (;;) {
    const next = monthsLater(fy, fm, fd, months + 1)
    if (next > to) break
    months += 1
  }
  const days = daysBetween(monthsLater(fy, fm, fd, months), to)
  const parts = [months ? `${months} ay` : '', days ? `${days} gün` : ''].filter(Boolean)
  return parts.join(' ')
}

/** The same day some months later, kept within that month (31 Jan + 1 → 28 Feb). */
function monthsLater(y: number, m: number, d: number, add: number): string {
  const total = y * 12 + (m - 1) + add
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
const GUNLER = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi']

const weekday = (date: string) => GUNLER[new Date(`${date}T12:00:00Z`).getUTCDay()]!

/** "04 Ocak 2027, Pazartesi" */
export function longDate(date: string): string {
  const [y, m, d] = date.split('-')
  return `${d} ${AYLAR[Number(m) - 1]} ${y}, ${weekday(date)}`
}

/** "13 Aralık Pazar" */
export function shortDate(date: string): string {
  const [, m, d] = date.split('-')
  return `${Number(d)} ${AYLAR[Number(m) - 1]} ${weekday(date)}`
}

/** "8 Şubat" */
export function dayMonth(date: string): string {
  const [, m, d] = date.split('-')
  return `${Number(d)} ${AYLAR[Number(m) - 1]}`
}

// ---------------------------------------------------------------------------
// The Hijri date of any day
// ---------------------------------------------------------------------------

type Hicri = [number, number, number]

function umalqura(date: string): Hicri | null {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).formatToParts(new Date(`${date}T12:00:00Z`))
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
    const out: Hicri = [get('day'), get('month'), get('year')]
    return out.every((n) => Number.isFinite(n) && n > 0) ? out : null
  } catch {
    return null
  }
}

/** Diyanet's own month starts, from the table: "1448-9" → "2027-02-08". */
const DIYANET_STARTS = new Map<string, string>(
  DINI_GUNLER.map((d) => [`${d.hicri[2]}-${d.hicri[1]}`, addDays(d.date, 1 - d.hicri[0])]),
)

/**
 * The Hijri date of a day: Diyanet's month start where the table knows it, else Umm al-Qura,
 * which agrees with Diyanet most months and is a day apart in some.
 */
export function hicriFor(date: string): Hicri | null {
  // Every month start from about two months back, Diyanet's replacing Umm al-Qura's.
  const starts = new Map<string, string>()
  for (let i = -62; i <= 0; i++) {
    const day = addDays(date, i)
    const h = umalqura(day)
    if (h && h[0] === 1) starts.set(`${h[2]}-${h[1]}`, day)
  }
  for (const key of [...starts.keys()]) {
    const official = DIYANET_STARTS.get(key)
    if (official) starts.set(key, official)
  }
  // Diyanet may start a month a day before Umm al-Qura does.
  const ahead = umalqura(addDays(date, 1))
  if (ahead) {
    const key = `${ahead[2]}-${ahead[1]}`
    const official = DIYANET_STARTS.get(key)
    if (official) starts.set(key, official)
  }
  let best: [string, string] | null = null
  for (const [key, start] of starts) {
    if (start <= date && (!best || start > best[1])) best = [key, start]
  }
  if (!best) return umalqura(date)
  const [year, month] = best[0].split('-').map(Number) as [number, number]
  return [daysBetween(best[1], date) + 1, month, year]
}

/** The Ramadan of a date: the days until it starts, or which day of it this is. */
export function ramazanFor(date: string): { start: string; day: number | null } | null {
  for (const d of DINI_GUNLER) {
    if (d.key !== 'ramazan') continue
    const end = DINI_GUNLER.find((e) => e.key === 'ramazanBayrami' && e.date > d.date)?.date
    if (end && date >= d.date && date < end) return { start: d.date, day: daysBetween(d.date, date) + 1 }
    if (d.date > date) return { start: d.date, day: null }
  }
  return null
}

// ---------------------------------------------------------------------------
// The calendar file
// ---------------------------------------------------------------------------

/** Where the calendar file is served, next to the app. */
export const ICS_FILE = 'dini-gunler.ics'

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')

/** Folds a line to 75 octets, as calendar files want. */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 75) return line
  const out: string[] = []
  let current = ''
  let size = 0
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current)
      current = ''
      size = 0
    }
    current += ch
    size += n
  }
  out.push(current)
  return out.join('\r\n ')
}

/** The religious days as an iCalendar file: whole-day events, one per row. */
export function diniGunlerIcs(days: readonly DiniGun[] = DINI_GUNLER): string {
  const stamp = '20261213T000000Z'
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Kuteos//Dini Gunler//TR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Dini Günler',
    'X-WR-CALDESC:Diyanet İşleri Başkanlığı dini günler takvimi',
    'REFRESH-INTERVAL;VALUE=DURATION:P1W',
    'X-PUBLISHED-TTL:P1W',
  ]
  for (const d of days) {
    const start = d.date.replace(/-/g, '')
    const end = addDays(d.date, 1).replace(/-/g, '')
    lines.push(
      'BEGIN:VEVENT',
      `UID:${start}-${d.key}-${d.hicri[0]}@kuteos.com`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsText(d.name)}`,
      `DESCRIPTION:${icsText(`${hicriText(d.hicri)} · Diyanet İşleri Başkanlığı`)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
