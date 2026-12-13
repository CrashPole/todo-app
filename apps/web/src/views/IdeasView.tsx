// The idea map: open ideas as cards, grouped by category, with lines between linked ones
// (dashed where Kuteos suggested the link). Picking a card lights up what it connects to and
// opens it in a panel (beside the map on a computer, a sheet on a phone) where it can be
// edited and linked. New ideas can be added straight onto the map, and a search narrows it.
import { getKind, type ItemLinkRow, type ItemRow } from '@kuteos/core'
import { ArrowLeft, Link2, Plus, Search, Sparkles, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { NamedIcon } from '../components/icons.tsx'
import { ItemEditor } from '../components/Item.tsx'
import { Tray } from '../components/Tray.tsx'
import { CAPTURE_EVENT } from '../lib/desktop.ts'
import { connectorPath, groupMap, mapContent, type Box, type IdeaMap } from '../lib/map.ts'
import { otherEnd } from '../lib/related.ts'
import { addIdea, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { taskCategories } from '../lib/todo.ts'

/** Lines are drawn from this board width up; below it the cards stack and links show as counts. */
const LINES_FROM = 600

interface Drawn {
  link: ItemLinkRow
  d: string
}

function IdeaCard({
  item,
  links,
  state,
  onSelect,
}: {
  item: ItemRow
  links: number
  state: 'selected' | 'near' | 'faded' | null
  onSelect: () => void
}) {
  const kind = getKind(item.kind)
  const isIdea = item.kind === 'idea'
  const step = (item.data as { next_step?: unknown } | null)?.next_step
  const className = ['idea-card', !isIdea && 'is-other', state && `is-${state}`].filter(Boolean).join(' ')
  return (
    <li>
      <button type="button" className={className} data-idea={item.id} aria-pressed={state === 'selected'} onClick={onSelect}>
        {(!isIdea || item.status !== 'new') && (
          <span className="idea-card-kind">
            {!isIdea && <NamedIcon name={kind?.icon} size={12} />}
            {isIdea ? item.status : kind?.label ?? item.kind}
          </span>
        )}
        <span className="idea-card-title">{item.title}</span>
        {item.body && <span className="idea-card-body">{item.body}</span>}
        {typeof step === 'string' && step && <span className="idea-card-next">Next: {step}</span>}
        {(links > 0 || !item.reviewed) && (
          <span className="idea-card-foot">
            {links > 0 && (
              <span className="idea-card-links" aria-label={`${links} ${links === 1 ? 'link' : 'links'}`}>
                <Link2 size={13} aria-hidden="true" />
                {links}
              </span>
            )}
            {!item.reviewed && <span className="new-mark">New</span>}
          </span>
        )}
      </button>
    </li>
  )
}

function IdeaBoard({
  map,
  selectedId,
  onSelect,
  onAdd,
}: {
  map: IdeaMap
  selectedId: string | null
  onSelect: (id: string) => void
  onAdd: (categoryId: string | null) => void
}) {
  const board = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState<{ w: number; h: number; lines: Drawn[] }>({ w: 0, h: 0, lines: [] })
  const near = useMemo(
    () => new Set(selectedId ? map.links.flatMap((l) => otherEnd(l, selectedId) ?? []) : []),
    [map.links, selectedId],
  )

  // Lines follow the cards: measured after layout, and again whenever the board changes size.
  useLayoutEffect(() => {
    const el = board.current
    if (!el) return
    const draw = () => {
      const base = el.getBoundingClientRect()
      if (base.width < LINES_FROM || !map.links.length) {
        setDrawn((d) => (d.lines.length ? { w: 0, h: 0, lines: [] } : d))
        return
      }
      const boxes = new Map<string, Box>()
      for (const card of el.querySelectorAll<HTMLElement>('[data-idea]')) {
        const r = card.getBoundingClientRect()
        boxes.set(card.dataset.idea ?? '', { left: r.left - base.left, top: r.top - base.top, width: r.width, height: r.height })
      }
      const lines: Drawn[] = []
      for (const link of map.links) {
        const a = boxes.get(link.from_item)
        const b = boxes.get(link.to_item)
        if (a && b) lines.push({ link, d: connectorPath(a, b) })
      }
      setDrawn({ w: base.width, h: base.height, lines })
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    return () => observer.disconnect()
  }, [map])

  const cardState = (id: string) =>
    !selectedId ? null : id === selectedId ? 'selected' : near.has(id) ? 'near' : 'faded'

  return (
    <div className="idea-board" ref={board}>
      {drawn.lines.length > 0 && (
        <svg className="idea-lines" width={drawn.w} height={drawn.h} aria-hidden="true">
          {drawn.lines.map(({ link, d }) => {
            const mine = selectedId !== null && otherEnd(link, selectedId) !== null
            const className = ['idea-line', link.source === 'ai' && 'is-suggested', mine && 'is-on', selectedId && !mine && 'is-faded']
              .filter(Boolean)
              .join(' ')
            return <path key={link.id} className={className} d={d} />
          })}
        </svg>
      )}
      {map.groups.map((group) => (
        <section
          key={group.key}
          className="idea-group"
          style={{ '--group': group.colour ?? 'var(--faint)' } as CSSProperties}
          aria-labelledby={`idea-group-${group.key}`}
        >
          <header className="idea-group-head">
            <span className="dot" aria-hidden="true" />
            <h2 id={`idea-group-${group.key}`}>{group.label}</h2>
            <span className="room-count">{group.items.length}</span>
            <button type="button" className="idea-group-add" aria-label={`New idea in ${group.label}`} onClick={() => onAdd(group.categoryId)}>
              <Plus size={15} aria-hidden="true" />
            </button>
          </header>
          <ul className="idea-cards">
            {group.items.map((item) => (
              <IdeaCard
                key={item.id}
                item={item}
                links={map.linkCount.get(item.id) ?? 0}
                state={cardState(item.id)}
                onSelect={() => onSelect(item.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function NewIdea({
  categoryId,
  onDone,
  onCancel,
}: {
  categoryId: string | null
  onDone: (id: string) => void
  onCancel: () => void
}) {
  const { categories } = useAppState()
  const life = useMemo(() => taskCategories(categories), [categories])
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState(categoryId ?? '')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || busy) return
    setBusy(true)
    const id = await addIdea({ title, categoryId: category || null })
    setBusy(false)
    if (!id) return
    showToast('Idea added.')
    onDone(id)
  }

  return (
    <form className="idea-new" onSubmit={(e) => void submit(e)} aria-label="New idea">
      <label className="sr-only" htmlFor="idea-new-title">
        The idea
      </label>
      <input
        id="idea-new-title"
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onCancel()}
        placeholder="What's the idea?"
        maxLength={300}
        autoComplete="off"
      />
      <label className="sr-only" htmlFor="idea-new-category">
        Category
      </label>
      <select id="idea-new-category" value={category} onChange={(e) => setCategory(e.target.value)}>
        <option value="">No category</option>
        {life.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="idea-new-actions">
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary" disabled={!title.trim() || busy}>
          {busy ? 'Adding…' : 'Add idea'}
        </button>
      </div>
    </form>
  )
}

export function IdeasView() {
  const { items, links, categories, ready } = useAppState()
  const [picked, setPicked] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState<{ categoryId: string | null } | null>(null)
  const content = useMemo(() => mapContent(items, links), [items, links])
  const map = useMemo(() => groupMap(content, categories, query), [content, categories, query])
  // Finished or deleted while it was open: nothing is picked any more.
  const selected = content.items.find((i) => i.id === picked) ?? null
  const ideaCount = content.items.filter((i) => i.kind === 'idea').length
  const shownCount = map.groups.reduce((n, g) => n + g.items.length, 0)

  useEffect(() => {
    if (!selected) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPicked(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected])

  return (
    <section className="ideas" aria-labelledby="ideas-heading">
      <a className="ghost small ideas-back" href="#categories">
        <ArrowLeft size={14} aria-hidden="true" />
        Categories
      </a>
      <div className="ideas-head">
        <div>
          <h1 id="ideas-heading" className="page-title">
            Idea map
          </h1>
          {content.items.length > 0 && (
            <p className="muted small">
              {ideaCount} {ideaCount === 1 ? 'idea' : 'ideas'} · {content.links.length} {content.links.length === 1 ? 'link' : 'links'}
            </p>
          )}
        </div>
        {!adding && (
          <button type="button" className="primary" onClick={() => setAdding({ categoryId: null })}>
            <Plus size={16} aria-hidden="true" />
            New idea
          </button>
        )}
      </div>

      <Tray kinds={['idea']} />

      {adding && (
        <NewIdea
          key={adding.categoryId ?? ''}
          categoryId={adding.categoryId}
          onCancel={() => setAdding(null)}
          onDone={(id) => {
            setAdding(null)
            setQuery('')
            setPicked(id)
          }}
        />
      )}

      {content.items.length === 0 ? (
        ready && (
          <div className="ideas-empty">
            <Sparkles size={22} aria-hidden="true" />
            <p>
              <strong>No open ideas yet.</strong> Add one here, or dump a thought and Kuteos will file the ideas in it and link
              the ones that belong together.
            </p>
            <button type="button" className="ghost small" onClick={() => window.dispatchEvent(new Event(CAPTURE_EVENT))}>
              Dump a thought
            </button>
          </div>
        )
      ) : (
        <div className="ideas-tools">
          <label className="ideas-search">
            <Search size={15} aria-hidden="true" />
            <span className="sr-only">Find an idea</span>
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an idea" />
          </label>
          <p className="ideas-legend muted small">
            <span className="legend-line" aria-hidden="true" /> linked
            <span className="legend-line is-suggested" aria-hidden="true" /> suggested by Kuteos
          </p>
        </div>
      )}

      {content.items.length > 0 && shownCount === 0 && <p className="empty">Nothing on the map matches "{query.trim()}".</p>}
      {content.items.length > 0 && content.items.length < 4 && !query && (
        <p className="muted small ideas-tip">
          Tip: open an idea and link it to another under "Related"; the map draws a line between them.
        </p>
      )}

      <div className={selected ? 'ideas-layout has-panel' : 'ideas-layout'}>
        {shownCount > 0 && (
          <IdeaBoard
            map={map}
            selectedId={selected?.id ?? null}
            onSelect={(id) => setPicked((current) => (current === id ? null : id))}
            onAdd={(categoryId) => setAdding({ categoryId })}
          />
        )}
        {selected && (
          <aside className="idea-panel" aria-label={`Idea: ${selected.title}`}>
            <div className="idea-panel-head">
              <span className="muted small">{getKind(selected.kind)?.label ?? 'Idea'}</span>
              <button type="button" className="icon-button" aria-label="Close" onClick={() => setPicked(null)}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <ItemEditor key={selected.id} item={selected} onClose={() => setPicked(null)} />
          </aside>
        )}
      </div>
    </section>
  )
}
