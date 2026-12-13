// Vakitler: the time left to Ramadan, the next prayer with a live countdown, today's six times
// and the kıble saati, for the chosen place. The first page of the Gratitude tab.

import { MapPin, Minus, Plus, RotateCcw, Sun } from 'lucide-react'
import { useState } from 'react'
import { dayMonth, hicriFor, hicriText, ramazanFor, shortDate, untilText } from '../../lib/diniGunler.ts'
import { clockIn, countdown, dateIn, kerahatAt, kerahatVakitleri, nextDay, nextVakit, VAKITLER, type VakitKey } from '../../lib/namaz.ts'
import { ADJUST_MAX, dayTimes, NO_ADJUST, qiblaTimeText, sourceName, sourceZone, type NamazSettings } from '../../lib/namazPlace.ts'
import { Konum } from './Konum.tsx'
import { useNamaz, useNow } from './useNamaz.ts'

const NAME: Record<VakitKey, string> = Object.fromEntries(VAKITLER.map((v) => [v.key, v.name])) as Record<VakitKey, string>

export function Vakitler() {
  const { settings, save, table, status, retry } = useNamaz()
  const [picking, setPicking] = useState(false)
  const now = useNow(1000)
  const source = settings.source

  if (!source || picking) {
    return (
      <div className="namaz-page">
        {!source && <p className="namaz-lead">Namaz vakitleri için şehrinizi seçin.</p>}
        <Konum
          current={source}
          onPick={(s) => {
            save({ ...settings, source: s })
            setPicking(false)
          }}
          onCancel={source ? () => setPicking(false) : undefined}
        />
      </div>
    )
  }

  const tz = sourceZone(source)
  const today = dateIn(now, tz)
  const todayTimes = dayTimes(today, settings, table)
  const tomorrowTimes = dayTimes(nextDay(today), settings, table)
  const official = source.kind === 'diyanet' && !!todayTimes?.official

  const place = (
    <div className="namaz-place">
      <MapPin size={15} aria-hidden="true" />
      <span className="namaz-place-name">{sourceName(source)}</span>
      <button type="button" className="ghost small" onClick={() => setPicking(true)}>
        Değiştir
      </button>
    </div>
  )

  if (!todayTimes || !tomorrowTimes) {
    return (
      <div className="namaz-page">
        {place}
        <div className="namaz-card namaz-wait" role="status">
          {status === 'error' ? (
            <>
              <p>Diyanet'in vakitlerine şu an ulaşılamadı.</p>
              <button type="button" className="keep" onClick={retry}>
                Tekrar dene
              </button>
            </>
          ) : (
            <p className="muted">Vakitler yükleniyor…</p>
          )}
        </div>
      </div>
    )
  }

  const next = nextVakit(now, todayTimes.times, tomorrowTimes.times)
  const shown = next.tomorrow ? tomorrowTimes : todayTimes
  const hicri = todayTimes.hicri ?? (hicriFor(today) ? hicriText(hicriFor(today)!) : null)
  const ramazan = ramazanFor(today)
  const qiblaTime = qiblaTimeText(today, source, table)
  const kerahat = kerahatVakitleri(todayTimes.times)
  const kerahatNow = kerahatAt(now, kerahat)

  return (
    <div className="namaz-page">
      {place}

      {ramazan && (
        <section className="namaz-card namaz-ramazan" aria-label="Ramazan">
          {ramazan.day === null ? (
            <>
              <p className="namaz-ramazan-label">Ramazana Kalan Süre ({dayMonth(ramazan.start)})</p>
              <p className="namaz-ramazan-value">{untilText(today, ramazan.start)}</p>
            </>
          ) : (
            <>
              <p className="namaz-ramazan-label">Ramazan-ı Şerif</p>
              <p className="namaz-ramazan-value">{ramazan.day}. gün</p>
              <p className="namaz-ramazan-sub">
                Sahur {clockIn(todayTimes.times.imsak, tz)} · İftar {clockIn(todayTimes.times.aksam, tz)}
              </p>
            </>
          )}
        </section>
      )}

      <section className="namaz-card namaz-next" aria-live="off">
        <p className="namaz-next-label">Sıradaki vakit</p>
        <h1 className="namaz-next-name">{NAME[next.key]}</h1>
        <p className="namaz-countdown" aria-label={`${NAME[next.key]} vaktine kalan süre`}>
          {countdown(next.at.getTime() - now.getTime())}
        </p>
        <p className="namaz-next-at">
          {NAME[next.key]} {clockIn(next.at, tz)}
          {next.tomorrow && <span className="muted"> · yarın</span>}
        </p>
        <p className="namaz-date">
          {shortDate(today)}
          {hicri && <> • {hicri}</>}
        </p>
        {kerahatNow && (
          <p className="namaz-kerahat-now" role="status">
            Şu an kerahat vakti · bitiş {clockIn(kerahatNow.to, tz)}
          </p>
        )}
      </section>

      <ol className="namaz-strip" aria-label={next.tomorrow ? 'Yarının vakitleri' : 'Bugünün vakitleri'}>
        {VAKITLER.map(({ key, name }) => (
          <li key={key} className={key === next.key ? 'is-next' : undefined} aria-current={key === next.key ? 'time' : undefined}>
            <span className="namaz-strip-name">{name}</span>
            <span className="namaz-strip-time">{clockIn(shown.times[key], tz)}</span>
          </li>
        ))}
      </ol>

      <p className="namaz-qibla-hour">
        <Sun size={15} aria-hidden="true" />
        {qiblaTime ? (
          <span>
            Kıble saati {qiblaTime} · güneşe dön, kıbleye dön
          </span>
        ) : (
          <span>Bugün kıble saati yok · güneş kıble yönüne gelmiyor</span>
        )}
      </p>

      <section className="namaz-card namaz-kerahat" aria-labelledby="kerahat-title">
        <h2 id="kerahat-title">Kerahat vakitleri</h2>
        <ul>
          {kerahat.map((k) => (
            <li key={k.key} className={kerahatNow?.key === k.key ? 'is-now' : undefined}>
              <span>{k.name}</span>
              <span className="namaz-kerahat-time">
                {clockIn(k.from, tz)} – {clockIn(k.to, tz)}
              </span>
            </li>
          ))}
        </ul>
        <p className="muted small">
          Bu vakitlerde namaz kılınmaz; batıştan önce yalnızca o günün ikindisi kılınabilir. Süreler yaklaşıktır: Diyanet doğuştan
          sonra ve batıştan önce 40–50 dakika, öğleden önce 10 dakika der.
        </p>
      </section>

      <a className="namaz-card namaz-kaza-link" href="#kaza">
        <span>Kaza Takibi</span>
        <span className="muted small">Kılınamayan namazları sayın</span>
      </a>

      <p className="namaz-source muted small">
        {official
          ? 'Kaynak: Diyanet İşleri Başkanlığı'
          : source.kind === 'diyanet'
            ? 'Diyanet tablosunda olmayan gün: Diyanet yöntemiyle hesaplandı.'
            : 'Diyanet yöntemiyle bu cihazda hesaplandı.'}
        {status === 'loading' && ' · güncelleniyor…'}
        {source.kind === 'konum' && (
          <>
            {' '}
            <button type="button" className="link" onClick={() => setPicking(true)}>
              Resmî vakitler için Diyanet şehri seçin
            </button>
          </>
        )}
      </p>

      <Ayarlar settings={settings} onChange={(adjust) => save({ ...settings, adjust })} base={todayTimes.times} tz={tz} />
    </div>
  )
}

/** Moving a time by a few minutes, to match one's own mosque. */
function Ayarlar({
  settings,
  onChange,
  base,
  tz,
}: {
  settings: NamazSettings
  onChange: (a: NamazSettings['adjust']) => void
  base: Record<VakitKey, Date>
  tz: string
}) {
  const { adjust } = settings
  const moved = VAKITLER.some(({ key }) => adjust[key] !== 0)
  const step = (key: VakitKey, by: number) => {
    const n = Math.max(-ADJUST_MAX, Math.min(ADJUST_MAX, adjust[key] + by))
    onChange({ ...adjust, [key]: n })
  }
  return (
    <details className="namaz-ayar namaz-card">
      <summary>
        Vakitleri ayarla
        {moved && <span className="namaz-ayar-on">ayarlı</span>}
      </summary>
      <p className="muted small">Camiinizin vakitlerine uydurmak için dakika ekleyin ya da çıkarın.</p>
      <ul>
        {VAKITLER.map(({ key, name }) => (
          <li key={key}>
            <span className="namaz-ayar-name">{name}</span>
            <span className="namaz-ayar-time">{clockIn(base[key], tz)}</span>
            <span className="namaz-ayar-step">
              <button type="button" className="icon-button" aria-label={`${name} bir dakika erken`} onClick={() => step(key, -1)} disabled={adjust[key] <= -ADJUST_MAX}>
                <Minus size={15} />
              </button>
              <output aria-live="polite">{adjust[key] > 0 ? `+${adjust[key]}` : adjust[key]} dk</output>
              <button type="button" className="icon-button" aria-label={`${name} bir dakika geç`} onClick={() => step(key, 1)} disabled={adjust[key] >= ADJUST_MAX}>
                <Plus size={15} />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {moved && (
        <button type="button" className="ghost small" onClick={() => onChange({ ...NO_ADJUST })}>
          <RotateCcw size={14} aria-hidden="true" />
          Sıfırla
        </button>
      )}
    </details>
  )
}
