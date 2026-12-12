// Practice: habits with today's tick and their streak. Meditate, Gratitude and Journal
// get their own pages later (M1, GR1, J1); until then they fill in by themselves.
import { Plus } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { HabitList } from '../components/Habits.tsx'
import { addHabit, habitToday, useAppState } from '../lib/store.ts'
import { activeHabits } from '../lib/today.ts'

export function PracticeView() {
  const { habits, habitLogs, ready } = useAppState()
  const today = habitToday()
  const list = useMemo(() => activeHabits(habits), [habits])
  const [name, setName] = useState('')

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void addHabit({ name })
    setName('')
  }

  return (
    <>
      <section aria-labelledby="practice-heading">
        <div className="section-head">
          <h2 id="practice-heading">Habits</h2>
          <span className="muted small">Tick the ones you do by hand</span>
        </div>
        {list.length > 0 ? (
          <HabitList habits={list} logs={habitLogs} today={today} />
        ) : (
          ready && <p className="empty">No habits yet.</p>
        )}
        <form className="settings-add practice-add" onSubmit={add} aria-label="Add a habit">
          <label className="field">
            <span>New habit</span>
            <input
              type="text"
              placeholder="Stretch, no phone after 22:00 …"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button type="submit" className="primary" disabled={!name.trim()}>
            <Plus size={16} />
            Add
          </button>
        </form>
      </section>

      <section aria-labelledby="practice-soon-heading">
        <div className="section-head">
          <h2 id="practice-soon-heading">Coming soon</h2>
        </div>
        <p className="empty">
          Meditate (a timer and a calendar), Gratitude (three good things) and Journal get their own pages here. Their
          streaks above fill in from them.
        </p>
      </section>
    </>
  )
}
