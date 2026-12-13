// "On Spotify" on Read → Shelf: audiobooks of the books on the list, episodes about them, and
// podcasts for the interests in Settings, from the owner's own Spotify account. Hidden until the
// `spotify` function is set up; a quiet Connect card until the account is linked.
//
// Connecting is a plain link (target=_blank), fetched ahead: the iPhone app only opens windows
// straight from a tap, and the sign-in ends in the browser, so the card checks again whenever
// Kuteos comes back into view.

import type { ItemRow } from '@kuteos/core'
import { Check, Headphones, Plus, RefreshCw, Unplug } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { onShelf } from '../lib/shelf.ts'
import {
  booksKey,
  CACHE_KEY,
  episodeMeta,
  listenBooks,
  readCache,
  readListen,
  worthKeeping,
  writeCache,
  type Listen as ListenData,
  type ListenShow,
} from '../lib/spotify.ts'
import { addBook, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'

const LINK_MS = 10 * 60_000

type State = { status: 'loading' } | { status: 'off' } | { status: 'ready'; data: ListenData; refreshing: boolean }

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function Listen({ items }: { items: ItemRow[] }) {
  const { profile, fresh } = useAppState()
  const profileReady = profile !== null || fresh
  const interests = profile?.research_interests ?? ''
  const books = useMemo(() => listenBooks(items), [items])
  const key = booksKey(books, interests)
  const booksRef = useRef(books)
  booksRef.current = books
  const [state, setState] = useState<State>({ status: 'loading' })

  const load = useCallback(
    async (fresh: boolean) => {
      if (!fresh) {
        const cached = readCache(storage()?.getItem(CACHE_KEY) ?? null, key)
        if (cached) {
          setState({ status: 'ready', data: cached, refreshing: false })
          return
        }
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setState((s) => (s.status === 'ready' ? s : { status: 'off' }))
        return
      }
      setState((s) => (s.status === 'ready' ? { ...s, refreshing: true } : s))
      try {
        const { data, error } = await supabase.functions.invoke('spotify', { body: { op: 'listen', books: booksRef.current, fresh } })
        if (error) throw error
        const listen = readListen(data)
        if (!listen) throw new Error('bad answer')
        if (listen.connected && worthKeeping(listen)) storage()?.setItem(CACHE_KEY, writeCache(key, listen))
        else storage()?.removeItem(CACHE_KEY)
        setState({ status: 'ready', data: listen, refreshing: false })
      } catch {
        // Not set up on this server, or Spotify is down: keep what is shown, or stay out of the way.
        setState((s) => (s.status === 'ready' ? { ...s, refreshing: false } : { status: 'off' }))
      }
    },
    [key],
  )

  useEffect(() => {
    if (!profileReady) return
    void load(false)
  }, [load, profileReady])

  // Back from signing in (or from Spotify's settings): check again.
  const waiting = state.status === 'ready' && state.data.configured && !state.data.connected
  useEffect(() => {
    if (!waiting) return
    const again = () => {
      if (document.visibilityState === 'visible') void load(true)
    }
    document.addEventListener('visibilitychange', again)
    window.addEventListener('focus', again)
    return () => {
      document.removeEventListener('visibilitychange', again)
      window.removeEventListener('focus', again)
    }
  }, [waiting, load])

  if (state.status !== 'ready' || !state.data.configured) return null
  if (!state.data.connected) return <Connect />

  const { data, refreshing } = state
  const titles = new Map(books.map((b) => [b.id, b.title]))
  const found = data.books.filter((b) => titles.has(b.id) && (b.audiobook || b.episodes.length > 0))

  const disconnect = async () => {
    if (!window.confirm('Disconnect Spotify? Kuteos forgets its access; you can connect again any time.')) return
    await supabase.functions.invoke('spotify', { body: { op: 'disconnect' } }).catch(() => null)
    storage()?.removeItem(CACHE_KEY)
    setState({ status: 'ready', data: { configured: true, connected: false }, refreshing: false })
  }

  return (
    <section className="listen" aria-labelledby="listen-heading">
      <div className="listen-head">
        <p className="shelf-pick-label" id="listen-heading">
          <Headphones size={13} aria-hidden="true" />
          On Spotify
        </p>
        <button type="button" className="icon-button" aria-label="Look again" title="Look again" disabled={refreshing} onClick={() => void load(true)}>
          <RefreshCw size={15} className={refreshing ? 'spin' : undefined} />
        </button>
      </div>

      {books.length === 0 ? (
        <p className="muted small">Add books to Want or Reading and their audiobooks show here.</p>
      ) : found.length === 0 ? (
        <p className="muted small">No audiobooks or episodes on Spotify for the books on your list yet.</p>
      ) : (
        <ul className="listen-books">
          {found.map((b) => (
            <li key={b.id} className="listen-book">
              <p className="listen-book-title">{titles.get(b.id)}</p>
              {b.audiobook && (
                <a className="listen-link" href={b.audiobook.url} target="_blank" rel="noreferrer noopener">
                  {b.audiobook.image ? <img src={b.audiobook.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="listen-art" />}
                  <span>
                    <span className="listen-kind">Audiobook</span>
                    <span className="listen-name">{b.audiobook.name}</span>
                    {b.audiobook.by && <span className="muted small">{b.audiobook.by}</span>}
                  </span>
                </a>
              )}
              {b.episodes.map((e) => (
                <a key={e.url} className="listen-link" href={e.url} target="_blank" rel="noreferrer noopener">
                  {e.image ? <img src={e.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="listen-art" />}
                  <span>
                    <span className="listen-kind">Episode</span>
                    <span className="listen-name">{e.name}</span>
                    {episodeMeta(e) && <span className="muted small">{episodeMeta(e)}</span>}
                  </span>
                </a>
              ))}
            </li>
          ))}
        </ul>
      )}

      <p className="listen-sub">Podcasts for your interests</p>
      {data.shows.length === 0 ? (
        <p className="muted small">None yet. The interests in Settings shape these picks.</p>
      ) : (
        <ul className="listen-shows">
          {data.shows.map((s) => (
            <ShowCard key={s.id} show={s} kept={onShelf(items, s.name)} />
          ))}
        </ul>
      )}

      {data.failed > 0 && (
        <p className="muted small listen-problem">
          Spotify turned down {data.failed === 1 ? 'a search' : `${data.failed} searches`} just now, so this may be missing things. Look again in a while.
          {data.reason && <span className="listen-reason">Spotify said: {data.reason}</span>}
        </p>
      )}

      <div className="listen-foot">
        <span className="muted small">Spotify sees your list's titles and authors and your interests, nothing else.</span>
        <button type="button" className="ghost small" onClick={() => void disconnect()}>
          <Unplug size={14} />
          Disconnect
        </button>
      </div>
    </section>
  )
}

function ShowCard({ show, kept }: { show: ListenShow; kept: boolean }) {
  const [adding, setAdding] = useState(false)
  const keep = async () => {
    setAdding(true)
    await addBook({ title: show.name, author: null, format: 'podcast', url: show.url })
    setAdding(false)
  }
  return (
    <li className="listen-show">
      {show.image ? <img src={show.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="listen-art" />}
      <div>
        <a className="listen-name" href={show.url} target="_blank" rel="noreferrer noopener">
          {show.name}
        </a>
        <span className="listen-topic">{show.topic}</span>
        {show.about && <p className="listen-about">{show.about}</p>}
        {kept ? (
          <span className="ghost small shelf-kept">
            <Check size={14} />
            On your shelf
          </span>
        ) : (
          <button type="button" className="ghost small" disabled={adding} onClick={() => void keep()}>
            <Plus size={14} />
            Add to Want
          </button>
        )}
      </div>
    </li>
  )
}

/** The Connect card: a fresh sign-in link, fetched ahead and renewed before it runs out. */
function Connect() {
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [opened, setOpened] = useState(false)

  useEffect(() => {
    let live = true
    const fetchLink = async () => {
      try {
        const { data, error } = await supabase.functions.invoke('spotify', { body: { op: 'start' } })
        const next = (data as { url?: unknown } | null)?.url
        if (error || typeof next !== 'string' || !next.startsWith('https://accounts.spotify.com/')) throw new Error('no link')
        if (live) {
          setUrl(next)
          setFailed(false)
        }
      } catch {
        if (live) setFailed(true)
      }
    }
    void fetchLink()
    const timer = window.setInterval(() => void fetchLink(), LINK_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [])

  return (
    <section className="listen listen-connect" aria-labelledby="listen-heading">
      <p className="shelf-pick-label" id="listen-heading">
        <Headphones size={13} aria-hidden="true" />
        On Spotify
      </p>
      <p className="small">Audiobooks of the books on your list, episodes about them, and podcasts for your interests.</p>
      <div className="article-actions">
        {url ? (
          <a className="primary listen-go" href={url} target="_blank" rel="noreferrer noopener" onClick={() => setOpened(true)}>
            Connect Spotify
          </a>
        ) : (
          <span className="muted small">{failed ? "Couldn't reach Kuteos's Spotify link. Try again later." : 'Getting the link…'}</span>
        )}
      </div>
      <p className="muted small">
        {opened
          ? 'Finish in the Spotify tab, then come back here.'
          : 'Spotify sees only your list’s titles and authors and the interests in Settings.'}
      </p>
    </section>
  )
}
