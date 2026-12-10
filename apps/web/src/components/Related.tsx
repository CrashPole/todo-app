// How an item connects to others: its links (from the sorter or made by hand), items close
// in meaning, and a search for anything else.
import { getKind, type ItemRow } from '@kuteos/core'
import { Plus, Unlink } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { isDone } from '../lib/logic.ts'
import { linkedItems, searchItems, suggestedItems } from '../lib/related.ts'
import { addLink, fetchRelated, removeLink, useAppState } from '../lib/store.ts'
import { NamedIcon } from './icons.tsx'

function OtherItem({ item, note }: { item: ItemRow; note?: string | null }) {
  const kind = getKind(item.kind)
  return (
    <div className={isDone(item) ? 'related-item done' : 'related-item'}>
      <NamedIcon name={kind?.icon} size={14} />
      <div>
        <span className="sr-only">{kind?.label ?? item.kind}: </span>
        <span className="related-title">{item.title}</span>
        {note && <p className="muted small">{note}</p>}
      </div>
    </div>
  )
}

/** The item's links, each removable. Renders nothing when there are none. */
export function LinkList({ item }: { item: ItemRow }) {
  const { links, items } = useAppState()
  const linked = useMemo(() => linkedItems(item.id, links, items), [item.id, links, items])
  if (!linked.length) return null
  return (
    <ul className="related" aria-label={`Connected to "${item.title}"`}>
      {linked.map(({ link, item: other }) => (
        <li key={link.id}>
          <OtherItem item={other} note={[link.source === 'ai' && 'Suggested', link.reason].filter(Boolean).join(': ')} />
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove the link to "${other.title}"`}
            title="Remove link"
            onClick={() => void removeLink(link.id)}
          >
            <Unlink size={15} />
          </button>
        </li>
      ))}
    </ul>
  )
}

function AddList({ item, others, label }: { item: ItemRow; others: ItemRow[]; label: string }) {
  return (
    <ul className="related" aria-label={label}>
      {others.map((other) => (
        <li key={other.id}>
          <OtherItem item={other} />
          <button
            type="button"
            className="icon-button"
            aria-label={`Link to "${other.title}"`}
            title="Link"
            onClick={() => void addLink(item.id, other.id)}
          >
            <Plus size={16} />
          </button>
        </li>
      ))}
    </ul>
  )
}

export function RelatedPanel({ item }: { item: ItemRow }) {
  const { links, items } = useAppState()
  const [matches, setMatches] = useState<string[]>([])
  const [query, setQuery] = useState('')

  useEffect(() => {
    let current = true
    setMatches([])
    void fetchRelated(item.id).then((ids) => {
      if (current) setMatches(ids)
    })
    return () => {
      current = false
    }
  }, [item.id])

  const suggested = useMemo(() => suggestedItems(item.id, matches, links, items), [item.id, matches, links, items])
  const found = useMemo(() => searchItems(item.id, query, links, items), [item.id, query, links, items])
  const searching = query.trim().length > 0

  return (
    <section className="related-panel" aria-label="Related">
      <h4>Related</h4>
      <LinkList item={item} />
      {suggested.length > 0 && (
        <>
          <p className="muted small">Might be related</p>
          <AddList item={item} others={suggested} label="Might be related" />
        </>
      )}
      <label className="field">
        <span>Link to another item</span>
        <input
          type="search"
          value={query}
          placeholder="Search your items"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {searching &&
        (found.length ? (
          <AddList item={item} others={found} label="Search results" />
        ) : (
          <p className="muted small">Nothing found.</p>
        ))}
    </section>
  )
}
