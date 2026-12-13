// Saved articles, grouped by reading category: what's still to read, what's been read,
// and what's been archived. Titles open the original.
import type { ItemRow } from '@kuteos/core'
import { Archive, BookOpen, Check, Pencil, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ArchivedCategories, NewCategoryForm } from '../components/CategoryForm.tsx'
import { ItemEditor } from '../components/Item.tsx'
import { Tray } from '../components/Tray.tsx'
import {
  itemUrl,
  linkHost,
  READING_STATUSES,
  readingGroups,
  readingStatus,
  statusPatch,
  type ReadingStatus,
} from '../lib/logic.ts'
import { updateItem, useAppState } from '../lib/store.ts'

const LABELS: Record<ReadingStatus, string> = { unread: 'Unread', read: 'Read', archived: 'Archived' }
const EMPTY: Record<ReadingStatus, string> = {
  unread: 'Nothing left to read. Paste a link into the dump box and Kuteos will file it here.',
  read: 'Articles you mark as read show up here.',
  archived: 'Nothing archived.',
}

function ArticleCard({ item }: { item: ItemRow }) {
  const [editing, setEditing] = useState(false)
  const url = itemUrl(item)
  const status = readingStatus(item)
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const site = text(item.data?.site) ?? (url ? linkHost(url) : null)
  const author = text(item.data?.author)
  const source = [site, author].filter(Boolean).join(' · ')
  const move = (to: ReadingStatus) => void updateItem(item.id, statusPatch(item, to))
  return (
    <li className="article">
      {url ? (
        <a className="article-title" href={url} target="_blank" rel="noreferrer noopener">
          {item.title}
        </a>
      ) : (
        <span className="article-title">{item.title}</span>
      )}
      {source && <p className="muted small">{source}</p>}
      {item.body && <p className="article-body">{item.body}</p>}
      <div className="article-actions">
        {status !== 'unread' && (
          <button type="button" className="ghost small" onClick={() => move('unread')}>
            <BookOpen size={14} />
            Mark unread
          </button>
        )}
        {status !== 'read' && (
          <button type="button" className="ghost small" onClick={() => move('read')}>
            <Check size={14} />
            Mark read
          </button>
        )}
        {status !== 'archived' && (
          <button type="button" className="ghost small" onClick={() => move('archived')}>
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

export function ReadingView({ selected, onSelect }: { selected: string | null; onSelect: (status: string) => void }) {
  const { categories, items, ready } = useAppState()
  const current = READING_STATUSES.find((s) => s === selected) ?? 'unread'
  const articles = useMemo(() => items.filter((i) => i.kind === 'article'), [items])
  const groups = useMemo(() => readingGroups(articles, categories, current), [articles, categories, current])
  const [adding, setAdding] = useState(false)
  const readingCategories = categories.filter((c) => c.scope === 'reading' && c.status === 'active').length

  return (
    <section className="reading-view" aria-labelledby="reading-heading">
      <div className="section-head">
        <h1 id="reading-heading" className="page-title">Reading</h1>
        <button type="button" className="ghost small" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
          <Plus size={14} />
          New reading category
        </button>
      </div>
      {adding && <NewCategoryForm scope="reading" onClose={() => setAdding(false)} />}
      <Tray kinds={['article']} />
      {!readingCategories && !adding && ready && articles.length > 0 && (
        <p className="muted small">Add a reading category, then move articles into it with Edit.</p>
      )}
      <nav className="cat-tabs" aria-label="Reading status">
        {READING_STATUSES.map((s) => {
          const count = articles.filter((i) => readingStatus(i) === s).length
          return (
            <button
              key={s}
              type="button"
              className="chip cat-tab"
              aria-current={s === current ? 'true' : undefined}
              onClick={() => onSelect(s)}
            >
              {LABELS[s]}
              {count > 0 && <span className="count">{count}</span>}
            </button>
          )
        })}
      </nav>
      {groups.length === 0 && ready && <p className="empty">{EMPTY[current]}</p>}
      {groups.map((g) => (
        <div key={g.key} className="kind-group">
          <h3>
            <span className="dot" style={{ background: g.colour ?? 'var(--faint)' }} />
            {g.label}
            <span className="count">{g.items.length}</span>
          </h3>
          <ul className="items">
            {g.items.map((item) => (
              <ArticleCard key={item.id} item={item} />
            ))}
          </ul>
        </div>
      ))}
      <ArchivedCategories scope="reading" />
    </section>
  )
}
