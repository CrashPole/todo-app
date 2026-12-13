// An item as a row (check circle, title, quiet details) that opens into an editor, plus
// the small pickers used by both the row editor and the "Just sorted" tray. A task the owner
// hasn't kept yet shows in the lists with a "New" mark; changing it from a list keeps it, while
// changes in the tray leave it there for review. Each open to-do has a button to move it to Urgent.
import { getKind, KINDS } from '@kuteos/core'
import type { CategoryRow, ItemRow, Priority } from '@kuteos/core'
import { Check, ExternalLink, Flag, FlagOff, Trash2 } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'
import { dueLabel, inTaskLists, isDone, isUrgent, itemUrl, keepPatch, kindPatch, linkHost, localDate, statusPatch, type ItemPatch } from '../lib/logic.ts'
import { personPatch, PRIORITIES } from '../lib/details.ts'
import { deleteItem, setDone, updateItem, useAppState } from '../lib/store.ts'
import { NamedIcon } from './icons.tsx'
import { RelatedPanel } from './Related.tsx'

const NO_CATEGORY = ''

/** True inside a task list row: a change there also keeps a new item. The tray leaves it false. */
const KeepOnChange = createContext(false)

/** Saves a change to an item, keeping it as well when made from a task list. */
function useSaveItem(item: ItemRow) {
  const keep = useContext(KeepOnChange)
  return (patch: ItemPatch) => void updateItem(item.id, keep ? keepPatch(item, patch) : patch)
}

export function categoryById(categories: readonly CategoryRow[], id: string | null) {
  return id ? categories.find((c) => c.id === id) : undefined
}

/** A chip that opens the platform's own picker (a wheel on iPhone). */
export function ChipSelect({
  label,
  value,
  onChange,
  children,
  display,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
  display: ReactNode
}) {
  return (
    <label className="chip chip-select">
      {display}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
    </label>
  )
}

export function CategoryPicker({ item }: { item: ItemRow }) {
  const { categories } = useAppState()
  const save = useSaveItem(item)
  const rawCurrent = categoryById(categories, item.category_id)
  const current = rawCurrent && rawCurrent.status !== 'archived' ? rawCurrent : undefined
  const options = categories.filter((c) => c.status === 'active' || (c.status === 'suggested' && c.id === item.category_id))
  const life = options.filter((c) => c.scope === 'life')
  const reading = options.filter((c) => c.scope === 'reading')
  const option = (c: CategoryRow) => (
    <option key={c.id} value={c.id}>
      {c.name}
      {c.status === 'suggested' ? ' (suggested)' : ''}
    </option>
  )
  return (
    <ChipSelect
      label="Category"
      value={current?.id ?? NO_CATEGORY}
      onChange={(id) => save({ category_id: id || null })}
      display={
        <>
          <span className="dot" style={{ background: current?.colour ?? 'var(--faint)' }} />
          {current?.name ?? 'No category'}
        </>
      }
    >
      <option value={NO_CATEGORY}>No category</option>
      {reading.length ? (
        <>
          <optgroup label="Life">{life.map(option)}</optgroup>
          <optgroup label="Reading">{reading.map(option)}</optgroup>
        </>
      ) : (
        life.map(option)
      )}
    </ChipSelect>
  )
}

export function KindPicker({ item }: { item: ItemRow }) {
  const kind = getKind(item.kind)
  const save = useSaveItem(item)
  return (
    <ChipSelect
      label="Kind"
      value={item.kind}
      onChange={(id) => save(kindPatch(item, id))}
      display={
        <>
          <NamedIcon name={kind?.icon} size={14} />
          {kind?.label ?? item.kind}
        </>
      }
    >
      {!kind && <option value={item.kind}>{item.kind}</option>}
      {KINDS.map((k) => (
        <option key={k.id} value={k.id}>
          {k.label}
        </option>
      ))}
    </ChipSelect>
  )
}

/** Due date, person, priority: the quiet line under a title. */
export function ItemMeta({
  item,
  showCategory,
  showKind = true,
  showNew = false,
}: {
  item: ItemRow
  showCategory?: boolean
  showKind?: boolean
  /** Mark an item the owner hasn't kept yet. */
  showNew?: boolean
}) {
  const { categories } = useAppState()
  const kind = getKind(item.kind)
  const category = categoryById(categories, item.category_id)
  const today = localDate()
  const due = item.due_on ? dueLabel(item.due_on, today) : null
  const parts: ReactNode[] = []
  if (showNew && !item.reviewed) {
    parts.push(
      <span key="new" className="new-mark">
        New
      </span>,
    )
  }
  if (showKind) {
    parts.push(
      <span key="kind" className="meta-kind">
        <NamedIcon name={kind?.icon} size={13} />
        {kind?.label ?? item.kind}
      </span>,
    )
  }
  if (showCategory && category && category.status !== 'archived') {
    parts.push(
      <span key="cat">
        <span className="dot" style={{ background: category.colour ?? 'var(--faint)' }} />
        {category.name}
      </span>,
    )
  }
  if (due) parts.push(<span key="due" className={`due due-${due.tone}`}>{due.text}</span>)
  if (item.person) parts.push(<span key="person">{item.person}</span>)
  if (item.priority === 'high') parts.push(<span key="prio" className="high">High</span>)
  if (!parts.length) return null
  return <div className="meta">{parts}</div>
}

export function DoneButton({ item }: { item: ItemRow }) {
  const done = isDone(item)
  const kind = getKind(item.kind)
  const doneWord = kind?.doneStatuses[0] ?? 'done'
  return (
    <button
      type="button"
      className={done ? 'check checked' : 'check'}
      aria-label={done ? `Reopen "${item.title}"` : `Mark "${item.title}" ${doneWord}`}
      aria-pressed={done}
      onClick={() => void setDone(item, !done)}
    >
      {done && <Check size={14} strokeWidth={2.6} />}
    </button>
  )
}

/** A to-do saved from a link (a product, a booking) opens it in one tap. */
function RowLink({ item }: { item: ItemRow }) {
  const url = itemUrl(item)
  if (!url) return null
  const host = linkHost(url)
  return (
    <a className="icon-button row-link" href={url} target="_blank" rel="noreferrer noopener" aria-label={`Open the link: ${host}`} title={host}>
      <ExternalLink size={16} />
    </a>
  )
}

export function ItemRowView({ item, showCategory = true }: { item: ItemRow; showCategory?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <KeepOnChange.Provider value={true}>
      <li className={isDone(item) ? 'item done' : 'item'}>
        <div className="item-line">
          <DoneButton item={item} />
          <button type="button" className="item-main" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            <span className="item-title">{item.title}</span>
            <ItemMeta item={item} showCategory={showCategory} showNew />
          </button>
          <RowLink item={item} />
          <UrgentButton item={item} />
        </div>
        {open && <ItemEditor item={item} onClose={() => setOpen(false)} />}
      </li>
    </KeepOnChange.Provider>
  )
}

/**
 * Moves an open to-do into Urgent (it then shows on Today too), or back out. Shown on rows that
 * aren't urgent yet, and on flagged ones to unflag them; due dates and high priority make a row
 * urgent on their own, so those have nothing to undo here.
 */
function UrgentButton({ item }: { item: ItemRow }) {
  if (!inTaskLists(item) || isDone(item)) return null
  const flagged = item.pinned
  if (!flagged && isUrgent(item, localDate())) return null
  return (
    <button
      type="button"
      className={flagged ? 'keep keep-row urgent-row is-on' : 'keep keep-row urgent-row'}
      aria-pressed={flagged}
      aria-label={flagged ? `Take "${item.title}" out of Urgent` : `Move "${item.title}" to Urgent`}
      title={flagged ? 'Take out of Urgent' : 'Move to Urgent'}
      onClick={() => void updateItem(item.id, keepPatch(item, { pinned: !flagged }))}
    >
      <Flag size={14} strokeWidth={2.4} fill={flagged ? 'currentColor' : 'none'} aria-hidden="true" />
      {!flagged && 'Urgent'}
    </button>
  )
}

/** Saves a text field when it loses focus (or on Enter for single-line fields). */
function TextField({
  label,
  value,
  onSave,
  multiline,
  placeholder,
}: {
  label: string
  value: string
  onSave: (value: string) => void
  multiline?: boolean
  placeholder?: string
}) {
  const [draft, setDraft] = useState(value)
  const [last, setLast] = useState(value)
  // Take in edits from another device unless the user is mid-edit here.
  if (value !== last) {
    setLast(value)
    setDraft(value)
  }
  const commit = () => {
    if (draft.trim() !== value.trim()) onSave(draft.trim())
  }
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? (
        <textarea
          value={draft}
          rows={3}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
      ) : (
        <input
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      )}
    </label>
  )
}

/** Due date, priority and person fields, shared by the item editor and the "Just sorted" tray. */
export function DetailFields({ item }: { item: ItemRow }) {
  const save = useSaveItem(item)
  return (
    <>
      <label className="field">
        <span>Due</span>
        <input type="date" value={item.due_on ?? ''} onChange={(e) => save({ due_on: e.target.value || null })} />
      </label>
      <label className="field">
        <span>Priority</span>
        <select value={item.priority} onChange={(e) => save({ priority: e.target.value as Priority })}>
          {PRIORITIES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <TextField
        label="Person"
        value={item.person ?? ''}
        placeholder="Who it's for or with"
        onSave={(typed) => {
          const patch = personPatch(item, typed)
          if (patch) save(patch)
        }}
      />
    </>
  )
}

function DataDetails({ data }: { data: Record<string, unknown> }) {
  const entries = Object.entries(data ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  if (!entries.length) return null
  return (
    <dl className="details">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{key.replace(/_/g, ' ')}</dt>
          <dd>
            {key === 'url' && typeof value === 'string' && /^https?:\/\//.test(value) ? (
              <a href={value} target="_blank" rel="noreferrer noopener">
                {value}
              </a>
            ) : (
              String(value)
            )}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ItemEditor({ item, onClose }: { item: ItemRow; onClose: () => void }) {
  const kind = getKind(item.kind)
  const save = useSaveItem(item)
  return (
    <div
      className="editor"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <TextField
        label="Title"
        value={item.title}
        onSave={(title) => title && save({ title })}
      />
      <TextField
        label="Notes"
        value={item.body ?? ''}
        multiline
        placeholder="Anything else worth keeping"
        onSave={(body) => save({ body: body || null })}
      />
      <div className="chips">
        <CategoryPicker item={item} />
        <KindPicker item={item} />
      </div>
      <div className="editor-grid">
        <label className="field">
          <span>Status</span>
          <select value={item.status} onChange={(e) => save(statusPatch(item, e.target.value))}>
            {!kind?.statuses.includes(item.status) && <option value={item.status}>{item.status}</option>}
            {kind?.statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <DetailFields item={item} />
      </div>
      <DataDetails data={item.data} />
      <RelatedPanel item={item} />
      <div className="editor-actions">
        <button type="button" className="ghost" onClick={() => save({ pinned: !item.pinned })}>
          {item.pinned ? <FlagOff size={16} /> : <Flag size={16} />}
          {item.pinned ? 'Take out of Urgent' : 'Move to Urgent'}
        </button>
        <button type="button" className="ghost danger" onClick={() => void deleteItem(item.id)}>
          <Trash2 size={16} />
          Delete
        </button>
        <button type="button" className="ghost push" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}
