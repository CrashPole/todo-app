// News: the headlines block on Today and the News page in Read (#news).
// Headlines come from the `news` Edge Function, which reads the feeds chosen in Settings into a
// shared cache. Titles and summaries are rendered as text, links only when they are http(s).
// Failures and being offline get one quiet line, never an error wall.
import { BookmarkCheck, BookmarkPlus, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  activeNewsFilter,
  ageText,
  failingFeeds,
  FILTER_NEWS,
  FILTER_NEWSLETTERS,
  filterHeadlines,
  headlines,
  isNewsletterFeed,
  NEWS_KEY,
  NEWS_REFRESH_MS,
  type NewsFeed,
  readFeeds,
  readNews,
  savedLinks,
  type ShownHeadline,
  sourceName,
  SUGGESTED_FEEDS,
  TODAY_HEADLINES,
} from '../lib/news.ts'
import { deviceTimeZone, feedList } from '../lib/profile.ts'
import { addArticle, updateProfile, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'
import { showToast } from '../lib/toast.ts'

type Status = 'loading' | 'ok' | 'offline' | 'failed'

interface Saved {
  key: string
  at: number
  feeds: NewsFeed[]
}

const NEWS_EVENT = 'kuteos:news'

function readSaved(): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(NEWS_KEY) ?? 'null') as Saved | null
    if (!s || typeof s.key !== 'string' || typeof s.at !== 'number') return null
    return { key: s.key, at: s.at, feeds: readFeeds(s.feeds) }
  } catch {
    return null
  }
}

function writeSaved(saved: Saved): void {
  try {
    localStorage.setItem(NEWS_KEY, JSON.stringify(saved))
  } catch {
    // Private mode or full storage: the headlines last this session only.
  }
}

/** Asks the function; if it can't be reached, reads the cached rows the user may see directly. */
async function loadFeeds(followed: string[]): Promise<NewsFeed[] | null> {
  try {
    const { data, error } = await supabase.functions.invoke('news', { body: {} })
    const feeds = error ? null : readNews(data)
    if (feeds) return feeds
  } catch {
    // fall through to the table
  }
  const { data, error } = await supabase
    .from('news_feed_cache')
    .select('url, title, site, items, fetched_at, error')
    .in('url', followed)
  return error ? null : readFeeds(data)
}

/** The followed feeds' headlines: from this device's copy, refreshed every half hour while visible. */
function useNews(): { feeds: NewsFeed[]; followed: string[]; status: Status; hasProfile: boolean } {
  const { profile } = useAppState()
  const followed = useMemo(() => feedList(profile?.news_feeds), [profile?.news_feeds])
  const key = followed.join('\n')
  const [saved, setSaved] = useState<Saved | null>(() => readSaved())
  const [status, setStatus] = useState<Status>('loading')

  useEffect(() => {
    if (!profile) return
    if (followed.length === 0) {
      setStatus('ok')
      return
    }
    let alive = true
    const load = async (force = false) => {
      const last = readSaved()
      if (last?.key === key && !force && Date.now() - last.at < NEWS_REFRESH_MS) {
        setSaved(last)
        setStatus('ok')
        return
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus('offline')
        return
      }
      const feeds = await loadFeeds(followed)
      if (!alive) return
      if (!feeds) {
        setStatus(navigator.onLine === false ? 'offline' : 'failed')
        return
      }
      const next = { key, at: Date.now(), feeds }
      writeSaved(next)
      setSaved(next)
      setStatus('ok')
      window.dispatchEvent(new Event(NEWS_EVENT))
    }
    void load()
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load(true)
    }, NEWS_REFRESH_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }
    // The tile and the page share this device's copy.
    const onOther = () => {
      const last = readSaved()
      if (alive && last) setSaved(last)
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    window.addEventListener(NEWS_EVENT, onOther)
    return () => {
      alive = false
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
      window.removeEventListener(NEWS_EVENT, onOther)
    }
    // The key is the list of followed feeds, all the fetch depends on.
  }, [key, !!profile])

  // Feeds dropped in Settings disappear at once; new ones show when they arrive.
  return { feeds: saved?.feeds ?? [], followed, status, hasProfile: !!profile }
}

function quietNote(status: Status, any: boolean): string | null {
  if (status === 'offline') return any ? 'Offline. Showing the last headlines.' : "The news shows when you're back online."
  if (status === 'failed') return any ? "Couldn't refresh the news." : "The news isn't reachable just now."
  return null
}

function SaveButton({ headline, saved }: { headline: ShownHeadline; saved: boolean }) {
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const id = await addArticle({ title: headline.title, url: headline.url, site: headline.source, summary: headline.summary })
    setBusy(false)
    if (id) showToast('Saved to your reading list')
  }
  return saved ? (
    <span className="news-saved small">
      <BookmarkCheck size={14} />
      Saved
    </span>
  ) : (
    <button type="button" className="ghost small" disabled={busy} onClick={() => void save()} aria-label={`Save “${headline.title}” to your reading list`}>
      <BookmarkPlus size={14} />
      Save
    </button>
  )
}

function HeadlineRow({ headline, saved, now, zone, withSummary }: {
  headline: ShownHeadline
  saved: boolean
  now: Date
  zone: string
  withSummary?: boolean
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const age = ageText(headline.published, now, zone)
  const showThumb = Boolean(headline.image && failedSrc !== headline.image)
  return (
    <li className={showThumb ? 'news-item has-thumb' : 'news-item'}>
      <div className="news-item-body">
        <a className="news-title" href={headline.url} target="_blank" rel="noreferrer noopener">
          {headline.title}
        </a>
        <div className="news-meta muted small">
          <span>{headline.source}</span>
          {age && <span>{age}</span>}
          <SaveButton headline={headline} saved={saved} />
        </div>
        {withSummary && headline.summary && <p className="news-summary">{headline.summary}</p>}
      </div>
      {showThumb && (
        <a className="news-thumb-link" href={headline.url} target="_blank" rel="noreferrer noopener" tabIndex={-1} aria-hidden="true">
          <img
            className="news-thumb"
            src={headline.image!}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailedSrc(headline.image)}
          />
        </a>
      )}
    </li>
  )
}

/** The newest few headlines on Today, with thumbnails when available. */
export function NewsTile() {
  const { items, profile, ready } = useAppState()
  const { feeds, followed, status } = useNews()
  const now = new Date()
  const zone = profile?.time_zone ?? deviceTimeZone()
  const list = useMemo(() => headlines(feeds, followed, TODAY_HEADLINES), [feeds, followed])
  const saved = useMemo(() => savedLinks(items), [items])
  const note = quietNote(status, list.length > 0)
  return (
    <section className="today-panel news-tile" aria-labelledby="today-news-heading">
      <div className="section-head">
        <h2 id="today-news-heading">News</h2>
        <a className="muted small" href="#news">
          All news
        </a>
      </div>
      {followed.length === 0 ? (
        ready && (
          <p className="empty">
            No news feeds yet. <a href="#news">Choose publishers</a> to see headlines here.
          </p>
        )
      ) : list.length > 0 ? (
        <ul className="news-list">
          {list.map((h) => (
            <HeadlineRow key={h.url} headline={h} saved={saved.has(h.url)} now={now} zone={zone} />
          ))}
        </ul>
      ) : (
        status === 'loading' && <p className="muted small">Fetching headlines…</p>
      )}
      {followed.length > 0 && note && <p className="muted small">{note}</p>}
    </section>
  )
}

/** One-tap publishers, for an empty News page and Settings. */
export function FeedSuggestions({ feeds, onAdd }: { feeds: readonly string[]; onAdd: (url: string) => void }) {
  const left = SUGGESTED_FEEDS.filter((s) => !feeds.includes(s.url))
  if (left.length === 0) return null
  return (
    <ul className="chips news-suggestions" aria-label="Suggested publishers">
      {left.map((s) => (
        <li key={s.url}>
          <button type="button" className="chip" onClick={() => onAdd(s.url)} aria-label={`Follow ${s.name}`}>
            <Plus size={14} />
            {s.name}
          </button>
        </li>
      ))}
    </ul>
  )
}

/** The News page: every headline from the followed feeds, newest first, by publisher or kind if chosen. */
export function NewsView() {
  const { items, profile, ready } = useAppState()
  const { feeds, followed, status, hasProfile } = useNews()
  const [source, setSource] = useState<string | null>(null)
  const now = new Date()
  const zone = profile?.time_zone ?? deviceTimeZone()
  const all = useMemo(() => headlines(feeds, followed), [feeds, followed])
  const saved = useMemo(() => savedLinks(items), [items])
  const sources = useMemo(
    () =>
      feeds
        .filter((f) => followed.includes(f.url) && f.items.length > 0)
        .map((f) => ({ url: f.url, name: sourceName(f), newsletter: isNewsletterFeed(f) })),
    [feeds, followed],
  )
  const newsletterUrls = useMemo(() => new Set(sources.filter((s) => s.newsletter).map((s) => s.url)), [sources])
  const hasBothKinds = newsletterUrls.size > 0 && newsletterUrls.size < sources.length
  const activeSource = activeNewsFilter(source, sources)
  const shown = useMemo(() => filterHeadlines(all, activeSource, newsletterUrls), [all, activeSource, newsletterUrls])
  const failing = failingFeeds(feeds, followed)
  const note = quietNote(status, all.length > 0)

  return (
    <section className="news-view" aria-labelledby="news-heading">
      <div className="section-head">
        <h1 id="news-heading" className="page-title">News</h1>
        <a className="muted small" href="#settings">
          Choose publishers
        </a>
      </div>

      {hasProfile && followed.length === 0 && (
        <>
          <p className="empty">Pick a publisher or two, or add any Substack, RSS or Atom feed in Settings.</p>
          <FeedSuggestions feeds={followed} onAdd={(url) => void updateProfile({ news_feeds: [...followed, url] })} />
        </>
      )}

      {sources.length > 1 && (
        <nav className="cat-tabs" aria-label="Publishers">
          <button type="button" className="chip cat-tab" aria-current={activeSource === null ? 'true' : undefined} onClick={() => setSource(null)}>
            All
          </button>
          {hasBothKinds && (
            <>
              <button
                type="button"
                className="chip cat-tab"
                aria-current={activeSource === FILTER_NEWS ? 'true' : undefined}
                onClick={() => setSource(FILTER_NEWS)}
              >
                News
              </button>
              <button
                type="button"
                className="chip cat-tab"
                aria-current={activeSource === FILTER_NEWSLETTERS ? 'true' : undefined}
                onClick={() => setSource(FILTER_NEWSLETTERS)}
              >
                Newsletters
              </button>
            </>
          )}
          {sources.map((s) => (
            <button
              key={s.url}
              type="button"
              className="chip cat-tab"
              aria-current={activeSource === s.url ? 'true' : undefined}
              onClick={() => setSource(s.url)}
            >
              {s.name}
            </button>
          ))}
        </nav>
      )}

      {shown.length > 0 ? (
        <ul className="news-list">
          {shown.map((h) => (
            <HeadlineRow key={h.url} headline={h} saved={saved.has(h.url)} now={now} zone={zone} withSummary />
          ))}
        </ul>
      ) : (
        followed.length > 0 &&
        ready &&
        (status === 'loading' ? <p className="muted small">Fetching headlines…</p> : !note && <p className="empty">No headlines yet.</p>)
      )}

      {note && <p className="muted small">{note}</p>}
      {failing.length > 0 && (
        <ul className="news-failing muted small">
          {failing.map((f) => (
            <li key={f.name}>
              {f.name}: {f.error}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
