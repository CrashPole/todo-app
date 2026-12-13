import type { CategoryRow } from '@kuteos/core'
import { Check, Pencil, Plus, Waypoints, X } from 'lucide-react'
import { useMemo, useState, type CSSProperties } from 'react'
import { ArchivedCategories, CategoryEditor, NewCategoryForm } from '../components/CategoryForm.tsx'
import { NamedIcon } from '../components/icons.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { Tray } from '../components/Tray.tsx'
import {
  activeCategories,
  categoryKey,
  compareItems,
  groupByKind,
  isDone,
  UNFILED,
} from '../lib/logic.ts'
import { setCategoryStatus, useAppState } from '../lib/store.ts'

function SuggestedCategories() {
  const { categories, items } = useAppState()
  const suggested = categories.filter((c) => c.status === 'suggested')
  if (!suggested.length) return null
  return (
    <section className="suggested" aria-label="Suggested categories">
      {suggested.map((c) => {
        const count = items.filter((i) => i.category_id === c.id).length
        return (
          <div key={c.id} className="suggestion">
            <div>
              <p className="suggestion-title">
                New {c.scope === 'reading' ? 'reading category' : 'category'}? <strong>{c.name}</strong>
              </p>
              <p className="muted small">
                Kuteos keeps seeing this theme
                {count ? ` (${count} item${count === 1 ? '' : 's'} so far)` : ''}.
              </p>
            </div>
            <div className="suggestion-actions">
              <button type="button" className="ghost small" onClick={() => void setCategoryStatus(c.id, 'archived')}>
                <X size={14} />
                Dismiss
              </button>
              <button type="button" className="keep" onClick={() => void setCategoryStatus(c.id, 'active')}>
                <Check size={14} strokeWidth={2.4} />
                Add
              </button>
            </div>
          </div>
        )
      })}
    </section>
  )
}

interface Tab {
  key: string
  category: CategoryRow | null
  label: string
  open: number
}

export function CategoriesView({ selected, onSelect }: { selected: string | null; onSelect: (key: string) => void }) {
  const { categories, items, ready } = useAppState()
  const [showDone, setShowDone] = useState(false)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(false)

  const active = useMemo(() => activeCategories(categories), [categories])
  const byKey = useMemo(() => {
    const ids = new Set(active.map((c) => c.id))
    const map = new Map<string, typeof items>()
    for (const item of items) {
      const key = categoryKey(item, ids)
      const list = map.get(key) ?? []
      list.push(item)
      map.set(key, list)
    }
    return map
  }, [items, active])

  const tabs: Tab[] = active.map((c) => ({
    key: c.id,
    category: c,
    label: c.name,
    open: (byKey.get(c.id) ?? []).filter((i) => !isDone(i)).length,
  }))
  const unfiled = byKey.get(UNFILED) ?? []
  if (unfiled.length) {
    tabs.push({ key: UNFILED, category: null, label: 'Unfiled', open: unfiled.filter((i) => !isDone(i)).length })
  }

  const current = tabs.find((t) => t.key === selected) ?? tabs[0]
  const all = current ? (byKey.get(current.key) ?? []) : []
  const open = all.filter((i) => !isDone(i)).sort(compareItems)
  const done = all.filter((i) => isDone(i)).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
  const groups = groupByKind(open)

  return (
    <>
      <SuggestedCategories />
      <Tray kinds={['note']} />
      <nav className="cat-tabs" aria-label="Categories">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            className="chip cat-tab"
            aria-current={t.key === current?.key ? 'true' : undefined}
            onClick={() => {
              setShowDone(false)
              setEditing(false)
              onSelect(t.key)
            }}
          >
            <span className="dot" style={{ background: t.category?.colour ?? 'var(--faint)' }} />
            {t.label}
            {t.open > 0 && <span className="count">{t.open}</span>}
          </button>
        ))}
        <button
          type="button"
          className="chip cat-tab cat-add"
          aria-expanded={adding}
          onClick={() => {
            setEditing(false)
            setAdding((v) => !v)
          }}
        >
          <Plus size={14} />
          New category
        </button>
      </nav>
      {adding && (
        <NewCategoryForm
          scope="life"
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setShowDone(false)
            onSelect(id)
          }}
        />
      )}

      {current && (
        <section
          className="room-view"
          aria-labelledby="cat-heading"
          style={current.category?.colour ? ({ '--room-tint': current.category.colour } as CSSProperties) : undefined}
        >
          <div className="room-banner">
            <h2 id="cat-heading" className="cat-heading">
              <span className="cat-icon" style={{ color: current.category?.colour ?? undefined }}>
                <NamedIcon name={current.category?.icon} size={20} />
              </span>
              <span className="cat-name">{current.label}</span>
            </h2>
            <div className="room-actions">
              {current.category && (
                <button
                  type="button"
                  className="ghost small"
                  aria-expanded={editing}
                  onClick={() => {
                    setAdding(false)
                    setEditing((v) => !v)
                  }}
                >
                  <Pencil size={14} />
                  Edit<span className="sr-only"> {current.label}</span>
                </button>
              )}
              <a className="ghost small" href="#ideas">
                <Waypoints size={14} />
                Idea map
              </a>
            </div>
          </div>
          {editing && current.category && (
            <CategoryEditor key={current.category.id} category={current.category} onClose={() => setEditing(false)} />
          )}
          {groups.length === 0 && ready && <p className="empty">Nothing open here.</p>}
          {groups.map((g) => (
            <div key={g.id} className="kind-group">
              <h3>
                <NamedIcon name={g.kind?.icon} size={14} />
                {g.label}
                <span className="count">{g.items.length}</span>
              </h3>
              <ul className="items">
                {g.items.map((item) => (
                  <ItemRowView key={item.id} item={item} showCategory={false} />
                ))}
              </ul>
            </div>
          ))}
          {done.length > 0 && (
            <div className="kind-group">
              <button type="button" className="ghost small" onClick={() => setShowDone((v) => !v)}>
                {showDone ? 'Hide finished' : `Show finished (${done.length})`}
              </button>
              {showDone && (
                <ul className="items">
                  {done.map((item) => (
                    <ItemRowView key={item.id} item={item} showCategory={false} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>
      )}
      <ArchivedCategories />
    </>
  )
}
