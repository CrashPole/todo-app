import { describe, expect, it } from 'vitest'
import {
  addDays,
  dayMonth,
  DINI_GUNLER,
  diniGunlerIcs,
  hicriFor,
  hicriText,
  longDate,
  ramazanFor,
  shortDate,
  untilText,
  upcoming,
} from '../src/lib/diniGunler.ts'

describe('the Diyanet table', () => {
  it('is in date order, with every bayram day', () => {
    const dates = DINI_GUNLER.map((d) => d.date)
    expect([...dates].sort()).toEqual(dates)
    expect(DINI_GUNLER.filter((d) => d.key === 'ramazanBayrami')).toHaveLength(12)
    expect(DINI_GUNLER.filter((d) => d.key === 'kurbanBayrami')).toHaveLength(16)
  })

  it('names the days in Turkish, as on the screenshot', () => {
    const next = upcoming('2026-12-13').slice(0, 4)
    expect(next.map((d) => [d.date, d.name, hicriText(d.hicri)])).toEqual([
      ['2027-01-04', 'Miraç Kandili', '26 Recep 1448'],
      ['2027-01-22', 'Berat Kandili', '14 Şaban 1448'],
      ['2027-02-08', 'Ramazan Başlangıcı', '1 Ramazan 1448'],
      ['2027-03-05', 'Kadir Gecesi', '26 Ramazan 1448'],
    ])
    expect(DINI_GUNLER.find((d) => d.date === '2027-05-17')?.name).toBe('Kurban Bayramı (2. gün)')
    expect(DINI_GUNLER.find((d) => d.date === '2027-03-11')?.name).toBe('Ramazan Bayramı (3. gün)')
  })

  it('keeps each Hijri month whole: the day numbers agree with the dates', () => {
    const starts = new Map<string, string>()
    for (const d of DINI_GUNLER) {
      const key = `${d.hicri[2]}-${d.hicri[1]}`
      const start = addDays(d.date, 1 - d.hicri[0])
      expect(starts.get(key) ?? start, `${d.date} ${d.name}`).toBe(start)
      starts.set(key, start)
    }
  })
})

describe('dates in Turkish', () => {
  it('writes them like Diyanet does', () => {
    expect(longDate('2027-01-04')).toBe('04 Ocak 2027, Pazartesi')
    expect(shortDate('2026-12-13')).toBe('13 Aralık Pazar')
    expect(dayMonth('2027-02-08')).toBe('8 Şubat')
  })

  it('counts the wait in months and days', () => {
    expect(untilText('2026-12-13', '2027-01-04')).toBe('22 gün')
    expect(untilText('2026-12-13', '2027-01-22')).toBe('1 ay 9 gün')
    expect(untilText('2026-12-13', '2027-02-08')).toBe('1 ay 26 gün')
    expect(untilText('2026-12-13', '2027-01-13')).toBe('1 ay')
    expect(untilText('2026-12-13', '2026-12-14')).toBe('Yarın')
    expect(untilText('2026-12-13', '2026-12-13')).toBe('Bugün')
    expect(untilText('2027-01-31', '2027-03-01')).toBe('1 ay 1 gün')
  })
})

describe('the Hijri date of any day', () => {
  it("matches Diyanet's yearly table", () => {
    // Rows of Diyanet's Bruksel table for 2026.
    expect(hicriFor('2026-01-01')).toEqual([12, 7, 1447])
    expect(hicriFor('2026-12-13')).toEqual([4, 7, 1448])
    expect(hicriFor('2026-12-31')).toEqual([22, 7, 1448])
    expect(hicriFor('2027-01-12')).toEqual([4, 8, 1448])
    // Diyanet began Ramadan 1447 a day after Umm al-Qura.
    expect(hicriFor('2026-02-18')).toEqual([30, 8, 1447])
    expect(hicriFor('2026-02-19')).toEqual([1, 9, 1447])
    expect(hicriFor('2026-03-19')).toEqual([29, 9, 1447])
    expect(hicriFor('2026-03-20')).toEqual([1, 10, 1447])
  })

  it('knows the Ramadan countdown and the day of Ramadan', () => {
    expect(ramazanFor('2026-12-13')).toEqual({ start: '2027-02-08', day: null })
    expect(ramazanFor('2027-02-08')).toEqual({ start: '2027-02-08', day: 1 })
    expect(ramazanFor('2027-03-08')).toEqual({ start: '2027-02-08', day: 29 })
    expect(ramazanFor('2027-03-09')).toEqual({ start: '2028-01-28', day: null })
    expect(ramazanFor('2030-01-01')).toBeNull()
  })
})

describe('the calendar file', () => {
  const ics = diniGunlerIcs()
  const lines = ics.split('\r\n')

  it('is a valid iCalendar file with one whole-day event per row', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(DINI_GUNLER.length)
    expect(ics).toContain('DTSTART;VALUE=DATE:20270208\r\nDTEND;VALUE=DATE:20270209\r\nSUMMARY:Ramazan Başlangıcı')
    expect(ics).not.toMatch(/[^\r]\n/)
  })

  it('gives every event its own lasting id, so a subscription updates in place', () => {
    const uids = lines.filter((l) => l.startsWith('UID:'))
    expect(new Set(uids).size).toBe(DINI_GUNLER.length)
    expect(diniGunlerIcs()).toBe(ics)
  })

  it('folds long lines at 75 bytes', () => {
    const enc = new TextEncoder()
    for (const line of lines) expect(enc.encode(line).length).toBeLessThanOrEqual(75)
  })
})
