import assert from 'node:assert/strict'
import {
  ATTRIBUTION,
  beaufort,
  buienradarMmh,
  compass,
  type Fetch,
  fetchWeather,
  inBenelux,
  openMeteoRain,
  parseRaintext,
  readPoint,
  WeatherCache,
} from '../weather.ts'

// 16:02 in Amsterdam (winter time, UTC+1).
const NOW = new Date('2026-12-12T15:02:00Z')

function raintext(values: number[], startHour = 16, startMinute = 0): string {
  return values
    .map((v, i) => {
      const m = startHour * 60 + startMinute + i * 5
      const hh = String(Math.floor(m / 60) % 24).padStart(2, '0')
      const mm = String(m % 60).padStart(2, '0')
      return `${String(v).padStart(3, '0')}|${hh}:${mm}`
    })
    .join('\r\n')
}

const T0 = Date.parse('2026-12-12T15:00:00Z') / 1000

function meteoBody(): string {
  return JSON.stringify({
    current: { temperature_2m: 6.44, wind_speed_10m: 6.2, wind_direction_10m: 225 },
    minutely_15: { time: [T0, T0 + 900, T0 + 1800], precipitation: [0, 0.3, null] },
    hourly: {
      time: Array.from({ length: 30 }, (_, i) => T0 + i * 3600),
      temperature_2m: Array.from({ length: 30 }, () => 6),
      precipitation: Array.from({ length: 30 }, () => 0.2),
      precipitation_probability: Array.from({ length: 30 }, () => 40),
    },
  })
}

/** A fetch that answers per host and records what was asked. */
function fakeFetch(answers: { meteo?: string | Error | number; radar?: string | Error | number }) {
  const calls: string[] = []
  const reply = (a: string | Error | number | undefined) => {
    if (a instanceof Error) return Promise.reject(a)
    if (typeof a === 'number') return Promise.resolve(new Response('nope', { status: a }))
    return Promise.resolve(new Response(a ?? ''))
  }
  const fetcher: Fetch = (url) => {
    calls.push(url)
    return url.includes('open-meteo') ? reply(answers.meteo) : reply(answers.radar)
  }
  return { fetcher, calls }
}

Deno.test('points are rounded to 2 decimals and impossible ones refused', () => {
  assert.deepEqual(readPoint({ lat: 52.37403, lon: 4.88969 }), { lat: 52.37, lon: 4.89 })
  assert.deepEqual(readPoint({ lat: '51.2', lon: '4.4' }), { lat: 51.2, lon: 4.4 })
  for (const bad of [null, {}, { lat: 91, lon: 0 }, { lat: 0, lon: 181 }, { lat: 'x', lon: 1 }, { lat: null, lon: 1 }]) {
    assert.equal(readPoint(bad), null, JSON.stringify(bad))
  }
})

Deno.test('the Benelux area covers Amsterdam and Brussels, not Paris or London', () => {
  assert.ok(inBenelux(52.37, 4.89))
  assert.ok(inBenelux(50.85, 4.35))
  assert.ok(!inBenelux(48.86, 2.35))
  assert.ok(!inBenelux(51.51, -0.13))
})

Deno.test('Beaufort follows the WMO limits in m/s', () => {
  const cases: [number, number][] = [
    [0, 0], [0.4, 0], [0.5, 1], [1.5, 1], [1.6, 2], [3.3, 2], [3.4, 3], [5.4, 3], [5.5, 4],
    [7.9, 4], [8, 5], [10.8, 6], [13.9, 7], [17.2, 8], [20.8, 9], [24.5, 10], [28.5, 11], [32.7, 12], [50, 12],
  ]
  for (const [ms, bft] of cases) assert.equal(beaufort(ms), bft, `${ms} m/s`)
})

Deno.test('wind direction is a compass point', () => {
  assert.equal(compass(0), 'N')
  assert.equal(compass(225), 'SW')
  assert.equal(compass(350), 'N')
  assert.equal(compass(-90), 'W')
})

Deno.test('Buienradar values convert to mm/h, 0 is dry', () => {
  assert.equal(buienradarMmh(0), 0)
  assert.equal(buienradarMmh(77), 0.1)
  assert.equal(buienradarMmh(109), 1)
  assert.equal(buienradarMmh(141), 10)
})

Deno.test('rain text lines become ISO times in Amsterdam time, rolling over midnight', () => {
  const steps = parseRaintext('000|16:00\r\n109|16:05\r\nrubbish\r\n077|16:10\r\n', NOW)
  assert.deepEqual(steps, [
    { time: '2026-12-12T15:00:00.000Z', mmh: 0 },
    { time: '2026-12-12T15:05:00.000Z', mmh: 1 },
    { time: '2026-12-12T15:10:00.000Z', mmh: 0.1 },
  ])
  const late = parseRaintext(raintext([0, 0, 0], 23, 55), new Date('2026-12-12T22:57:00Z'))
  assert.deepEqual(late.map((s) => s.time), [
    '2026-12-12T22:55:00.000Z',
    '2026-12-12T23:00:00.000Z',
    '2026-12-12T23:05:00.000Z',
  ])
  // Summer time is UTC+2.
  const summer = parseRaintext('000|10:00', new Date('2026-07-01T08:01:00Z'))
  assert.equal(summer[0].time, '2026-07-01T08:00:00.000Z')
})

Deno.test('Open-Meteo quarter hours become mm/h steps that start 15 minutes earlier', () => {
  const rain = openMeteoRain(JSON.parse(meteoBody()))
  assert.deepEqual(rain, [
    { time: '2026-12-12T14:45:00.000Z', mmh: 0 },
    { time: '2026-12-12T15:00:00.000Z', mmh: 1.2 },
    { time: '2026-12-12T15:15:00.000Z', mmh: 0 },
  ])
})

Deno.test('inside the Benelux, rain comes from Buienradar and the rest from Open-Meteo', async () => {
  const { fetcher, calls } = fakeFetch({ meteo: meteoBody(), radar: raintext(Array(24).fill(0)) })
  const w = await fetchWeather(52.37, 4.89, fetcher, NOW)
  assert.equal(w.source, 'buienradar')
  assert.equal(w.attribution, ATTRIBUTION.buienradar)
  assert.equal(w.rain.length, 24)
  assert.deepEqual(w.now, { temp: 6.4, windBft: 4, windDir: 'SW' })
  assert.equal(w.hours.length, 24)
  assert.deepEqual(w.hours[0], { time: '2026-12-12T15:00:00.000Z', temp: 6, mm: 0.2, prob: 40 })
  assert.ok(calls.some((u) => u === 'https://gpsgadget.buienradar.nl/data/raintext?lat=52.37&lon=4.89'))
  assert.ok(calls.some((u) => u.includes('latitude=52.37') && u.includes('minutely_15=precipitation')))
})

Deno.test('outside the Benelux, Buienradar is not asked', async () => {
  const { fetcher, calls } = fakeFetch({ meteo: meteoBody() })
  const w = await fetchWeather(48.86, 2.35, fetcher, NOW)
  assert.equal(w.source, 'open-meteo')
  assert.equal(w.attribution, ATTRIBUTION['open-meteo'])
  assert.equal(calls.length, 1)
  assert.equal(w.rain[1].mmh, 1.2)
})

Deno.test('when Buienradar fails or says nothing, Open-Meteo rain is used', async () => {
  for (const radar of [new Error('timeout'), 503, '', 'garbage']) {
    const { fetcher } = fakeFetch({ meteo: meteoBody(), radar })
    const w = await fetchWeather(52.37, 4.89, fetcher, NOW)
    assert.equal(w.source, 'open-meteo', String(radar))
    assert.equal(w.rain.length, 3)
  }
})

Deno.test('Buienradar alone still gives rain when Open-Meteo fails; nothing at all throws', async () => {
  const only = await fetchWeather(52.37, 4.89, fakeFetch({ meteo: 500, radar: raintext([0, 0]) }).fetcher, NOW)
  assert.equal(only.source, 'buienradar')
  assert.equal(only.now, null)
  assert.deepEqual(only.hours, [])
  await assert.rejects(fetchWeather(52.37, 4.89, fakeFetch({ meteo: new Error('x'), radar: 500 }).fetcher, NOW))
  await assert.rejects(fetchWeather(48.86, 2.35, fakeFetch({ meteo: '{not json' }).fetcher, NOW))
})

Deno.test('the cache keeps a point for five minutes', () => {
  const cache = new WeatherCache()
  const w = { source: 'open-meteo', attribution: '', now: null, rain: [], hours: [] } as const
  cache.set(52.37, 4.89, { ...w, rain: [] , hours: [] }, 1_000)
  assert.ok(cache.get(52.37, 4.89, 1_000 + 4 * 60_000))
  assert.equal(cache.get(52.37, 4.89, 1_000 + 5 * 60_000), null)
  assert.equal(cache.get(52.38, 4.89, 1_000), null)
})
