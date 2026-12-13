// Dini Günler: the coming religious days from Diyanet's table, each with its Hijri date and
// how long until it; and the whole list to a calendar (subscribe, or share the file).

import {
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Download,
  Moon,
  MoonStar,
  Share2,
  Soup,
  Sparkles,
  Star,
  Sunset,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { dateIn } from '../../lib/namaz.ts'
import { DINI_GUNLER, diniGunlerIcs, hicriText, ICS_FILE, longDate, untilText, upcoming, type DiniGunKey } from '../../lib/diniGunler.ts'
import { deviceZone } from '../../lib/namazPlace.ts'
import { showToast } from '../../lib/toast.ts'

const ICON: Record<DiniGunKey, LucideIcon> = {
  ucAylar: CalendarRange,
  regaib: Moon,
  mirac: Moon,
  berat: Moon,
  ramazan: MoonStar,
  kadir: Sparkles,
  ramazanArefe: Sunset,
  ramazanBayrami: Star,
  kurbanArefe: Sunset,
  kurbanBayrami: Star,
  hicriYilbasi: CalendarDays,
  asure: Soup,
  mevlid: Moon,
}

/** The calendar file's address next to the app, and the same as a subscription link. */
export function icsLinks(base: string): { https: string; webcal: string; google: string; outlook: string } {
  const https = new URL(ICS_FILE, base).href
  const webcal = https.replace(/^https?:/, 'webcal:')
  return {
    https,
    webcal,
    google: `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`,
    outlook: `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(https)}&name=${encodeURIComponent('Dini Günler')}`,
  }
}

function icsFile(): File {
  return new File([diniGunlerIcs()], ICS_FILE, { type: 'text/calendar' })
}

function download() {
  const url = URL.createObjectURL(icsFile())
  const a = document.createElement('a')
  a.href = url
  a.download = ICS_FILE
  document.body.append(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

async function share() {
  const file = icsFile()
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Dini Günler' })
      return
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return
  }
  download()
  showToast('Takvim dosyası indirildi.')
}

export function DiniGunler() {
  const [menu, setMenu] = useState(false)
  const today = dateIn(new Date(), deviceZone())
  const days = upcoming(today)
  const links = icsLinks(document.baseURI)
  const last = DINI_GUNLER[DINI_GUNLER.length - 1]!.date.slice(0, 4)

  let year = ''
  return (
    <div className="namaz-page dini">
      <header className="dini-head">
        <h1>Dini Günler</h1>
        <div className="dini-actions">
          <button
            type="button"
            className="icon-button"
            aria-label="Takvime ekle"
            aria-expanded={menu}
            title="Takvime ekle"
            onClick={() => setMenu((m) => !m)}
          >
            <CalendarPlus size={20} />
          </button>
          <button type="button" className="icon-button" aria-label="Paylaş" title="Paylaş" onClick={() => void share()}>
            <Share2 size={20} />
          </button>
        </div>
      </header>

      {menu && (
        <div className="dini-menu namaz-card">
          <p className="small">
            Takviminize abone olun: Diyanet'in {last} yılı sonuna kadarki dini günleri takviminizde görünür.
          </p>
          <a className="dini-menu-item" href={links.webcal}>
            <CalendarPlus size={16} aria-hidden="true" />
            iPhone, iPad ve Mac Takvimi
          </a>
          <a className="dini-menu-item" href={links.google} target="_blank" rel="noreferrer">
            <CalendarPlus size={16} aria-hidden="true" />
            Google Takvim
          </a>
          <a className="dini-menu-item" href={links.outlook} target="_blank" rel="noreferrer">
            <CalendarPlus size={16} aria-hidden="true" />
            Outlook
          </a>
          <button type="button" className="dini-menu-item" onClick={download}>
            <Download size={16} aria-hidden="true" />
            Dosyayı indir (.ics)
          </button>
        </div>
      )}

      {days.length === 0 ? (
        <p className="namaz-lead">Diyanet'in listesi {last} yılında bitiyor.</p>
      ) : (
        <ol className="dini-list">
          {days.map((d, i) => {
            const Icon = ICON[d.key]
            const until = untilText(today, d.date)
            const heading = d.date.slice(0, 4) !== year ? (year = d.date.slice(0, 4)) : null
            return (
              <li key={`${d.date}-${d.key}-${d.hicri[0]}`}>
                {heading && i > 0 && <h2 className="dini-year">{heading}</h2>}
                <article className={i === 0 ? 'dini-card namaz-card is-next' : 'dini-card namaz-card'}>
                  <span className="dini-icon" aria-hidden="true">
                    <Icon size={22} />
                  </span>
                  <div className="dini-text">
                    <h3 className="dini-name">{d.name}</h3>
                    <p className="dini-date">{longDate(d.date)}</p>
                    <p className="dini-hicri">{hicriText(d.hicri)}</p>
                    <span className="dini-until">{until === 'Bugün' || until === 'Yarın' ? until : `${until} sonra`}</span>
                  </div>
                </article>
              </li>
            )
          })}
        </ol>
      )}
      <p className="namaz-source muted small">Kaynak: Diyanet İşleri Başkanlığı, Dini Günler {today.slice(0, 4)}–{last}.</p>
    </div>
  )
}
