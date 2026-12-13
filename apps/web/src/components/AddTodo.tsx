// The top of the To do page: type a to-do and press Enter. It is saved as a task at once,
// already kept, with no trip through the sorter. A category, a due date and an urgent flag
// show once something is typed. Dumping a messier thought is the second option, one tap away.
import { CalendarDays, Flag, Plus, Sparkles, Tag } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { CAPTURE_EVENT } from '../lib/desktop.ts'
import { isUrgent, localDate } from '../lib/logic.ts'
import { addTask, getState, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { dueFor, taskCategories, taskTitle, type DueChoice } from '../lib/todo.ts'
import { ChipSelect } from './Item.tsx'

const NO_CATEGORY = ''

const DUE_LABEL: Record<DueChoice, string> = {
  none: 'No date',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'In a week',
  pick: 'Pick a date…',
}

export function AddTodo({ autoFocus = false }: { autoFocus?: boolean }) {
  const { categories } = useAppState()
  const life = useMemo(() => taskCategories(categories), [categories])
  const [text, setText] = useState('')
  const [categoryId, setCategoryId] = useState(NO_CATEGORY)
  const [due, setDue] = useState<DueChoice>('none')
  const [picked, setPicked] = useState<string>('')
  const [urgent, setUrgent] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const today = localDate()
  const typed = taskTitle(text) !== null
  const category = life.find((c) => c.id === categoryId)

  useEffect(() => {
    // Focus on a computer; don't pop the keyboard up on phones.
    if (autoFocus && window.matchMedia('(hover: hover) and (pointer: fine)').matches) input.current?.focus()
  }, [autoFocus])

  const reset = () => {
    setText('')
    setCategoryId(NO_CATEGORY)
    setDue('none')
    setPicked('')
    setUrgent(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!typed || busy) return
    setBusy(true)
    const dueOn = dueFor(due, today, picked || null)
    const id = await addTask({ title: text, categoryId: categoryId || null, dueOn, urgent })
    setBusy(false)
    if (!id) return
    const row = getState().items.find((i) => i.id === id)
    const where = row && isUrgent(row, today) ? 'Urgent' : category?.name ?? 'Unfiled'
    showToast(`Added to ${where}.`)
    reset()
    input.current?.focus()
  }

  return (
    <form className={typed ? 'todo-add open' : 'todo-add'} onSubmit={(e) => void submit(e)} aria-label="Add a to-do">
      <div className="todo-add-row">
        <Plus className="todo-add-icon" size={18} strokeWidth={2.2} aria-hidden="true" />
        <label htmlFor="todo-add-text" className="sr-only">
          New to-do
        </label>
        <input
          id="todo-add-text"
          ref={input}
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && text) {
              e.preventDefault()
              reset()
            }
          }}
          placeholder="Add a to-do…"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={300}
        />
        <button type="submit" className="primary todo-add-submit" disabled={!typed || busy}>
          {busy ? 'Adding…' : 'Add'}
        </button>
      </div>

      {typed && (
        <div className="todo-add-options chips">
          <ChipSelect
            label="Category"
            value={categoryId}
            onChange={setCategoryId}
            display={
              <>
                {category ? (
                  <span className="dot" style={{ background: category.colour ?? 'var(--faint)' }} />
                ) : (
                  <Tag size={13} aria-hidden="true" />
                )}
                {category?.name ?? 'Category'}
              </>
            }
          >
            <option value={NO_CATEGORY}>No category</option>
            {life.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </ChipSelect>
          <ChipSelect
            label="Due"
            value={due}
            onChange={(v) => setDue(v as DueChoice)}
            display={
              <>
                <CalendarDays size={13} aria-hidden="true" />
                {due === 'none' ? 'Due' : due === 'pick' ? (picked ? shortDate(picked) : 'Pick a date') : DUE_LABEL[due]}
              </>
            }
          >
            {(Object.keys(DUE_LABEL) as DueChoice[]).map((k) => (
              <option key={k} value={k}>
                {DUE_LABEL[k]}
              </option>
            ))}
          </ChipSelect>
          {due === 'pick' && (
            <label className="chip todo-add-date">
              <span className="sr-only">Due date</span>
              <input type="date" min={today} value={picked} onChange={(e) => setPicked(e.target.value)} />
            </label>
          )}
          <button
            type="button"
            className="chip todo-add-flag"
            aria-pressed={urgent}
            onClick={() => setUrgent((v) => !v)}
          >
            <Flag size={13} aria-hidden="true" />
            Urgent
          </button>
        </div>
      )}

      <div className="todo-add-alt">
        <button type="button" className="ghost small" onClick={() => window.dispatchEvent(new Event(CAPTURE_EVENT))}>
          <Sparkles size={14} aria-hidden="true" />
          Or dump a thought, voice note or photo
        </button>
      </div>
    </form>
  )
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
