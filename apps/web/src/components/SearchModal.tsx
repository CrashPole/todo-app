// Global Quick Search (⌘K / Ctrl+K / header button): instant offline lookup across
// items, categories, pages and dumps. Journal and gratitude stay private on their own pages.
import { ArrowRight, Check, Compass, ExternalLink, FileText, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { searchShortcut } from '../lib/keys.ts'
import { whenLabel } from '../lib/logic.ts'
import { searchAll, type CaptureHit, type CategoryHit, type ItemHit, type QuickPage } from '../lib/search.ts'
import { setDone, useAppState } from '../lib/store.ts'

type Entry =
  | { id: string; group: 'items'; hit: ItemHit }
  | { id: string; group: 'categories'; hit: CategoryHit }
  | { id: string; group: 'pages'; page: QuickPage }
  | { id: string; group: 'captures'; hit: CaptureHit }

function navigate(href: string, onClose: () => void) {
  window.location.hash = href
  onClose()
}

export function SearchModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { items, categories, captures } = useAppState()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const prevFocusRef = useRef<HTMLElement | null>(null)
  const navigatedRef = useRef(false)

  const results = useMemo(() => searchAll(query, { items, categories, captures }), [query, items, categories, captures])

  const entries = useMemo<Entry[]>(() => {
    const list: Entry[] = []
    if (results.emptyQuery) {
      for (const page of results.pages) list.push({ id: `page:${page.id}`, group: 'pages', page })
      for (const hit of results.items) list.push({ id: `item:${hit.item.id}`, group: 'items', hit })
    } else {
      for (const hit of results.items) list.push({ id: `item:${hit.item.id}`, group: 'items', hit })
      for (const hit of results.categories) list.push({ id: `cat:${hit.category.id}`, group: 'categories', hit })
      for (const page of results.pages) list.push({ id: `page:${page.id}`, group: 'pages', page })
      for (const hit of results.captures) list.push({ id: `cap:${hit.capture.id}`, group: 'captures', hit })
    }
    return list
  }, [results])

  // Reset search text and selection whenever opened, and restore focus if dismissed without navigating.
  useEffect(() => {
    if (!open) return
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    navigatedRef.current = false
    setQuery('')
    setActiveIndex(0)
    const id = window.requestAnimationFrame(() => inputRef.current?.focus())
    return () => {
      window.cancelAnimationFrame(id)
      if (!navigatedRef.current) prevFocusRef.current?.focus()
    }
  }, [open])

  // Keep the active index inside bounds when results shrink.
  const clampedIndex = entries.length ? Math.min(activeIndex, entries.length - 1) : -1

  useEffect(() => {
    if (!open || clampedIndex < 0) return
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${clampedIndex}"]`)
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [open, clampedIndex])

  if (!open) return null

  const activate = (entry: Entry) => {
    navigatedRef.current = true
    switch (entry.group) {
      case 'items':
        navigate(entry.hit.href, onClose)
        return
      case 'categories':
        navigate(entry.hit.href, onClose)
        return
      case 'pages':
        navigate(entry.page.href, onClose)
        return
      case 'captures':
        navigate(entry.hit.href, onClose)
        return
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
      return
    }
    if (!entries.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => (i + 1) % entries.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => (i - 1 + entries.length) % entries.length)
    } else if (e.key === 'Enter') {
      const target = entries[clampedIndex]
      if (target) {
        e.preventDefault()
        activate(target)
      }
    }
  }

  const groupHeading = (group: Entry['group']) => {
    if (results.emptyQuery) return group === 'pages' ? 'Jump to' : 'Recent open'
    switch (group) {
      case 'items':
        return 'Items'
      case 'categories':
        return 'Categories'
      case 'pages':
        return 'Pages'
      case 'captures':
        return 'Dumps'
    }
  }

  const renderedGroups: { group: Entry['group']; start: number; rows: Entry[] }[] = []
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const prev = renderedGroups[renderedGroups.length - 1]
    if (prev && prev.group === entry.group) prev.rows.push(entry)
    else renderedGroups.push({ group: entry.group, start: i, rows: [entry] })
  }

  return (
    <div
      className="search-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="search-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Search Kuteos"
        onKeyDown={onKeyDown}
      >
        <div className="search-head">
          <Search size={18} className="search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            value={query}
            placeholder="Search items, categories, pages, dumps…"
            aria-label="Search items, categories, pages and dumps"
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-button search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                setActiveIndex(0)
                inputRef.current?.focus()
              }}
            >
              <X size={16} />
            </button>
          )}
          <button type="button" className="ghost small search-close" onClick={onClose}>
            Esc
          </button>
        </div>

        <div className="search-body" ref={listRef} role="listbox" aria-label="Search results">
          {entries.length === 0 ? (
            <p className="search-empty muted small">
              Nothing matches “{query.trim()}”. Private journal and gratitude entries are kept on their own pages.
            </p>
          ) : (
            renderedGroups.map((section) => (
              <div key={section.group} className="search-group">
                <p className="search-group-label">{groupHeading(section.group)}</p>
                {section.rows.map((entry, offset) => {
                  const idx = section.start + offset
                  const active = idx === clampedIndex
                  if (entry.group === 'items') {
                    const { hit } = entry
                    return (
                      <div
                        key={entry.id}
                        data-idx={idx}
                        role="option"
                        aria-selected={active}
                        className={`search-row${active ? ' active' : ''}${hit.done ? ' is-done' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => activate(entry)}
                      >
                        {hit.item.kind === 'task' ? (
                          <button
                            type="button"
                            className={hit.done ? 'check checked search-check' : 'check search-check'}
                            aria-label={hit.done ? `Reopen "${hit.item.title}"` : `Mark "${hit.item.title}" done`}
                            aria-pressed={hit.done}
                            onClick={(e) => {
                              e.stopPropagation()
                              void setDone(hit.item, !hit.done)
                            }}
                          >
                            {hit.done && <Check size={12} strokeWidth={2.6} />}
                          </button>
                        ) : (
                          <span
                            className="dot search-dot"
                            style={{ background: hit.categoryColour ?? 'var(--faint)' }}
                            aria-hidden="true"
                          />
                        )}
                        <span className="search-row-main">
                          <span className="search-row-title">{hit.item.title}</span>
                          <span className="search-row-meta">
                            <span>{hit.kindLabel}</span>
                            {hit.categoryName && <span>{hit.categoryName}</span>}
                            {hit.subtitle && <span className="search-row-sub">{hit.subtitle}</span>}
                            {hit.done && <span>Done</span>}
                          </span>
                        </span>
                        {hit.url && (
                          <a
                            className="icon-button search-ext"
                            href={hit.url}
                            target="_blank"
                            rel="noreferrer noopener"
                            aria-label={`Open link for "${hit.item.title}"`}
                            onClick={(e) => e.stopPropagation()}
                          >
                            <ExternalLink size={15} />
                          </a>
                        )}
                      </div>
                    )
                  }
                  if (entry.group === 'categories') {
                    const { hit } = entry
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        data-idx={idx}
                        role="option"
                        aria-selected={active}
                        className={`search-row${active ? ' active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => activate(entry)}
                      >
                        <span
                          className="dot search-dot"
                          style={{ background: hit.category.colour ?? 'var(--faint)' }}
                          aria-hidden="true"
                        />
                        <span className="search-row-main">
                          <span className="search-row-title">{hit.category.name}</span>
                          <span className="search-row-meta">
                            <span>{hit.category.scope === 'reading' ? 'Reading' : 'Category'}</span>
                            {hit.openCount > 0 && <span>{hit.openCount} open</span>}
                          </span>
                        </span>
                        <ArrowRight size={15} className="search-arrow" aria-hidden="true" />
                      </button>
                    )
                  }
                  if (entry.group === 'pages') {
                    const { page } = entry
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        data-idx={idx}
                        role="option"
                        aria-selected={active}
                        className={`search-row${active ? ' active' : ''}`}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => activate(entry)}
                      >
                        <Compass size={15} className="search-row-icon" aria-hidden="true" />
                        <span className="search-row-main">
                          <span className="search-row-title">{page.label}</span>
                          <span className="search-row-meta">
                            <span>{page.section}</span>
                          </span>
                        </span>
                        <ArrowRight size={15} className="search-arrow" aria-hidden="true" />
                      </button>
                    )
                  }
                  const { hit } = entry
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      data-idx={idx}
                      role="option"
                      aria-selected={active}
                      className={`search-row${active ? ' active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => activate(entry)}
                    >
                      <FileText size={15} className="search-row-icon" aria-hidden="true" />
                      <span className="search-row-main">
                        <span className="search-row-title">{hit.title}</span>
                        <span className="search-row-meta">
                          <span>{hit.capture.source}</span>
                          <span>{whenLabel(hit.capture.created_at)}</span>
                        </span>
                      </span>
                      <ArrowRight size={15} className="search-arrow" aria-hidden="true" />
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div className="search-foot muted small">
          <span>↑↓ move · ↵ open · Esc close</span>
          <span>{searchShortcut()}</span>
        </div>
      </div>
    </div>
  )
}
