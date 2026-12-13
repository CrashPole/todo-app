// Settings: time zone, morning and evening times, reminders, research interests and news feeds.
// Each field saves on its own (the select and the feed list at once, text when you
// leave the field), so there is no Save button to forget.
import { Plus, Upload, X } from 'lucide-react'
import { useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { FeedSuggestions } from '../components/News.tsx'
import { Reminders } from '../components/Reminders.tsx'
import { suggestionName } from '../lib/news.ts'
import {
  addFeed,
  cleanFeedUrl,
  deviceTimeZone,
  FEEDS_MAX,
  feedList,
  feedProblem,
  isTime,
  mergeFeeds,
  parseOpml,
  RESEARCH_MAX,
  removeFeed,
  supportedTimeZones,
  timeZoneOptions,
  toTimeInput,
  type ProfileEdit,
} from '../lib/profile.ts'
import { updateProfile, useAppState } from '../lib/store.ts'
import { BUILD } from '../lib/update.ts'

/** A text field that shows the saved value until edited, and saves when you leave it. */
function useDraft(saved: string, save: (value: string) => void) {
  const [draft, setDraft] = useState<string | null>(null)
  return {
    value: draft ?? saved,
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onBlur: () => {
      if (draft !== null && draft !== saved) save(draft)
      setDraft(null)
    },
  }
}

export function SettingsView() {
  const { profile, fresh } = useAppState()

  if (!profile) {
    return (
      <section aria-labelledby="settings-heading">
        <div className="section-head">
          <h1 id="settings-heading" className="page-title">Settings</h1>
        </div>
        <p className="empty">
          {fresh ? "Settings aren't available yet. The database migration needs to be applied first." : 'Loading…'}
        </p>
      </section>
    )
  }
  return <SettingsForm key={profile.user_id} />
}

function SettingsForm() {
  const profile = useAppState().profile!
  const device = deviceTimeZone()
  const zones = useMemo(() => timeZoneOptions(supportedTimeZones(), device, profile.time_zone), [device, profile.time_zone])
  const save = (edit: ProfileEdit) => void updateProfile(edit)
  const morning = useDraft(toTimeInput(profile.morning_time), (v) => isTime(v) && save({ morning_time: v }))
  const evening = useDraft(toTimeInput(profile.evening_time), (v) => isTime(v) && save({ evening_time: v }))
  const interests = useDraft(profile.research_interests, (v) => save({ research_interests: v }))
  const hintId = useId()

  return (
    <section aria-labelledby="settings-heading" className="settings">
      <div className="section-head">
        <h1 id="settings-heading" className="page-title">Settings</h1>
      </div>

      <div className="settings-group">
        <label className="field">
          <span>Time zone</span>
          <select value={profile.time_zone} onChange={(e) => save({ time_zone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z === device ? `${z.replaceAll('_', ' ')} (this device)` : z.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        {profile.time_zone !== device && (
          <p className="muted small">
            This device is set to {device.replaceAll('_', ' ')}.{' '}
            <button type="button" className="link" onClick={() => save({ time_zone: device })}>
              Use that
            </button>
          </p>
        )}
      </div>

      <div className="settings-group editor-grid">
        <label className="field">
          <span>Morning</span>
          <input type="time" required {...morning} />
        </label>
        <label className="field">
          <span>Evening</span>
          <input type="time" required {...evening} />
        </label>
      </div>

      <Reminders morningTime={profile.morning_time} eveningTime={profile.evening_time} />

      <div className="settings-group">
        <label className="field">
          <span>Research interests</span>
          <textarea rows={5} maxLength={RESEARCH_MAX} aria-describedby={hintId} {...interests} />
        </label>
        <p id={hintId} className="muted small">
          Keywords, a few paper titles you liked, and optionally your ORCID iD. Used to pick papers, books and podcasts for you.
        </p>
      </div>

      <Feeds feeds={feedList(profile.news_feeds)} onChange={(news_feeds) => save({ news_feeds })} />

      <p className="muted small settings-version">Version {BUILD}</p>
    </section>
  )
}

function Feeds({ feeds, onChange }: { feeds: string[]; onChange: (feeds: string[]) => void }) {
  const [text, setText] = useState('')
  const [tried, setTried] = useState(false)
  const [importNote, setImportNote] = useState<{ ok: boolean; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const msgId = useId()
  const problem = feedProblem(feeds, text)
  const shown = tried && text.trim() ? problem : null

  const add = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    setImportNote(null)
    const url = cleanFeedUrl(text)
    if (problem || !url) return
    onChange([...feeds, url])
    setText('')
    setTried(false)
  }

  const onOpml = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (file.size > 2_000_000) {
      setImportNote({ ok: false, text: 'That file is too large to be an OPML list.' })
      return
    }
    try {
      const urls = parseOpml(await file.text())
      if (urls.length === 0) {
        setImportNote({ ok: false, text: 'No RSS or Atom feeds found in that OPML file.' })
        return
      }
      const res = mergeFeeds(feeds, urls)
      if (res.added > 0) onChange(res.feeds)
      if (res.added === 0 && res.capped === 0) {
        setImportNote({ ok: true, text: `All ${res.skipped} ${res.skipped === 1 ? 'feed is' : 'feeds are'} already on your list.` })
        return
      }
      if (res.added === 0 && res.skipped === 0) {
        setImportNote({ ok: false, text: `You're already at the ${FEEDS_MAX}-feed limit.` })
        return
      }
      const parts = [`Added ${res.added} ${res.added === 1 ? 'feed' : 'feeds'}`]
      if (res.skipped > 0) parts.push(`${res.skipped} already followed`)
      if (res.capped > 0) parts.push(`${res.capped} skipped at the limit`)
      setImportNote({ ok: res.added > 0, text: `${parts.join(' · ')}.` })
    } catch {
      setImportNote({ ok: false, text: "Couldn't read that OPML file." })
    }
  }

  return (
    <div className="settings-group">
      <h3 id="feeds-heading">News & newsletters</h3>
      <p className="muted small">
        RSS, Atom or Substack addresses (e.g. name.substack.com) for headlines on Today and in Read. A
        publisher's home page works too if it names its feed, or import an OPML list.
      </p>
      {feeds.length > 0 ? (
        <ul className="settings-feeds" aria-labelledby="feeds-heading">
          {feeds.map((url) => (
            <li key={url}>
              <span className="settings-feed-url">{suggestionName(url) ?? url}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove ${url}`}
                onClick={() => {
                  setImportNote(null)
                  onChange(removeFeed(feeds, url))
                }}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No feeds yet.</p>
      )}
      <FeedSuggestions
        feeds={feeds}
        onAdd={(url) => {
          setImportNote(null)
          onChange(addFeed(feeds, url))
        }}
      />
      <form className="settings-add" onSubmit={add} aria-label="Add a news or newsletter feed">
        <label className="field">
          <span>Feed or Substack address</span>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://example.substack.com"
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-invalid={shown ? true : undefined}
            aria-describedby={shown ? msgId : undefined}
          />
        </label>
        <button type="submit" className="primary">
          <Plus size={16} />
          Add
        </button>
        <input ref={fileRef} type="file" accept=".opml,.xml,text/xml,application/xml" hidden onChange={(e) => void onOpml(e)} />
        <button type="button" className="ghost" onClick={() => fileRef.current?.click()}>
          <Upload size={15} />
          Import OPML
        </button>
      </form>
      {shown && (
        <p id={msgId} className="form-msg" role="alert">
          {shown}
        </p>
      )}
      {importNote && (
        <p className={importNote.ok ? 'form-msg ok' : 'form-msg'} role="status">
          {importNote.text}
        </p>
      )}
    </div>
  )
}
