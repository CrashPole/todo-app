import { describe, expect, it } from 'vitest'
import {
  chipText,
  barShare,
  currentTemp,
  geocodeUrl,
  intensity,
  labelSteps,
  loadPlace,
  nextHourRain,
  nextHours,
  nowShare,
  nowText,
  PLACE_KEY,
  rainSentence,
  rainWindow,
  readPlace,
  readPlaces,
  readReport,
  savePlace,
  type RainStep,
} from '../src/lib/weather.ts'

const Z = 'Europe/Amsterdam'
// 16:02 in Amsterdam.
const NOW = new Date('2026-12-12T15:02:00Z')
const START = Date.parse('2026-12-12T15:00:00Z')

/** Five-minute steps from 16:00 Amsterdam time. */
function steps(values: number[], start = START, every = 5): RainStep[] {
  return values.map((mmh, i) => ({ time: new Date(start + i * every * 60_000).toISOString(), mmh }))
}

const dry = (n: number) => Array<number>(n).fill(0)

describe('intensity', () => {
  it('uses dry < 0.1, light < 1, moderate < 5, heavy from 5', () => {
    expect(intensity(0)).toBe('dry')
    expect(intensity(0.05)).toBe('dry')
    expect(intensity(0.1)).toBe('light')
    expect(intensity(0.99)).toBe('light')
    expect(intensity(1)).toBe('moderate')
    expect(intensity(4.9)).toBe('moderate')
    expect(intensity(5)).toBe('heavy')
  })
})

describe('rainSentence', () => {
  it('says dry for two hours when nothing falls', () => {
    expect(rainSentence(steps(dry(24)), NOW, Z)).toBe('Dry for the next two hours')
  })

  it('gives the start and length of a coming shower, by its heaviest part', () => {
    // 16:25 to 16:45 wet.
    const v = [...dry(5), 0.3, 0.5, 0.2, 0.4, ...dry(15)]
    expect(rainSentence(steps(v), NOW, Z)).toBe('Light rain from 16:25 for about 20 minutes')
    const heavy = [...dry(5), 0.3, 6, 2, ...dry(16)]
    expect(rainSentence(steps(heavy), NOW, Z)).toBe('Heavy rain from 16:25 for about 15 minutes')
  })

  it('says "dry until" when the rain starts and lasts past the window', () => {
    const v = [...dry(18), ...Array(6).fill(1.5)]
    expect(rainSentence(steps(v), NOW, Z)).toBe('Dry until 17:30')
  })

  it('says when it stops if it rains now', () => {
    const v = [2, 2, 1, 0.5, 0.3, 0.2, 0.1, 0.1, 0.2, 0.1, 0, ...dry(13)]
    expect(rainSentence(steps(v), NOW, Z)).toBe('Rain now, dry from 16:50')
    expect(rainSentence(steps(Array(24).fill(3)), NOW, Z)).toBe('Rain for the next two hours')
  })

  it('reads longer spells in hours', () => {
    const v = [...dry(2), ...Array(15).fill(0.5), ...dry(7)]
    expect(rainSentence(steps(v), NOW, Z)).toBe('Light rain from 16:10 for about 1 hour 15 minutes')
  })

  it('ignores steps already over and has nothing to say without data', () => {
    // Rain from 15:00 to 15:55 is the past.
    const past = steps([...Array(12).fill(4), ...dry(24)], START - 3_600_000)
    expect(rainSentence(past, NOW, Z)).toBe('Dry for the next two hours')
    expect(rainSentence([], NOW, Z)).toBeNull()
    expect(rainSentence(steps(dry(5), START - 5 * 3_600_000), NOW, Z)).toBeNull()
  })

  it('works on Open-Meteo quarter hours too', () => {
    const v = [0, 0, 0.8, 0, 0, 0, 0, 0, 0]
    expect(rainSentence(steps(v, START, 15), NOW, Z)).toBe('Light rain from 16:30 for about 15 minutes')
  })
})

describe('nextHourRain and currentTemp', () => {
  it('summarises rain within the next hour for the Today greeting chip', () => {
    expect(nextHourRain(steps(dry(24)), NOW, Z)).toEqual({
      willRain: false,
      rainingNow: false,
      text: 'Dry next hour',
    })
    // Dry for the first hour, rain starts after 75 min: still dry next hour!
    expect(nextHourRain(steps([...dry(15), 2, 2]), NOW, Z)?.willRain).toBe(false)
    // Rain starts at +25 min (16:25 from 16:02 = 23 min -> rounds to 25 min).
    expect(nextHourRain(steps([...dry(5), 0.6, 0.8, ...dry(17)]), NOW, Z)).toEqual({
      willRain: true,
      rainingNow: false,
      text: 'Rain in 25 min',
    })
    // Raining right now, clears at 16:20.
    expect(nextHourRain(steps([1.2, 0.8, 0.4, 0.2, 0, ...dry(19)]), NOW, Z)).toEqual({
      willRain: true,
      rainingNow: true,
      text: 'Rain until 16:20',
    })
    // Raining all hour.
    expect(nextHourRain(steps(Array(12).fill(1.5)), NOW, Z)).toEqual({
      willRain: true,
      rainingNow: true,
      text: 'Rain next hour',
    })
  })

  it('reads current temperature from now or nearest hour', () => {
    expect(
      currentTemp({ source: 'buienradar', attribution: '', now: { temp: 10.6, windBft: 2, windDir: 'W' }, rain: [], hours: [] }, NOW),
    ).toBe(11)
    expect(
      currentTemp(
        {
          source: 'open-meteo',
          attribution: '',
          now: null,
          rain: [],
          hours: [{ time: new Date(START).toISOString(), temp: 8.2, mm: 0, prob: 0 }],
        },
        NOW,
      ),
    ).toBe(8)
  })
})

describe('the chart', () => {
  it('keeps the step under way now and two hours ahead', () => {
    const w = rainWindow(steps(dry(30), START - 10 * 60_000), NOW)
    expect(w[0].time).toBe('2026-12-12T15:00:00.000Z')
    expect(w).toHaveLength(24)
  })

  it('scales bars by square root, capped at 10 mm/h', () => {
    expect(barShare(0)).toBe(0)
    expect(barShare(-1)).toBe(0)
    expect(barShare(10)).toBe(1)
    expect(barShare(40)).toBe(1)
    expect(barShare(2.5)).toBeCloseTo(0.5)
  })

  it('labels about every half hour and places now', () => {
    const s = steps(dry(24))
    expect(labelSteps(s)).toEqual([0, 6, 12, 18])
    expect(nowShare(s, NOW)).toBeCloseTo(2 / 120)
    expect(nowShare(s, new Date('2026-12-12T20:00:00Z'))).toBeNull()
    expect(nowShare([], NOW)).toBeNull()
  })

  it('writes temperature and wind plainly', () => {
    expect(nowText({ temp: 6.4, windBft: 4, windDir: 'SW' })).toBe('6°, wind 4 Bft SW')
    expect(nowText({ temp: -0.4, windBft: 0, windDir: '' })).toBe('0°, wind 0 Bft')
    expect(nowText(null)).toBeNull()
  })

  it('takes the next 24 hours from the hour under way', () => {
    const hours = Array.from({ length: 30 }, (_, i) => ({
      time: new Date(START - 3 * 3_600_000 + i * 3_600_000).toISOString(),
      temp: i,
      mm: 0,
      prob: 0,
    }))
    const next = nextHours(hours, NOW)
    expect(next[0].time).toBe('2026-12-12T15:00:00.000Z')
    expect(next).toHaveLength(24)
  })
})

describe('readReport', () => {
  it('accepts the function answer and refuses anything else', () => {
    const ok = readReport({ source: 'buienradar', attribution: 'a', now: null, rain: [{ time: 't', mmh: 0 }, null], hours: [] })
    expect(ok?.rain).toHaveLength(1)
    expect(readReport({ error: 'x' })).toBeNull()
    expect(readReport(null)).toBeNull()
    expect(readReport({ source: 'other', rain: [], hours: [] })).toBeNull()
  })
})

describe('the place', () => {
  it('is kept per device, rounded, and survives bad storage', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
    savePlace({ name: 'Utrecht', lat: 52.0907, lon: 5.1214 }, storage)
    expect(JSON.parse(store.get(PLACE_KEY)!)).toEqual({ name: 'Utrecht', lat: 52.09, lon: 5.12 })
    expect(loadPlace(storage)).toEqual({ name: 'Utrecht', lat: 52.09, lon: 5.12 })
    savePlace(null, storage)
    expect(loadPlace(storage)).toBeNull()
    expect(readPlace('{bad')).toBeNull()
    expect(readPlace(JSON.stringify({ name: 'x', lat: 200, lon: 0 }))).toBeNull()
    const broken = { getItem: () => { throw new Error('denied') } }
    expect(loadPlace(broken)).toBeNull()
  })

  it('searches Open-Meteo by name and reads its answer', () => {
    expect(geocodeUrl(' Den Haag ')).toBe(
      'https://geocoding-api.open-meteo.com/v1/search?name=Den+Haag&count=5&language=en&format=json',
    )
    const places = readPlaces({
      results: [
        { name: 'Utrecht', admin1: 'Utrecht', country: 'Netherlands', latitude: 52.09083, longitude: 5.12222 },
        { name: 'Gent', country: 'Belgium', latitude: 51.05, longitude: 3.71667 },
        { name: 'Broken' },
      ],
    })
    expect(places).toEqual([
      { name: 'Utrecht, Netherlands', lat: 52.09, lon: 5.12 },
      { name: 'Gent, Belgium', lat: 51.05, lon: 3.72 },
    ])
    expect(readPlaces({})).toEqual([])
  })
})

describe('the Weather chip on Today', () => {
  const dry = { willRain: false, rainingNow: false, text: 'Dry next hour' }
  it('says the rain when there is a forecast', () => {
    expect(chipText(dry, true, 'ok', 'Utrecht')).toBe('Dry next hour')
  })
  it('names the place once a report is in, even with no rain steps left', () => {
    expect(chipText(null, true, 'ok', 'Utrecht')).toBe('Utrecht')
    expect(chipText(null, false, 'failed', 'Utrecht')).toBe('Utrecht')
  })
  it('says it is offline, or still checking before any report', () => {
    expect(chipText(null, true, 'offline', 'Utrecht')).toBe('Offline')
    expect(chipText(null, false, 'loading', 'Utrecht')).toBe('Checking rain…')
  })
})
