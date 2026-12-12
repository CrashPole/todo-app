// Managing categories by hand: add one, rename or recolour it, archive it, and bring
// back the ones that were dismissed or archived. Used by Categories and Reading.
import type { CategoryRow, CategoryScope } from '@kuteos/core'
import { Archive, Check, RotateCcw } from 'lucide-react'
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  archivedCategories,
  CATEGORY_COLOURS,
  CATEGORY_NAME_MAX,
  categoryNameProblem,
  suggestCategoryColour,
} from '../lib/categories.ts'
import { addCategory, archiveCategory, setCategoryStatus, updateCategory, useAppState } from '../lib/store.ts'

function ColourPicker({ value, onChange }: { value: string | null; onChange: (colour: string) => void }) {
  const name = useId()
  return (
    <fieldset className="cat-colours">
      <legend>Colour</legend>
      <div className="chips">
        {CATEGORY_COLOURS.map((c) => (
          <label key={c.value} className="chip cat-colour">
            <input
              type="radio"
              className="sr-only"
              name={name}
              value={c.value}
              checked={value?.toUpperCase() === c.value}
              onChange={() => onChange(c.value)}
            />
            <span className="dot" style={{ background: c.value }} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

const escapeCloses = (onClose: () => void) => (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    e.stopPropagation()
    onClose()
  }
}

/** A small form for a new category in one scope. */
export function NewCategoryForm({
  scope,
  onClose,
  onAdded,
}: {
  scope: CategoryScope
  onClose: () => void
  onAdded?: (id: string) => void
}) {
  const { categories } = useAppState()
  const [name, setName] = useState('')
  const [colour, setColour] = useState(() => suggestCategoryColour(categories, scope))
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const msgId = useId()
  const problem = categoryNameProblem(categories, scope, name)
  const shown = tried || name.trim() ? problem : null
  const what = scope === 'reading' ? 'reading category' : 'category'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (problem || busy) return
    setBusy(true)
    const id = await addCategory({ name, colour, scope })
    setBusy(false)
    if (!id) return
    onAdded?.(id)
    onClose()
  }

  return (
    <form className="editor cat-form" aria-label={`New ${what}`} onSubmit={submit} onKeyDown={escapeCloses(onClose)}>
      <label className="field">
        <span>Name</span>
        <input
          autoFocus
          value={name}
          maxLength={CATEGORY_NAME_MAX + 20}
          placeholder={scope === 'reading' ? 'e.g. Long reads' : 'e.g. Garden'}
          aria-invalid={shown ? true : undefined}
          aria-describedby={msgId}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <ColourPicker value={colour} onChange={setColour} />
      <p id={msgId} className="form-msg" aria-live="polite">
        {shown}
      </p>
      <div className="editor-actions">
        <button type="submit" className="keep" disabled={busy}>
          <Check size={14} strokeWidth={2.4} />
          Add {what}
        </button>
        <button type="button" className="ghost small" onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Rename, recolour or archive one category. */
export function CategoryEditor({ category, onClose }: { category: CategoryRow; onClose: () => void }) {
  const { categories } = useAppState()
  const [name, setName] = useState(category.name)
  const msgId = useId()
  const problem = categoryNameProblem(categories, category.scope, name, category.id)

  const save = (e: FormEvent) => {
    e.preventDefault()
    if (problem) return
    void updateCategory(category.id, { name })
    onClose()
  }

  return (
    <form className="editor cat-form" aria-label={`Edit ${category.name}`} onSubmit={save} onKeyDown={escapeCloses(onClose)}>
      <label className="field">
        <span>Name</span>
        <input
          autoFocus
          value={name}
          maxLength={CATEGORY_NAME_MAX + 20}
          aria-invalid={problem ? true : undefined}
          aria-describedby={msgId}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <ColourPicker value={category.colour} onChange={(colour) => void updateCategory(category.id, { colour })} />
      <p id={msgId} className="form-msg" aria-live="polite">
        {problem}
      </p>
      <div className="editor-actions">
        <button type="submit" className="keep">
          <Check size={14} strokeWidth={2.4} />
          Save
        </button>
        <button type="button" className="ghost small" onClick={onClose}>
          Close
        </button>
        <button
          type="button"
          className="ghost small push"
          onClick={() => {
            onClose()
            void archiveCategory(category.id)
          }}
        >
          <Archive size={14} />
          Archive
        </button>
      </div>
      <p className="muted small">Archiving keeps its items. They show under it again if you bring it back.</p>
    </form>
  )
}

/** Dismissed suggestions and archived categories, each with a way back. */
export function ArchivedCategories({ scope }: { scope?: CategoryScope }) {
  const { categories, items } = useAppState()
  const list = archivedCategories(categories).filter((c) => !scope || c.scope === scope)
  const headingId = useId()
  if (!list.length) return null
  return (
    <details className="kind-group cat-archived">
      <summary>
        <span id={headingId}>Dismissed and archived categories</span> <span className="count">{list.length}</span>
      </summary>
      <ul className="items" aria-labelledby={headingId}>
        {list.map((c) => {
          const count = items.filter((i) => i.category_id === c.id).length
          return (
            <li key={c.id} className="suggestion">
              <p>
                <span className="dot" style={{ background: c.colour ?? 'var(--faint)' }} /> <strong>{c.name}</strong>
                <span className="muted small">
                  {' '}
                  {c.scope === 'reading' ? 'Reading · ' : ''}
                  {count ? `${count} item${count === 1 ? '' : 's'}` : 'No items'}
                </span>
              </p>
              <button type="button" className="ghost small" onClick={() => void setCategoryStatus(c.id, 'active')}>
                <RotateCcw size={14} />
                Bring back<span className="sr-only"> {c.name}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
