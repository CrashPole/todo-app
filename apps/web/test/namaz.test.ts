import { describe, expect, it } from 'vitest'
import { clockIn, countdown, directionName, nextVakit, prayerTimes, qiblaBearing, qiblaHour, turnTo, VAKITLER } from '../src/lib/namaz.ts'
import {
  atClock,
  dayTimes,
  matchCity,
  NO_ADJUST,
  plain,
  readSettings,
  readTimes,
  sourceName,
  sourceQibla,
  timesStale,
  titleCase,
  type DiyanetTimes,
  withWeatherPlace,
  type NamazSettings,
} from '../src/lib/namazPlace.ts'

const ISTANBUL = { lat: 41.0082, lon: 28.9784, tz: 'Europe/Istanbul' }
const BRUSSELS = { lat: 50.8503, lon: 4.3517, tz: 'Europe/Brussels' }

const six = (date: string, place: typeof ISTANBUL) => {
  const t = prayerTimes(date, place)
  return VAKITLER.map(({ key }) => clockIn(t[key], place.tz)).join(' ')
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))

describe('prayer times worked out on the device', () => {
  it("match Diyanet's İstanbul table", () => {
    expect(six('2026-12-13', ISTANBUL)).toBe('06:41 08:13 13:03 15:22 17:43 19:10')
    expect(six('2026-06-21', ISTANBUL)).toBe('03:24 05:25 13:11 17:11 20:47 22:38')
  })

  it("stay within two minutes of Diyanet's Bruksel table, summer nights included", () => {
    const official: [string, string][] = [
      ['2026-01-13', '06:41 08:33 12:56 14:47 17:09 18:48'],
      ['2026-03-13', '05:11 06:55 12:57 16:04 18:50 20:20'],
      ['2026-05-21', '04:04 05:39 13:44 17:57 21:40 23:05'],
      ['2026-06-21', '03:56 05:22 13:49 18:10 22:07 23:23'],
      ['2026-07-13', '04:06 05:37 13:53 18:10 22:00 23:20'],
      ['2026-10-13', '06:12 07:55 13:34 16:24 19:03 20:33'],
      ['2026-12-13', '06:35 08:29 12:42 14:24 16:44 18:25'],
    ]
    for (const [date, times] of official) {
      const mine = six(date, BRUSSELS).split(' ')
      times.split(' ').forEach((t, i) => {
        expect(Math.abs(minutes(mine[i]!) - minutes(t)), `${date} ${VAKITLER[i]!.name}`).toBeLessThanOrEqual(2)
      })
    }
  })

  it('gives the qibla and the kıble saati', () => {
    expect(Math.round(qiblaBearing(BRUSSELS.lat, BRUSSELS.lon))).toBe(123)
    expect(Math.round(qiblaBearing(ISTANBUL.lat, ISTANBUL.lon))).toBe(152)
    // In Belgium the December sun never stands toward Mecca, as Diyanet says (00:00).
    expect(qiblaHour('2026-12-13', BRUSSELS)).toBeNull()
    const summer = qiblaHour('2026-06-21', BRUSSELS)
    expect(summer).not.toBeNull()
  })

  it('finds the next time and counts down to it', () => {
    const today = prayerTimes('2026-12-13', BRUSSELS)
    const tomorrow = prayerTimes('2026-12-14', BRUSSELS)
    const at = new Date('2026-12-13T11:50:20Z') // 12:50:20 in Brussels
    const next = nextVakit(at, today, tomorrow)
    expect(next.key).toBe('ikindi')
    expect(countdown(next.at.getTime() - at.getTime())).toBe('01:33:40')
    expect(nextVakit(new Date('2026-12-13T22:00:00Z'), today, tomorrow)).toMatchObject({ key: 'imsak', tomorrow: true })
  })

  it('names directions and turns in Turkish', () => {
    expect(directionName(125)).toBe('Güneydoğu')
    expect(directionName(0)).toBe('Kuzey')
    expect(directionName(350)).toBe('Kuzey')
    expect(turnTo(350, 10)).toBe(20)
    expect(turnTo(10, 350)).toBe(-20)
  })
})

const CITY = { id: '11915', name: 'BRUKSEL', country: 'BELCIKA', state: null, lat: 50.85, lon: 4.35, tz: 'Europe/Brussels' }
const TABLE: DiyanetTimes = {
  id: '11915',
  at: Date.parse('2026-12-13T08:00:00Z'),
  qibla: 123,
  qiblaTime: '00:00',
  today: '2026-12-13',
  days: [{ date: '2026-12-13', hicri: '4 Recep 1448', vakit: ['06:35', '08:29', '12:42', '14:24', '16:44', '18:25'] }],
}

describe("Diyanet's own times", () => {
  const settings: NamazSettings = { source: { kind: 'diyanet', city: CITY }, adjust: { ...NO_ADJUST } }

  it('are used for the days in the table, on the city clock', () => {
    const day = dayTimes('2026-12-13', settings, TABLE)!
    expect(day.official).toBe(true)
    expect(day.hicri).toBe('4 Recep 1448')
    expect(clockIn(day.times.ikindi, 'Europe/Brussels')).toBe('14:24')
    expect(day.times.ikindi.toISOString()).toBe('2026-12-13T13:24:00.000Z')
    expect(atClock('2026-06-21', '22:07', 'Europe/Brussels').toISOString()).toBe('2026-06-21T20:07:00.000Z')
  })

  it("fall back to the worked-out times past the table's end", () => {
    const day = dayTimes('2026-12-14', settings, TABLE)!
    expect(day.official).toBe(false)
    expect(clockIn(day.times.imsak, 'Europe/Brussels')).toMatch(/^06:3\d$/)
  })

  it('move by the minutes the user set', () => {
    const moved = dayTimes('2026-12-13', { ...settings, adjust: { ...NO_ADJUST, yatsi: 5, imsak: -2 } }, TABLE)!
    expect(clockIn(moved.times.yatsi, 'Europe/Brussels')).toBe('18:30')
    expect(clockIn(moved.times.imsak, 'Europe/Brussels')).toBe('06:33')
  })

  it("use Diyanet's qibla angle and the city's name", () => {
    expect(sourceQibla(settings.source!, TABLE)).toBe(123)
    expect(sourceName(settings.source!)).toBe('Bruksel, Belcika')
  })

  it('are read again for another city, after two weeks, or near the end', () => {
    const now = TABLE.at
    expect(timesStale(null, '11915', '2026-12-13', now)).toBe(true)
    expect(timesStale(TABLE, '11914', '2026-12-13', now)).toBe(true)
    const year = { ...TABLE, days: [...TABLE.days, { ...TABLE.days[0]!, date: '2027-01-12' }] }
    expect(timesStale(year, '11915', '2026-12-13', now)).toBe(false)
    expect(timesStale(year, '11915', '2027-01-05', now)).toBe(true)
    expect(timesStale(year, '11915', '2026-12-13', now + 15 * 86_400_000)).toBe(true)
  })
})

describe('saved settings', () => {
  it('drop what does not fit and clamp the adjustments', () => {
    expect(readSettings(null)).toEqual({ source: null, adjust: NO_ADJUST })
    expect(readSettings('not json')).toEqual({ source: null, adjust: NO_ADJUST })
    const s = readSettings(JSON.stringify({ source: { kind: 'diyanet', city: CITY }, adjust: { yatsi: 99, imsak: -3.4, ogle: 'x' } }))
    expect(s.source).toEqual({ kind: 'diyanet', city: CITY })
    expect(s.adjust).toEqual({ ...NO_ADJUST, yatsi: 30, imsak: -3 })
    expect(readSettings(JSON.stringify({ source: { kind: 'diyanet', city: { ...CITY, id: '../x' } } })).source).toBeNull()
    expect(readSettings(JSON.stringify({ source: { kind: 'konum', place: { name: 'Gent', lat: 51.05, lon: 3.72, tz: 'Europe/Brussels' } } })).source).toEqual({
      kind: 'konum',
      place: { name: 'Gent', lat: 51.05, lon: 3.72, tz: 'Europe/Brussels' },
    })
    expect(readTimes({ ...TABLE, days: [{ date: 'x' }] })).toBeNull()
    expect(readTimes(TABLE)).toEqual(TABLE)
  })
})

describe('with no place chosen', () => {
  it("starts from the weather's place, worked out on the device", () => {
    const none = readSettings(null)
    expect(withWeatherPlace(none, null)).toBe(none)
    const s = withWeatherPlace(none, { name: 'Current location', lat: 50.85, lon: 4.35 })
    expect(s.source).toMatchObject({ kind: 'konum', place: { name: 'Konumum', lat: 50.85, lon: 4.35 } })
    const chosen: NamazSettings = { source: { kind: 'diyanet', city: CITY }, adjust: { ...NO_ADJUST } }
    expect(withWeatherPlace(chosen, { name: 'Gent', lat: 51, lon: 3.7 })).toBe(chosen)
  })
})

describe("Diyanet's capital names", () => {
  it('are shown in ordinary case and matched to map results', () => {
    expect(titleCase('BRUKSEL')).toBe('Bruksel')
    expect(titleCase('İSTANBUL')).toBe('İstanbul')
    expect(titleCase('LIEGE')).toBe('Liege')
    expect(titleCase('BADEN WURTTEMBERG')).toBe('Baden Wurttemberg')
    expect(titleCase('Gent')).toBe('Gent')
    expect(titleCase('ABD')).toBe('ABD')
    expect(plain('Belçika')).toBe(plain('BELCIKA'))
    expect(plain('Türkiye')).toBe(plain('TÜRKİYE'))
    const results = [
      { name: 'Brüksel', lat: 1, lon: 1, tz: 'America/New_York', country: 'Amerika Birleşik Devletleri', admin: '' },
      { name: 'Brüksel', lat: 50.85, lon: 4.35, tz: 'Europe/Brussels', country: 'Belçika', admin: 'Brüksel' },
    ]
    expect(matchCity(results, { name: 'BRUKSEL', country: 'BELCIKA', state: null })?.tz).toBe('Europe/Brussels')
    expect(matchCity(results, { name: 'BRUKSEL', country: 'ALMANYA', state: null })).toBeNull()
  })
})
