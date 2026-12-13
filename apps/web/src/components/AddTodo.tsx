// The top of the To do page: type a to-do and press Enter. It is saved as a task at once,
// already kept, with no trip through the sorter. A category, a due date and an urgent flag
// show as soon as the box is tapped. A quiet "AI sorts it" switch sends it to the sorter
// instead, which picks the category and date (the choice is kept on this device). Dumping a
// messier thought is the other option, one tap away.
import { CalendarDays, Flag, Mic, Plus, Sparkles, Tag } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { CAPTURE_EVENT } from '../lib/desktop.ts'
import { isUrgent, localDate } from '../lib/logic.ts'
import { addCapture, addTask, getState, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { dueFor, taskCategories, taskTitle, type DueChoice } from '../lib/todo.ts'
import { ChipSelect } from './Item.tsx'

const NO_CATEGORY = ''
const AI_KEY = 'kuteos.todo.ai'

function readAi(): boolean {
  try {
    return localStorage.getItem(AI_KEY) === '1'
  } catch {
    return false
  }
}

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
  const [ai, setAi] = useState(readAi)
  const [active, setActive] = useState(false)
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
    if (ai) {
      try {
        const { queued } = await addCapture(text.trim())
        showToast(queued ? 'Saved on this device. It will be sorted once you are online.' : 'Sorting it now. It will appear in its category.')
        reset()
        input.current?.focus()
      } catch {
        showToast('Could not send that to the sorter. Try again.')
      } finally {
        setBusy(false)
      }
      return
    }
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

  const toggleAi = () => {
    setAi((on) => {
      try {
        localStorage.setItem(AI_KEY, on ? '0' : '1')
      } catch {
        // kept for this visit only
      }
      return !on
    })
    input.current?.focus()
  }

  const showOptions = typed || active

  return (
    <form
      className={showOptions ? 'todo-add open' : 'todo-add'}
      onSubmit={(e) => void submit(e)}
      aria-label="Add a to-do"
      onFocus={() => setActive(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setActive(false)
      }}
    >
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
          {busy ? 'Adding…' : ai ? 'Sort' : 'Add'}
        </button>
      </div>

      {showOptions && (
        <div className="todo-add-options chips">
          {ai ? (
            <span className="todo-add-ai-note muted small">Kuteos picks the category, date and urgency.</span>
          ) : (
            <>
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
            </>
          )}
          <button
            type="button"
            className="chip todo-add-ai"
            aria-pressed={ai}
            onClick={toggleAi}
            title={ai ? 'Turn AI sorting off and pick the category yourself' : 'Let AI pick the category and date'}
          >
            <Sparkles size={13} aria-hidden="true" />
            {ai ? 'AI sorts it' : 'AI sort'}
          </button>
        </div>
      )}

      <div className="todo-add-alt">
        <button type="button" className="ghost small" onClick={() => window.dispatchEvent(new Event(CAPTURE_EVENT))}>
          <Mic size={14} aria-hidden="true" />
          Or dump a thought, voice note or photo
        </button>
      </div>
    </form>
  )
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
}
