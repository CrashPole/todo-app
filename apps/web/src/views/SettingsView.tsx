// Settings: time zone, morning and evening times, reminders, research interests and news feeds.
// Each field saves on its own (the select and the feed list at once, text when you
// leave the field), so there is no Save button to forget.
import { Plus, X } from 'lucide-react'
import { useId, useMemo, useState, type FormEvent } from 'react'
import { FeedSuggestions } from '../components/News.tsx'
import { Reminders } from '../components/Reminders.tsx'
import { suggestionName } from '../lib/news.ts'
import {
  addFeed,
  cleanFeedUrl,
  deviceTimeZone,
  feedList,
  feedProblem,
  isTime,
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
          Keywords, a few paper titles you liked, and optionally your ORCID iD. Used to pick papers for you.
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
  const msgId = useId()
  const problem = feedProblem(feeds, text)
  const shown = tried && text.trim() ? problem : null

  const add = (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    const url = cleanFeedUrl(text)
    if (problem || !url) return
    onChange([...feeds, url])
    setText('')
    setTried(false)
  }

  return (
    <div className="settings-group">
      <h3 id="feeds-heading">News feeds</h3>
      <p className="muted small">
        RSS or Atom addresses of the publishers you want headlines from, on Today and in Read. A
        publisher's home page works too if it names its feed.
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
                onClick={() => onChange(removeFeed(feeds, url))}
              >
                <X size={16} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No feeds yet.</p>
      )}
      <FeedSuggestions feeds={feeds} onAdd={(url) => onChange(addFeed(feeds, url))} />
      <form className="settings-add" onSubmit={add} aria-label="Add a news feed">
        <label className="field">
          <span>Feed address</span>
          <input
            type="text"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder="https://example.com/feed.xml"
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
      </form>
      {shown && (
        <p id={msgId} className="form-msg" role="alert">
          {shown}
        </p>
      )}
    </div>
  )
}
