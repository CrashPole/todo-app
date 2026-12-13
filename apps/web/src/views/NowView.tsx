// The To do page: add a to-do by hand on top (dumping is the second option there), then what's
// urgent (overdue, due within two days, flagged or high priority), then every other open task
// under its category, and last the tray of items newly sorted from dumps. Tasks count
// as soon as they are sorted, kept or not (a "New" mark shows which). Categories can be folded
// away; the choice is kept on this device.
import { useMemo, useState } from 'react'
import { AddTodo } from '../components/AddTodo.tsx'
import { ItemRowView } from '../components/Item.tsx'
import { PendingCaptures, Tray } from '../components/Tray.tsx'
import { inTaskLists, localDate, todayHeading, todoSections, UNFILED, type TodoGroup } from '../lib/logic.ts'
import { useAppState } from '../lib/store.ts'

const FOLDED_KEY = 'kuteos.todo.folded'

function readFolded(): Set<string> {
  try {
    const raw = localStorage.getItem(FOLDED_KEY)
    const list: unknown = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [])
  } catch {
    return new Set()
  }
}

function writeFolded(folded: Set<string>) {
  try {
    localStorage.setItem(FOLDED_KEY, JSON.stringify([...folded]))
  } catch {
    // Private mode or full storage: folding still works for this visit.
  }
}

export function NowView() {
  const { items, categories, ready } = useAppState()
  const today = localDate()
  const { urgent, groups } = useMemo(() => todoSections(items, categories, today), [items, categories, today])
  const [folded, setFolded] = useState(readFolded)
  const hasAny = items.some(inTaskLists)
  const openCount = groups.reduce((n, g) => n + g.items.length, 0)

  const toggle = (key: string, open: boolean) => {
    setFolded((prev) => {
      const next = new Set(prev)
      if (open) next.delete(key)
      else next.add(key)
      writeFolded(next)
      return next
    })
  }

  return (
    <>
      <div className="now-intro">
        <header className="now-head">
          <h1 className="page-title">To do</h1>
          <span className="now-date">{todayHeading()}</span>
        </header>
      </div>
      <AddTodo autoFocus />
      <PendingCaptures />

      <section className="now-section todo-urgent" aria-labelledby="urgent-heading">
        <div className="section-head">
          <h2 id="urgent-heading">Urgent</h2>
          {urgent.length > 0 && <span className="muted small">Overdue, due soon or flagged</span>}
        </div>
        {urgent.length > 0 ? (
          <ul className="items">
            {urgent.map((item) => (
              <ItemRowView key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          ready && (
            <p className="empty">
              {hasAny
                ? 'Nothing urgent. Overdue, flagged, high-priority and soon-due items show up here.'
                : 'Nothing here yet. Add a to-do above, or dump whatever is on your mind and Kuteos will sort it.'}
            </p>
          )
        )}
      </section>

      {groups.length > 0 && (
        <section className="now-section" aria-labelledby="rest-heading">
          <div className="section-head">
            <h2 id="rest-heading">Everything else</h2>
            <span className="muted small">
              {openCount} open {openCount === 1 ? 'task' : 'tasks'}
            </span>
          </div>
          <div className="todo-groups">
            {groups.map((group) => (
              <TodoGroupView
                key={group.key}
                group={group}
                open={!folded.has(group.key)}
                onToggle={(open) => toggle(group.key, open)}
              />
            ))}
          </div>
        </section>
      )}

      <Tray kinds={['task']} elsewhere />
    </>
  )
}

function TodoGroupView({
  group,
  open,
  onToggle,
}: {
  group: TodoGroup
  open: boolean
  onToggle: (open: boolean) => void
}) {
  const name = group.category?.name ?? 'Unfiled'
  const href = `#categories/${encodeURIComponent(group.category?.id ?? UNFILED)}`
  return (
    <details
      className="todo-group"
      open={open}
      onToggle={(e) => {
        const now = (e.currentTarget as HTMLDetailsElement).open
        if (now !== open) onToggle(now)
      }}
    >
      <summary className="todo-group-head">
        <span className="dot" style={{ background: group.category?.colour ?? 'var(--faint)' }} />
        <span className="todo-group-name">{name}</span>
        <span className="room-count">{group.items.length}</span>
        <a className="todo-group-link muted small" href={href} onClick={(e) => e.stopPropagation()}>
          Open
        </a>
      </summary>
      <ul className="items">
        {group.items.map((item) => (
          <ItemRowView key={item.id} item={item} showCategory={false} />
        ))}
      </ul>
    </details>
  )
}
