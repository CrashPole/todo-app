// Kıble: a compass that turns with the phone and shows where the Kaaba is, going green when
// you face it; and a map with the qibla line drawn from your city or your own location.
// The compass reads the phone's own sensor; nothing is sent. The map's tiles come from
// OpenStreetMap only when the map is opened.

import { Check, LocateFixed, Minus, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { directionName, qiblaBearing, turnTo } from '../../lib/namaz.ts'
import { sourceName, sourcePoint, sourceQibla } from '../../lib/namazPlace.ts'
import { useNamaz } from './useNamaz.ts'

/** Within this many degrees of the qibla counts as facing it. */
const ALIGNED = 4

type Sensor = 'idle' | 'starting' | 'on' | 'denied' | 'none'

interface OrientationEventIOS extends DeviceOrientationEvent {
  webkitCompassHeading?: number
}

type PermissionApi = { requestPermission?: () => Promise<'granted' | 'denied'> }

const fix = (a: number) => ((a % 360) + 360) % 360

function screenAngle(): number {
  const o = (screen as Screen & { orientation?: { angle?: number } }).orientation
  return typeof o?.angle === 'number' ? o.angle : 0
}

/** The phone's heading (degrees from north), once the compass is started. */
function useHeading(): { heading: number | null; sensor: Sensor; start: () => void } {
  const [heading, setHeading] = useState<number | null>(null)
  const [sensor, setSensor] = useState<Sensor>('idle')
  const stop = useRef<(() => void) | null>(null)

  useEffect(() => () => stop.current?.(), [])

  const listen = () => {
    let got = false
    const onIos = (e: Event) => {
      const ev = e as OrientationEventIOS
      if (typeof ev.webkitCompassHeading === 'number') {
        got = true
        setHeading(fix(ev.webkitCompassHeading + screenAngle()))
        return
      }
      if (ev.absolute && typeof ev.alpha === 'number') {
        got = true
        setHeading(fix(360 - ev.alpha + screenAngle()))
      }
    }
    const onAbsolute = (e: Event) => {
      const ev = e as DeviceOrientationEvent
      if (typeof ev.alpha !== 'number') return
      got = true
      setHeading(fix(360 - ev.alpha + screenAngle()))
    }
    const absolute = 'ondeviceorientationabsolute' in window
    if (absolute) window.addEventListener('deviceorientationabsolute', onAbsolute)
    else window.addEventListener('deviceorientation', onIos)
    setSensor('on')
    const timer = window.setTimeout(() => {
      if (!got) setSensor('none')
    }, 3000)
    stop.current = () => {
      window.clearTimeout(timer)
      window.removeEventListener('deviceorientationabsolute', onAbsolute)
      window.removeEventListener('deviceorientation', onIos)
    }
  }

  const start = () => {
    const api = (window as unknown as { DeviceOrientationEvent?: PermissionApi }).DeviceOrientationEvent
    if (!api) {
      setSensor('none')
      return
    }
    stop.current?.()
    if (typeof api.requestPermission === 'function') {
      setSensor('starting')
      api
        .requestPermission()
        .then((r) => (r === 'granted' ? listen() : setSensor('denied')))
        .catch(() => setSensor('denied'))
      return
    }
    listen()
  }

  return { heading, sensor, start }
}

export function Kible() {
  const { settings, table } = useNamaz()
  const [view, setView] = useState<'pusula' | 'harita'>('pusula')
  const source = settings.source
  const qibla = source ? sourceQibla(source, table) : null

  return (
    <div className="namaz-page kible">
      <div className="kible-switch" role="tablist" aria-label="Görünüm">
        <button type="button" role="tab" aria-selected={view === 'pusula'} onClick={() => setView('pusula')}>
          Pusula
        </button>
        <button type="button" role="tab" aria-selected={view === 'harita'} onClick={() => setView('harita')}>
          Harita
        </button>
      </div>
      {qibla === null || !source ? (
        <p className="namaz-lead">
          Kıble yönü için önce <a href="#gratitude">Vakitler</a> sayfasından şehrinizi seçin.
        </p>
      ) : view === 'pusula' ? (
        <Pusula qibla={qibla} place={sourceName(source)} />
      ) : (
        <Harita cityPoint={sourcePoint(source)} cityQibla={qibla} />
      )}
    </div>
  )
}

function Pusula({ qibla, place }: { qibla: number; place: string }) {
  const { heading, sensor, start } = useHeading()
  // Keep the turn continuous through north, so the dial never spins the long way round.
  const [rotation, setRotation] = useState(0)
  const last = useRef<number | null>(null)
  useEffect(() => {
    if (heading === null) return
    setRotation((r) => (last.current === null ? -heading : r - turnTo(last.current, heading)))
    last.current = heading
  }, [heading])

  const live = sensor === 'on' && heading !== null
  const turn = live ? turnTo(heading, qibla) : 0
  const aligned = live && Math.abs(turn) <= ALIGNED
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

  return (
    <section className={aligned ? 'pusula is-aligned' : 'pusula'} aria-label="Kıble pusulası">
      <div className="pusula-read" aria-live="polite">
        {live ? (
          <>
            <p className="pusula-deg">{Math.round(heading)}°</p>
            <p className="pusula-dir">{directionName(heading)}</p>
          </>
        ) : (
          <>
            <p className="pusula-deg">{Math.round(qibla)}°</p>
            <p className="pusula-dir">Kıble {directionName(qibla)} yönünde</p>
          </>
        )}
      </div>

      <div className="pusula-dial-wrap">
        <svg className="pusula-pointer" viewBox="0 0 24 16" aria-hidden="true">
          <path d="M12 16 L2 0 H22 Z" />
        </svg>
        <svg className="pusula-dial" viewBox="0 0 300 300" role="img" aria-label={`Kıble kuzeyden ${Math.round(qibla)} derece`}>
          <g style={{ transform: `rotate(${live ? rotation : 0}deg)` }} className="pusula-turn">
            <circle cx="150" cy="150" r="146" className="pusula-face" />
            {Array.from({ length: 72 }, (_, i) => {
              const big = i % 6 === 0
              return (
                <line
                  key={i}
                  x1="150"
                  y1={big ? 14 : 16}
                  x2="150"
                  y2={big ? 30 : 24}
                  className={big ? 'pusula-tick big' : 'pusula-tick'}
                  transform={`rotate(${i * 5} 150 150)`}
                />
              )
            })}
            {[30, 60, 120, 150, 210, 240, 300, 330].map((d) => (
              <text key={d} x="150" y="50" className="pusula-num" transform={`rotate(${d} 150 150)`}>
                {d}
              </text>
            ))}
            {(
              [
                ['K', 0],
                ['D', 90],
                ['G', 180],
                ['B', 270],
              ] as const
            ).map(([l, d]) => (
              <text key={l} x="150" y="56" className={l === 'K' ? 'pusula-letter north' : 'pusula-letter'} transform={`rotate(${d} 150 150)`}>
                {l}
              </text>
            ))}
            <g transform={`rotate(${qibla} 150 150)`}>
              <line x1="150" y1="150" x2="150" y2="78" className="pusula-needle" />
              <g transform="translate(150 66)">
                <rect x="-11" y="-11" width="22" height="22" rx="2" className="pusula-kaaba" />
                <rect x="-11" y="-5" width="22" height="3.5" className="pusula-kaaba-band" />
              </g>
            </g>
            <circle cx="150" cy="150" r="5" className="pusula-hub" />
          </g>
        </svg>
      </div>

      <p className="pusula-qibla">🕋 Kıble: {Math.round(qibla)}°</p>
      {aligned ? (
        <p className="pusula-done">
          <Check size={18} aria-hidden="true" /> Kıbleye Döndünüz
        </p>
      ) : live ? (
        <p className="pusula-hint">
          {turn > 0 ? 'Sağa' : 'Sola'} dönün · {Math.abs(Math.round(turn))}°
        </p>
      ) : null}

      {sensor !== 'on' && (
        <div className="pusula-start">
          {sensor === 'none' ? (
            <p className="muted small">Bu cihazda pusula yok. Kıble, kuzeyden saat yönünde {Math.round(qibla)}°.</p>
          ) : sensor === 'denied' ? (
            <p className="muted small">Pusula izni verilmedi. Ayarlardan hareket ve yön erişimine izin verin.</p>
          ) : coarse ? (
            <button type="button" className="primary" onClick={start} disabled={sensor === 'starting'}>
              Pusulayı başlat
            </button>
          ) : (
            <p className="muted small">Pusula telefonda çalışır. Kıble, kuzeyden saat yönünde {Math.round(qibla)}°.</p>
          )}
        </div>
      )}
      {live && <p className="muted small pusula-note">Telefonu düz tutun; metal ve mıknatıslardan uzak durun. {place}</p>}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Map: OpenStreetMap tiles around a point, with the qibla line from it.
// ---------------------------------------------------------------------------

const TILE = 256
const HEIGHT = 380

function worldPixel(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const scale = TILE * 2 ** zoom
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)
  return {
    x: ((lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * scale,
  }
}

function Harita({ cityPoint, cityQibla }: { cityPoint: { lat: number; lon: number } | null; cityQibla: number }) {
  const [own, setOwn] = useState<{ lat: number; lon: number } | null>(null)
  const [zoom, setZoom] = useState(cityPoint ? 14 : 16)
  const [note, setNote] = useState<string | null>(null)
  const [width, setWidth] = useState(360)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setWidth(Math.max(240, Math.round(el.clientWidth)))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const point = own ?? cityPoint
  const bearing = own ? qiblaBearing(own.lat, own.lon) : cityQibla

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setNote('Bu cihaz konum vermiyor.')
      return
    }
    setNote(null)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOwn({ lat: pos.coords.latitude, lon: pos.coords.longitude })
        setZoom(17)
      },
      () => setNote('Konum izni verilmedi.'),
      { enableHighAccuracy: true, maximumAge: 60_000, timeout: 15_000 },
    )
  }

  const tiles: { key: string; src: string; left: number; top: number }[] = []
  if (point) {
    const c = worldPixel(point.lat, point.lon, zoom)
    const left = c.x - width / 2
    const top = c.y - HEIGHT / 2
    const n = 2 ** zoom
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + HEIGHT) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue
      for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + width) / TILE); tx++) {
        const wx = ((tx % n) + n) % n
        tiles.push({
          key: `${zoom}/${tx}/${ty}`,
          src: `https://tile.openstreetmap.org/${zoom}/${wx}/${ty}.png`,
          left: Math.round(tx * TILE - left),
          top: Math.round(ty * TILE - top),
        })
      }
    }
  }

  const rad = (bearing * Math.PI) / 180
  const len = width + HEIGHT
  const cx = width / 2
  const cy = HEIGHT / 2

  return (
    <section className="harita" aria-label="Kıble haritası">
      <div className="harita-map" ref={box} style={{ height: HEIGHT }}>
        {point ? (
          <>
            {tiles.map((t) => (
              <img key={t.key} src={t.src} alt="" width={TILE} height={TILE} style={{ left: t.left, top: t.top }} draggable={false} loading="lazy" />
            ))}
            <svg className="harita-line" width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
              <line x1={cx} y1={cy} x2={cx + Math.sin(rad) * len} y2={cy - Math.cos(rad) * len} />
              <circle cx={cx} cy={cy} r="7" />
            </svg>
            <div className="harita-zoom">
              <button type="button" aria-label="Yakınlaştır" onClick={() => setZoom((z) => Math.min(19, z + 1))} disabled={zoom >= 19}>
                <Plus size={16} />
              </button>
              <button type="button" aria-label="Uzaklaştır" onClick={() => setZoom((z) => Math.max(3, z - 1))} disabled={zoom <= 3}>
                <Minus size={16} />
              </button>
            </div>
            <a className="harita-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap katkıcıları
            </a>
          </>
        ) : (
          <p className="harita-empty muted">Bu şehrin haritadaki yeri bulunamadı. Konumunuzu kullanın.</p>
        )}
      </div>
      <p className="pusula-qibla">
        🕋 Kıble: {Math.round(bearing)}° · {directionName(bearing)}
      </p>
      <div className="harita-actions">
        <button type="button" className="chip" onClick={locate}>
          <LocateFixed size={15} aria-hidden="true" />
          {own ? 'Konumumu yenile' : 'Konumumu göster'}
        </button>
        {own && cityPoint && (
          <button type="button" className="ghost small" onClick={() => { setOwn(null); setZoom(14) }}>
            Şehre dön
          </button>
        )}
      </div>
      <p className="muted small">Kırmızı çizgi Kâbe'ye giden yön. Konumunuz yalnızca bu cihazda kullanılır.</p>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
    </section>
  )
}
