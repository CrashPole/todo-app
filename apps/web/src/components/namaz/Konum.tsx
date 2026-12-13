// Choosing where the prayer times are for: a Diyanet city (official times), or a place whose
// times are worked out on this device (your location, or a city search). Turkish, like the tab.

import { LocateFixed, Search } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import {
  deviceZone,
  geocodeUrl,
  geoPlaces,
  locateCity,
  titleCase,
  type DiyanetCity,
  type NamazSource,
} from '../../lib/namazPlace.ts'
import { supabase } from '../../lib/supabase.ts'

interface Option {
  id: string
  name: string
}

const COUNTRIES_KEY = 'kuteos.namaz.countries.v1'

async function ask<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('namaz', { body })
  if (error || !data) throw error ?? new Error('namaz')
  return data
}

function savedCountries(): Option[] | null {
  try {
    const s = JSON.parse(localStorage.getItem(COUNTRIES_KEY) ?? 'null') as { at: number; list: Option[] } | null
    return s && Date.now() - s.at < 30 * 86_400_000 && Array.isArray(s.list) && s.list.length ? s.list : null
  } catch {
    return null
  }
}

/** Turkey first, then the rest in Diyanet's order. */
const TURKEY = /^T(Ü|U)RK(İ|I)YE$/i

export function Konum({ current, onPick, onCancel }: { current: NamazSource | null; onPick: (s: NamazSource) => void; onCancel?: () => void }) {
  const [countries, setCountries] = useState<Option[] | null>(savedCountries)
  const [country, setCountry] = useState('')
  const [states, setStates] = useState<Option[]>([])
  const [state, setState] = useState('')
  const [districts, setDistricts] = useState<Option[]>([])
  const [district, setDistrict] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<ReturnType<typeof geoPlaces> | null>(null)

  useEffect(() => {
    if (countries) return
    let alive = true
    ask<{ countries: Option[] }>({ op: 'countries' })
      .then(({ countries: list }) => {
        if (!alive) return
        setCountries(list)
        try {
          localStorage.setItem(COUNTRIES_KEY, JSON.stringify({ at: Date.now(), list }))
        } catch {
          // fine
        }
      })
      .catch(() => alive && setNote("Diyanet'in şehir listesine şu an ulaşılamadı. Aşağıdan konumla hesaplayabilirsiniz."))
    return () => {
      alive = false
    }
  }, [countries])

  // Start on the country of the city chosen before.
  useEffect(() => {
    if (!countries || country || current?.kind !== 'diyanet') return
    const match = countries.find((c) => c.name === current.city.country)
    if (match) void chooseCountry(match.id)
  }, [countries]) // once the list is in

  const chooseCountry = async (id: string) => {
    setCountry(id)
    setState('')
    setDistrict('')
    setStates([])
    setDistricts([])
    if (!id) return
    setBusy(true)
    setNote(null)
    try {
      const r = await ask<{ states: Option[]; districts: Option[] }>({ op: 'regions', country: id })
      setStates(r.states)
      setDistricts(r.districts)
    } catch {
      setNote('Şehirler yüklenemedi. Tekrar deneyin.')
    } finally {
      setBusy(false)
    }
  }

  const chooseState = async (id: string) => {
    setState(id)
    setDistrict('')
    setDistricts([])
    if (!id) return
    setBusy(true)
    setNote(null)
    try {
      const r = await ask<{ districts: Option[] }>({ op: 'regions', country, state: id })
      setDistricts(r.districts)
    } catch {
      setNote('İlçeler yüklenemedi. Tekrar deneyin.')
    } finally {
      setBusy(false)
    }
  }

  const saveCity = async () => {
    const c = countries?.find((x) => x.id === country)
    const d = districts.find((x) => x.id === district)
    if (!c || !d) return
    const s = states.find((x) => x.id === state)
    setBusy(true)
    const base = { id: d.id, name: d.name, country: c.name, state: s?.name ?? null }
    // Where the city is, for the qibla map and its clock: found by name, best effort.
    const spot = await locateCity(base).catch(() => null)
    setBusy(false)
    const city: DiyanetCity = { ...base, lat: spot?.lat ?? null, lon: spot?.lon ?? null, tz: spot?.tz ?? (TURKEY.test(c.name) ? 'Europe/Istanbul' : null) }
    onPick({ kind: 'diyanet', city })
  }

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setNote('Bu cihaz konum vermiyor. Şehir arayın.')
      return
    }
    setBusy(true)
    setNote(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false)
        onPick({
          kind: 'konum',
          place: { name: 'Konumum', lat: pos.coords.latitude, lon: pos.coords.longitude, tz: deviceZone() },
        })
      },
      () => {
        setBusy(false)
        setNote('Konum izni verilmedi. Şehir arayın.')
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
      const res = await fetch(geocodeUrl(query.trim()))
      const places = geoPlaces(res.ok ? await res.json() : null)
      setFound(places)
      if (places.length === 0) setNote('Bu adla bir yer bulunamadı.')
    } catch {
      setNote('Şu an aranamadı.')
    } finally {
      setBusy(false)
    }
  }

  const sorted = countries ? [...countries].sort((a, b) => Number(TURKEY.test(b.name)) - Number(TURKEY.test(a.name))) : null

  return (
    <div className="konum namaz-card">
      <h2 className="konum-title">Diyanet şehri seçin</h2>
      <p className="muted small">Diyanet İşleri Başkanlığı'nın resmî namaz vakitleri.</p>
      <div className="konum-selects">
        <label>
          <span>Ülke</span>
          <select value={country} onChange={(e) => void chooseCountry(e.target.value)} disabled={!sorted}>
            <option value="">{sorted ? 'Ülke seçin' : 'Yükleniyor…'}</option>
            {sorted?.map((c) => (
              <option key={c.id} value={c.id}>
                {titleCase(c.name)}
              </option>
            ))}
          </select>
        </label>
        {states.length > 0 && (
          <label>
            <span>İl / Eyalet</span>
            <select value={state} onChange={(e) => void chooseState(e.target.value)}>
              <option value="">Seçin</option>
              {states.map((s) => (
                <option key={s.id} value={s.id}>
                  {titleCase(s.name)}
                </option>
              ))}
            </select>
          </label>
        )}
        {districts.length > 0 && (
          <label>
            <span>İlçe / Şehir</span>
            <select value={district} onChange={(e) => setDistrict(e.target.value)}>
              <option value="">Seçin</option>
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {titleCase(d.name)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="konum-actions">
        <button type="button" className="primary" onClick={() => void saveCity()} disabled={busy || !district}>
          {busy ? 'Bekleyin…' : 'Bu şehri kullan'}
        </button>
        {onCancel && (
          <button type="button" className="ghost" onClick={onCancel}>
            Vazgeç
          </button>
        )}
      </div>

      <div className="konum-or">
        <h3>Ya da konumdan hesaplayın</h3>
        <p className="muted small">Diyanet'in yöntemiyle bu cihazda hesaplanır; konum hiçbir yere gönderilmez.</p>
        <button type="button" className="chip konum-locate" onClick={locate} disabled={busy}>
          <LocateFixed size={15} aria-hidden="true" />
          Konumumu kullan
        </button>
        <form className="konum-search" onSubmit={search} role="search">
          <label className="sr-only" htmlFor="konum-q">
            Şehir
          </label>
          <input
            id="konum-q"
            type="search"
            placeholder="Şehir arayın, örneğin Gent"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit" className="keep" disabled={busy || !query.trim()}>
            <Search size={14} aria-hidden="true" />
            Ara
          </button>
        </form>
        {found && found.length > 0 && (
          <ul className="konum-results">
            {found.map((p) => (
              <li key={`${p.name}${p.lat}${p.lon}`}>
                <button type="button" className="ghost small" onClick={() => onPick({ kind: 'konum', place: p })}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
    </div>
  )
}
