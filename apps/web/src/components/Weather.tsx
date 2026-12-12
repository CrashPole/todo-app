// Rain and weather: the Today tile, its detail view (#weather), and the place picker.
// The place stays on this device. Failures and being offline get one quiet line, never an error wall.
import { CloudRain, LocateFixed, Moon, Search, Sun } from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.ts'
import {
  barShare,
  clock,
  currentTemp,
  geocodeUrl,
  labelSteps,
  LIGHT_BELOW,
  loadPlace,
  MODERATE_BELOW,
  nextHourRain,
  nextHours,
  nowShare,
  nowText,
  type Place,
  rainSentence,
  rainWindow,
  readPlaces,
  readReport,
  REFRESH_MS,
  REPORT_KEY,
  savePlace,
  type WeatherReport,
} from '../lib/weather.ts'

type Status = 'loading' | 'ok' | 'offline' | 'failed'

interface Saved {
  key: string
  at: number
  report: WeatherReport
}

const placeKey = (p: Place) => `${p.lat},${p.lon}`
const PLACE_EVENT = 'kuteos:weather-place'

function readSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(REPORT_KEY) ?? 'null') as Saved | null
    const report = readReport(s?.report)
    return s && report && typeof s.key === 'string' && typeof s.at === 'number' ? { ...s, report } : null
  } catch {
    return null
  }
}

function writeSaved(saved: Saved): void {
  try {
    localStorage.setItem(REPORT_KEY, JSON.stringify(saved))
  } catch {
    // ignore
  }
}

/** The place chosen on this device, shared by the tile and the detail view. */
export function usePlace(): [Place | null, (p: Place | null) => void] {
  const [place, setPlace] = useState<Place | null>(() => loadPlace())
  useEffect(() => {
    const sync = () => setPlace(loadPlace())
    window.addEventListener(PLACE_EVENT, sync)
    return () => window.removeEventListener(PLACE_EVENT, sync)
  }, [])
  const choose = useCallback((p: Place | null) => {
    savePlace(p)
    setPlace(p)
    window.dispatchEvent(new Event(PLACE_EVENT))
  }, [])
  return [place, choose]
}

/** The weather for a place: fetched now, then every five minutes while the page is visible. */
function useWeather(place: Place | null): { report: WeatherReport | null; status: Status; at: number | null } {
  const [saved, setSaved] = useState<Saved | null>(() => readSaved())
  const [status, setStatus] = useState<Status>('loading')
  const key = place ? placeKey(place) : null

  useEffect(() => {
    if (!place || !key) return
    let alive = true
    const load = async (force = false) => {
      const last = readSaved()
      if (last?.key === key && !force && Date.now() - last.at < REFRESH_MS) {
        setSaved(last)
        setStatus('ok')
        return
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline')
        return
      }
      try {
        const { data, error } = await supabase.functions.invoke('weather', { body: { lat: place.lat, lon: place.lon } })
        const report = error ? null : readReport(data)
        if (!alive) return
        if (!report) {
          setStatus('failed')
          return
        }
        const next = { key, at: Date.now(), report }
        writeSaved(next)
        setSaved(next)
        setStatus('ok')
      } catch {
        if (alive) setStatus(navigator.onLine === false ? 'offline' : 'failed')
      }
    }
    void load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true)
    }, REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      alive = false
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
    // The key is the rounded lat and lon, all the fetch depends on.
  }, [key])

  const report = saved && saved.key === key ? saved.report : null
  return { report, status, at: report ? saved!.at : null }
}

/** The current time, every 30 seconds, so the "now" marker moves. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  return now
}

// ---------- Chart ----------

const W = 320
const H = 96
const LABEL_H = 18

interface Bar {
  time: string
  mmh: number
}

/** A bar per step against light, moderate and heavy lines, "now" marked, times along the bottom. */
export function RainChart({ bars, now, labelEvery }: { bars: Bar[]; now: Date; labelEvery?: number }) {
  if (bars.length === 0) return null
  const slot = W / bars.length
  const gap = Math.min(2, slot * 0.25)
  const lightY = H - barShare(LIGHT_BELOW) * H
  const moderateY = H - barShare(MODERATE_BELOW) * H
  const marker = nowShare(bars, now)
  return (
    <svg className="wx-chart" viewBox={`0 0 ${W} ${H + LABEL_H}`} aria-hidden="true" focusable="false">
      <line className="wx-guide" x1={0} x2={W} y1={lightY} y2={lightY} />
      <line className="wx-guide" x1={0} x2={W} y1={moderateY} y2={moderateY} />
      <line className="wx-base" x1={0} x2={W} y1={H} y2={H} />
      <text className="wx-guide-label" x={W - 2} y={lightY + 10} textAnchor="end">
        light
      </text>
      <text className="wx-guide-label" x={W - 2} y={moderateY + 10} textAnchor="end">
        moderate
      </text>
      <text className="wx-guide-label" x={W - 2} y={10} textAnchor="end">
        heavy
      </text>
      {bars.map((b, i) => {
        const h = barShare(b.mmh) * H
        return h > 0 ? (
          <rect key={b.time} className="wx-bar" x={i * slot + gap / 2} y={H - h} width={slot - gap} height={h} rx={Math.min(2, (slot - gap) / 2)} />
        ) : null
      })}
      {marker !== null && <line className="wx-now" x1={marker * W} x2={marker * W} y1={0} y2={H} />}
      {labelSteps(bars, labelEvery).map((i) => (
        <text key={i} className="wx-time" x={Math.min(Math.max(i * slot, 14), W - 14)} y={H + LABEL_H - 4} textAnchor="middle">
          {clock(bars[i].time)}
        </text>
      ))}
    </svg>
  )
}

/** The same numbers as the chart, for screen readers. */
function RainTable({ bars, caption, unit = 'mm/h' }: { bars: Bar[]; caption: string; unit?: string }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Time</th>
          <th scope="col">Rain, {unit}</th>
        </tr>
      </thead>
      <tbody>
        {bars.map((b) => (
          <tr key={b.time}>
            <td>{clock(b.time)}</td>
            <td>{b.mmh}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function quietNote(status: Status, at: number | null, hasReport: boolean): string | null {
  if (status === 'offline') return hasReport && at ? `Offline. From ${clock(at)}.` : "The weather shows when you're back online."
  if (status === 'failed') return hasReport && at ? `Couldn't refresh. From ${clock(at)}.` : "The weather isn't reachable just now."
  return null
}

// ---------- Place picker ----------

export function PlacePicker({ onPick }: { onPick: (p: Place) => void }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Place[] | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setNote('This device has no location. Search for a place instead.')
      return
    }
    setBusy(true)
    setNote(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false)
        onPick({ name: 'Current location', lat: pos.coords.latitude, lon: pos.coords.longitude })
      },
      () => {
        setBusy(false)
        setNote('No location allowed. Search for a place instead.')
      },
      { maximumAge: 30 * 60_000, timeout: 15_000 },
    )
  }

  const search = async (e: FormEvent) => {
    e.preventDefault()
    if (!query.trim()) return
    setBusy(true)
    setNote(null)
    try {
      const res = await fetch(geocodeUrl(query))
      const places = readPlaces(res.ok ? await res.json() : null)
      setResults(places)
      if (places.length === 0) setNote('No place by that name.')
    } catch {
      setNote("Couldn't search just now.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wx-picker">
      <button type="button" className="chip wx-locate" onClick={locate} disabled={busy}>
        <LocateFixed size={15} aria-hidden="true" />
        Use my location
      </button>
      <form className="wx-search" onSubmit={search} role="search">
        <label className="sr-only" htmlFor="wx-place">
          Place
        </label>
        <input
          id="wx-place"
          className="wx-input"
          type="search"
          placeholder="Or search a place, like Utrecht"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit" className="keep" disabled={busy || !query.trim()}>
          <Search size={14} aria-hidden="true" />
          Search
        </button>
      </form>
      {results && results.length > 0 && (
        <ul className="wx-results">
          {results.map((p) => (
            <li key={`${p.name}${p.lat}${p.lon}`}>
              <button type="button" className="ghost small" onClick={() => onPick(p)}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
    </div>
  )
}

// ---------- Compact greeting chip ----------

/** Compact weather + next-hour rain chip for Today's greeting; tap to open the full rain graph. */
export function WeatherChip({ evening = false, zone }: { evening?: boolean; zone?: string }) {
  const [place] = usePlace()
  const { report, status } = useWeather(place)
  const now = useNow()

  if (!place) {
    return (
      <a className="wx-chip wx-chip-empty" href="#weather" aria-label="Set location for weather and rain">
        <CloudRain size={15} aria-hidden="true" />
        <span>Weather</span>
      </a>
    )
  }

  const rain = report ? nextHourRain(report.rain, now, zone) : null
  const temp = currentTemp(report, now)
  const wet = rain?.willRain ?? false
  const label = rain?.text ?? (status === 'offline' ? 'Offline' : status === 'failed' ? place.name : 'Checking rain…')
  const Icon = wet ? CloudRain : evening ? Moon : Sun

  return (
    <a
      className={wet ? 'wx-chip wx-chip-rain' : 'wx-chip'}
      href="#weather"
      title={`${place.name} — tap for rain graph`}
    >
      <Icon size={15} className="wx-chip-icon" aria-hidden="true" />
      {temp !== null && <span className="wx-chip-temp">{temp}°</span>}
      <span className="wx-chip-rain-text">{label}</span>
    </a>
  )
}

// ---------- Tile ----------

export function WeatherTile() {
  const [place, setPlace] = usePlace()
  const { report, status, at } = useWeather(place)
  const now = useNow()

  if (!place) {
    return (
      <section className="wx-tile" aria-labelledby="wx-heading">
        <h2 id="wx-heading">Rain</h2>
        <p className="muted small">See the rain for the next two hours. The place stays on this device.</p>
        <PlacePicker onPick={setPlace} />
      </section>
    )
  }

  const bars = report ? rainWindow(report.rain, now) : []
  const sentence = report ? rainSentence(report.rain, now) : null
  const weatherNow = report ? nowText(report.now) : null
  const note = quietNote(status, at, !!report)

  return (
    <section className="wx-tile" aria-labelledby="wx-heading">
      <a className="wx-open" href="#weather">
        <div className="wx-head">
          <h2 id="wx-heading">{sentence ?? 'Rain'}</h2>
          {weatherNow && <span className="wx-now-text">{weatherNow}</span>}
        </div>
        <RainChart bars={bars} now={now} />
        <div className="wx-foot muted small">
          <span>{place.name}</span>
          {report?.source === 'buienradar' && <span className="wx-credit">{report.attribution}</span>}
        </div>
      </a>
      {bars.length > 0 && <RainTable bars={bars} caption={`Rain for the next two hours in ${place.name}`} />}
      {note && <p className="muted small wx-note">{note}</p>}
    </section>
  )
}

// ---------- Detail ----------

export function WeatherView() {
  const [place, setPlace] = usePlace()
  const { report, status, at } = useWeather(place)
  const now = useNow()
  const [range, setRange] = useState<'2h' | '24h'>('2h')
  const [changing, setChanging] = useState(false)

  const pick = (p: Place) => {
    setPlace(p)
    setChanging(false)
  }

  const rain = report ? rainWindow(report.rain, now) : []
  const hours = report ? nextHours(report.hours, now) : []
  const hourBars = hours.map((h) => ({ time: h.time, mmh: h.mm ?? 0 }))
  const sentence = report ? rainSentence(report.rain, now) : null
  const weatherNow = report ? nowText(report.now) : null
  const note = quietNote(status, at, !!report)

  return (
    <section className="wx-view" aria-labelledby="wx-view-heading">
      <div className="section-head">
        <h1 id="wx-view-heading" className="page-title">Rain and weather</h1>
        <a className="muted small" href="#today">
          Today
        </a>
      </div>

      {!place || changing ? (
        <div className="wx-panel">
          <PlacePicker onPick={pick} />
        </div>
      ) : (
        <div className="wx-panel">
          <div className="wx-place">
            <span>{place.name}</span>
            <button type="button" className="ghost small" onClick={() => setChanging(true)}>
              Change place
            </button>
          </div>

          {sentence && <p className="wx-sentence">{sentence}</p>}
          {weatherNow && <p className="muted">{weatherNow}</p>}

          <div className="wx-range" role="group" aria-label="Range">
            <button type="button" aria-pressed={range === '2h'} onClick={() => setRange('2h')}>
              2 hours
            </button>
            <button type="button" aria-pressed={range === '24h'} onClick={() => setRange('24h')}>
              24 hours
            </button>
          </div>

          {range === '2h' ? (
            rain.length > 0 && (
              <>
                <RainChart bars={rain} now={now} />
                <RainTable bars={rain} caption="Rain for the next two hours" />
              </>
            )
          ) : (
            hours.length > 0 && (
              <>
                <RainChart bars={hourBars} now={now} labelEvery={4 * 3_600_000} />
                <table className="wx-hours">
                  <caption className="sr-only">The next 24 hours</caption>
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">Temp</th>
                      <th scope="col">Rain</th>
                      <th scope="col">Chance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hours.map((h) => (
                      <tr key={h.time}>
                        <td>{clock(h.time)}</td>
                        <td>{h.temp === null ? '' : `${Math.round(h.temp)}°`}</td>
                        <td>{h.mm ? `${h.mm} mm` : ''}</td>
                        <td>{h.prob === null ? '' : `${h.prob}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )
          )}

          {note && <p className="muted small wx-note">{note}</p>}
          {report && <p className="muted small wx-credit">{report.attribution}</p>}
        </div>
      )}
    </section>
  )
}
