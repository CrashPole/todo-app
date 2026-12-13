// The owner's quotes: paste one in (with "— Author" read off the end), favourite it,
// archive it. The sorter files quotes from dumps here too.
import type { ItemRow } from '@kuteos/core'
import { Archive, ArchiveRestore, Check, Pencil, Star } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { ItemEditor } from '../components/Item.tsx'
import { Tray } from '../components/Tray.tsx'
import { statusPatch } from '../lib/logic.ts'
import { isArchivedQuote, isFavourite, isQuote, parseQuote, quoteCredit, quoteText, sortQuotes } from '../lib/quotes.ts'
import { addQuote, setFavourite, updateItem, useAppState } from '../lib/store.ts'

type Shelf = 'saved' | 'archived'

function QuoteForm() {
  const [text, setText] = useState('')
  const [author, setAuthor] = useState<string | null>(null)
  const [source, setSource] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const parsed = useMemo(() => parseQuote(text), [text])
  // Until the owner types in them, the author and source fields show what was read off the quote.
  const authorValue = author ?? parsed.author ?? ''
  const sourceValue = source ?? parsed.source ?? ''

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!parsed.text || busy) return
    setBusy(true)
    const id = await addQuote({ text: parsed.text, author: authorValue, source: sourceValue })
    setBusy(false)
    if (!id) return
    setText('')
    setAuthor(null)
    setSource(null)
  }

  return (
    <form className="editor quote-form" aria-label="Add a quote" onSubmit={submit}>
      <label className="field">
        <span>Quote</span>
        <textarea
          rows={3}
          value={text}
          placeholder="Paste a quote, e.g. “The obstacle is the way.” — Marcus Aurelius"
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <div className="editor-grid">
        <label className="field">
          <span>Author (optional)</span>
          <input value={authorValue} onChange={(e) => setAuthor(e.target.value)} />
        </label>
        <label className="field">
          <span>Source (optional)</span>
          <input value={sourceValue} placeholder="Book, talk, film" onChange={(e) => setSource(e.target.value)} />
        </label>
      </div>
      <div className="editor-actions">
        <button type="submit" className="keep" disabled={busy || !parsed.text}>
          <Check size={14} strokeWidth={2.4} />
          Save quote
        </button>
      </div>
    </form>
  )
}

function QuoteCard({ item }: { item: ItemRow }) {
  const [editing, setEditing] = useState(false)
  const favourite = isFavourite(item)
  const archived = isArchivedQuote(item)
  const credit = quoteCredit(item)
  return (
    <li className="article quote">
      <blockquote className="quote-text">{quoteText(item)}</blockquote>
      {credit && <p className="muted small">{credit}</p>}
      <div className="article-actions">
        <button
          type="button"
          className="ghost small"
          aria-pressed={favourite}
          onClick={() => void setFavourite(item, !favourite)}
        >
          <Star size={14} fill={favourite ? 'currentColor' : 'none'} />
          {favourite ? 'Favourite' : 'Make favourite'}
        </button>
        {archived ? (
          <button type="button" className="ghost small" onClick={() => void updateItem(item.id, statusPatch(item, 'saved'))}>
            <ArchiveRestore size={14} />
            Restore
          </button>
        ) : (
          <button type="button" className="ghost small" onClick={() => void updateItem(item.id, statusPatch(item, 'archived'))}>
            <Archive size={14} />
            Archive
          </button>
        )}
        <button type="button" className="ghost small" aria-expanded={editing} onClick={() => setEditing((v) => !v)}>
          <Pencil size={14} />
          Edit
        </button>
      </div>
      {editing && <ItemEditor item={item} onClose={() => setEditing(false)} />}
    </li>
  )
}

export function QuotesView() {
  const { items, ready } = useAppState()
  const [shelf, setShelf] = useState<Shelf>('saved')
  const quotes = useMemo(() => items.filter(isQuote), [items])
  const shown = useMemo(
    () => sortQuotes(quotes.filter((q) => isArchivedQuote(q) === (shelf === 'archived'))),
    [quotes, shelf],
  )
  const archivedCount = quotes.filter(isArchivedQuote).length

  return (
    <section className="reading-view quotes-view" aria-labelledby="quotes-heading">
      <div className="section-head">
        <h1 id="quotes-heading" className="page-title">Quotes</h1>
      </div>
      <Tray kinds={['quote']} />
      <QuoteForm />
      <nav className="cat-tabs" aria-label="Quotes">
        {(['saved', 'archived'] as const).map((s) => {
          const count = s === 'archived' ? archivedCount : quotes.length - archivedCount
          return (
            <button
              key={s}
              type="button"
              className="chip cat-tab"
              aria-current={s === shelf ? 'true' : undefined}
              onClick={() => setShelf(s)}
            >
              {s === 'saved' ? 'Saved' : 'Archived'}
              {count > 0 && <span className="count">{count}</span>}
            </button>
          )
        })}
      </nav>
      {shown.length === 0 && ready && (
        <p className="empty">
          {shelf === 'saved'
            ? 'No quotes yet. Paste one above, or put it in the dump box and Kuteos will file it here.'
            : 'Nothing archived.'}
        </p>
      )}
      <ul className="items">
        {shown.map((item) => (
          <QuoteCard key={item.id} item={item} />
        ))}
      </ul>
    </section>
  )
}
