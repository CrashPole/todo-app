// The Gratitude tab's shared state: where the times come from, the user's adjustments, and
// Diyanet's table for the chosen city, all kept on this device.

import { useCallback, useEffect, useState } from 'react'
import { dateIn } from '../../lib/namaz.ts'
import {
  NAMAZ_EVENT,
  readSettings,
  readTimes,
  SETTINGS_KEY,
  sourceZone,
  TIMES_KEY,
  timesStale,
  withWeatherPlace,
  type DiyanetTimes,
  type NamazSettings,
} from '../../lib/namazPlace.ts'
import { supabase } from '../../lib/supabase.ts'
import { PLACE_KEY, readPlace } from '../../lib/weather.ts'

/** The saved settings; with no place chosen, the weather's place stands in. */
function loadSettings(): NamazSettings {
  try {
    return withWeatherPlace(readSettings(localStorage.getItem(SETTINGS_KEY)), readPlace(localStorage.getItem(PLACE_KEY)))
  } catch {
    return readSettings(null)
  }
}

function loadTimes(): DiyanetTimes | null {
  try {
    return readTimes(JSON.parse(localStorage.getItem(TIMES_KEY) ?? 'null'))
  } catch {
    return null
  }
}

export type TimesStatus = 'idle' | 'loading' | 'error'

export function useNamaz(): {
  settings: NamazSettings
  save: (next: NamazSettings) => void
  table: DiyanetTimes | null
  status: TimesStatus
  retry: () => void
} {
  const [settings, setSettings] = useState<NamazSettings>(loadSettings)
  const [table, setTable] = useState<DiyanetTimes | null>(loadTimes)
  const [status, setStatus] = useState<TimesStatus>('idle')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const sync = () => {
      setSettings(loadSettings())
      setTable(loadTimes())
    }
    window.addEventListener(NAMAZ_EVENT, sync)
    return () => window.removeEventListener(NAMAZ_EVENT, sync)
  }, [])

  const save = useCallback((next: NamazSettings) => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
    } catch {
      // private mode: keep it for this visit
    }
    setSettings(next)
    window.dispatchEvent(new Event(NAMAZ_EVENT))
  }, [])

  const source = settings.source
  const cityId = source?.kind === 'diyanet' ? source.city.id : null
  const today = source ? dateIn(new Date(), sourceZone(source)) : null

  useEffect(() => {
    if (!cityId || !today) return
    const saved = loadTimes()
    if (!timesStale(saved, cityId, today)) return
    let alive = true
    setStatus('loading')
    void supabase.functions
      .invoke<Omit<DiyanetTimes, 'id' | 'at'>>('namaz', { body: { op: 'times', district: cityId } })
      .then(({ data, error }) => {
        if (!alive) return
        const read = !error && data ? readTimes({ ...data, id: cityId, at: Date.now() }) : null
        if (!read) {
          setStatus('error')
          return
        }
        try {
          localStorage.setItem(TIMES_KEY, JSON.stringify(read))
        } catch {
          // keep it for this visit
        }
        setTable(read)
        setStatus('idle')
      })
      .catch(() => alive && setStatus('error'))
    return () => {
      alive = false
    }
  }, [cityId, today, attempt])

  return { settings, save, table, status, retry: () => setAttempt((n) => n + 1) }
}

/** The current time, every `ms` while the page is visible. */
export function useNow(ms = 1000): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const tick = () => setNow(new Date())
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') tick()
    }, ms)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [ms])
  return now
}
