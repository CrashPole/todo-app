// The Shelf: books, podcasts and audiobooks the owner wants, is reading or listening to, and has
// finished. At the top, the suggestion of the week with its reason, always a real title found in
// Open Library or the Apple Podcasts directory (see supabase/functions/shelf-suggest).
import { weekStart, type ItemRow } from '@kuteos/core'
import { Check, ExternalLink, Headphones, Pencil, Play, Plus, RefreshCw, Undo2 } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ItemEditor } from '../components/Item.tsx'
import { Listen } from '../components/Listen.tsx'
import { Tray } from '../components/Tray.tsx'
import { statusPatch } from '../lib/logic.ts'
import {
  BOOK_FORMATS,
  bookAuthor,
  bookFormat,
  bookStatus,
  bookUrl,
  creditLine,
  FORMAT_LABELS,
  onShelf,
  parseBookLine,
  readPick,
  SHELF_STATUSES,
  shelfCounts,
  shelfList,
  SOURCE_LABELS,
  spotifySearchUrl,
  statusLabel,
  type BookFormat,
  type ShelfPick,
  type ShelfStatus,
} from '../lib/shelf.ts'
import { addBook, habitToday, updateItem, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'

const EMPTY: Record<ShelfStatus, string> = {
  want: 'Nothing on the list yet. Add a book or a podcast above, or put "read Dune" in the dump box.',
  reading: 'Nothing under way. Start something from Want.',
  done: 'Books and shows you finish land here, and shape the suggestion of the week.',
}

type PickState = { status: 'loading' | 'ok' | 'none' | 'failed' | 'offline'; pick: ShelfPick | null }

/** The week's suggestion, fetched once per week key; `another` asks for a different one. */
function usePick(week: string) {
  const [state, setState] = useState<PickState>({ status: 'loading', pick: null })
  const [asking, setAsking] = useState(false)

  const load = async (another: boolean) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setState((s) => ({ ...s, status: s.pick ? 'ok' : 'offline' }))
      return
    }
    try {
      const { data, error } = await supabase.functions.invoke('shelf-suggest', { body: { week, another } })
      if (error) throw error
      const pick = readPick(data)
      setState({ status: pick ? 'ok' : 'none', pick })
    } catch {
      setState((s) => ({ status: s.pick ? 'ok' : 'failed', pick: s.pick }))
    }
  }

  useEffect(() => {
    setState({ status: 'loading', pick: null })
    void load(false)
  }, [week])

  const another = async () => {
    setAsking(true)
    await load(true)
    setAsking(false)
  }
  return { ...state, asking, another }
}

function Suggestion({ items }: { items: ItemRow[] }) {
  const week = weekStart(habitToday())
  const { status, pick, asking, another } = usePick(week)
  const [adding, setAdding] = useState(false)
  const kept = pick ? onShelf(items, pick.title) : false

  const keep = async () => {
    if (!pick) return
    setAdding(true)
    await addBook({ title: pick.title, author: pick.creator, format: pick.format, url: pick.url })
    setAdding(false)
  }

  return (
    <section className="shelf-pick" aria-labelledby="shelf-pick-heading">
      <p className="shelf-pick-label" id="shelf-pick-heading">
        Suggestion of the week
      </p>
      {status === 'loading' && <p className="muted small">Looking for something you'll like…</p>}
      {status === 'offline' && <p className="muted small">Offline. The suggestion comes back when you're online.</p>}
      {status === 'failed' && <p className="muted small">Couldn't fetch a suggestion right now. Try again later.</p>}
      {status === 'none' && (
        <p className="muted small">
          Nothing to suggest yet. Finish a book, save a few quotes, or add your interests in Settings.
        </p>
      )}
      {pick && (
        <div className="shelf-pick-body">
          {pick.cover_url && <img className="shelf-cover" src={pick.cover_url} alt="" loading="lazy" referrerPolicy="no-referrer" />}
          <div>
            <a className="article-title" href={pick.url} target="_blank" rel="noreferrer noopener">
              {pick.title}
            </a>
            <p className="muted small">
              {[FORMAT_LABELS[pick.format], creditLine(pick.format, pick.creator)].filter(Boolean).join(' · ')}
            </p>
            <p className="shelf-reason">{pick.reason}</p>
            <div className="article-actions">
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
              <button type="button" className="ghost small" disabled={asking} onClick={() => void another()}>
                <RefreshCw size={14} />
                {asking ? 'Looking…' : 'Another one'}
              </button>
              <a className="ghost small" href={pick.url} target="_blank" rel="noreferrer noopener">
                <ExternalLink size={14} />
                {SOURCE_LABELS[pick.source]}
              </a>
              <SpotifyLink title={pick.title} creator={pick.creator} format={pick.format} />
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function BookForm() {
  const [line, setLine] = useState('')
  const [format, setFormat] = useState<BookFormat>('book')
  const [busy, setBusy] = useState(false)
  const parsed = parseBookLine(line)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!parsed.title || busy) return
    setBusy(true)
    const id = await addBook({ title: parsed.title, author: parsed.author, format })
    setBusy(false)
    if (id) setLine('')
  }

  return (
    <form className="editor shelf-form" aria-label="Add to the shelf" onSubmit={submit}>
      <label className="field">
        <span>Title</span>
        <input
          value={line}
          placeholder={format === 'podcast' ? 'e.g. Hardcore History — Dan Carlin' : 'e.g. Dune — Frank Herbert'}
          onChange={(e) => setLine(e.target.value)}
        />
      </label>
      <div className="editor-actions">
        <nav className="chips" aria-label="Format">
          {BOOK_FORMATS.map((f) => (
            <button
              key={f}
              type="button"
              className="chip cat-tab"
              aria-pressed={f === format}
              aria-current={f === format ? 'true' : undefined}
              onClick={() => setFormat(f)}
            >
              {FORMAT_LABELS[f]}
            </button>
          ))}
        </nav>
        <button type="submit" className="keep" disabled={busy || !parsed.title}>
          <Plus size={14} strokeWidth={2.4} />
          Add
        </button>
      </div>
    </form>
  )
}

/** Finds it on Spotify: the podcast, the audiobook, or a book's audiobook version. */
function SpotifyLink({ title, creator, format }: { title: string; creator: string | null; format: BookFormat }) {
  const what = format === 'podcast' ? 'this podcast' : format === 'audiobook' ? 'this audiobook' : 'an audiobook of this book'
  return (
    <a className="ghost small" href={spotifySearchUrl(title, creator)} target="_blank" rel="noreferrer noopener" title={`Look for ${what} on Spotify`}>
      <Headphones size={14} />
      Spotify
    </a>
  )
}

function BookCard({ item }: { item: ItemRow }) {
  const [editing, setEditing] = useState(false)
  const format = bookFormat(item)
  const status = bookStatus(item)
  const url = bookUrl(item)
  const meta = [FORMAT_LABELS[format], creditLine(format, bookAuthor(item))].filter(Boolean).join(' · ')
  const move = (to: ShelfStatus) => void updateItem(item.id, statusPatch(item, to))
  return (
    <li className="article book">
      {url ? (
        <a className="article-title" href={url} target="_blank" rel="noreferrer noopener">
          {item.title}
        </a>
      ) : (
        <span className="article-title">{item.title}</span>
      )}
      <p className="muted small">{meta}</p>
      {item.body && <p className="article-body">{item.body}</p>}
      <div className="article-actions">
        {status === 'want' && (
          <button type="button" className="ghost small" onClick={() => move('reading')}>
            <Play size={14} />
            Start
          </button>
        )}
        {status !== 'done' && (
          <button type="button" className="ghost small" onClick={() => move('done')}>
            <Check size={14} />
            Finished
          </button>
        )}
        {status !== 'want' && (
          <button type="button" className="ghost small" onClick={() => move(status === 'done' ? 'reading' : 'want')}>
            <Undo2 size={14} />
            {status === 'done' ? `Back to ${statusLabel('reading', format)}` : 'Back to Want'}
          </button>
        )}
        <label className="ghost small chip-select shelf-format">
          {FORMAT_LABELS[format]}
          <select
            aria-label="Format"
            value={format}
            onChange={(e) => void updateItem(item.id, { data: { ...item.data, format: e.target.value } })}
          >
            {BOOK_FORMATS.map((f) => (
              <option key={f} value={f}>
                {FORMAT_LABELS[f]}
              </option>
            ))}
          </select>
        </label>
        {status !== 'done' && <SpotifyLink title={item.title} creator={bookAuthor(item)} format={format} />}
        <button type="button" className="ghost small" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          <Pencil size={14} />
          Edit
        </button>
      </div>
      {editing && <ItemEditor item={item} onClose={() => setEditing(false)} />}
    </li>
  )
}

export function ShelfView() {
  const { items, ready } = useAppState()
  const [status, setStatus] = useState<ShelfStatus>('want')
  const counts = useMemo(() => shelfCounts(items), [items])
  const shown = useMemo(() => shelfList(items, status), [items, status])

  return (
    <section className="reading-view shelf-view" aria-labelledby="shelf-heading">
      <div className="section-head">
        <h1 id="shelf-heading" className="page-title">Shelf</h1>
      </div>
      <Tray kinds={['book']} />
      <Suggestion items={items} />
      <Listen items={items} />
      <BookForm />
      <nav className="cat-tabs" aria-label="Shelf status">
        {SHELF_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            className="chip cat-tab"
            aria-current={s === status ? 'true' : undefined}
            onClick={() => setStatus(s)}
          >
            {s === 'reading' ? 'Reading & listening' : statusLabel(s)}
            {counts[s] > 0 && <span className="count">{counts[s]}</span>}
          </button>
        ))}
      </nav>
      {shown.length === 0 && ready && <p className="empty">{EMPTY[status]}</p>}
      <ul className="items">
        {shown.map((item) => (
          <BookCard key={item.id} item={item} />
        ))}
      </ul>
    </section>
  )
}
