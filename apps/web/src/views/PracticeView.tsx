// Practice: the habits grouped into the morning and evening routines (and any time), each
// with today's tick, its streak and a picker to move it to another routine. Meditate,
// Gratitude and Journal have their own pages (the tabs above).
import { routineHabits, routineTimes, timeText } from '@kuteos/core'
import { Plus } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { HabitList } from '../components/Habits.tsx'
import { addHabit, habitToday, useAppState } from '../lib/store.ts'
import { activeHabits, ROUTINE_CHOICES } from '../lib/today.ts'
import type { HabitRow } from '@kuteos/core'

export function PracticeView() {
  const { habits, habitLogs, profile, ready } = useAppState()
  const today = habitToday()
  const list = useMemo(() => activeHabits(habits), [habits])
  const [name, setName] = useState('')
  const [routine, setRoutine] = useState<HabitRow['routine']>('any')
  const times = routineTimes(profile?.morning_time, profile?.evening_time)
  const when: Record<HabitRow['routine'], string> = {
    morning: `On Today until ${timeText(times.morningEnd)}`,
    evening: `On Today from ${timeText(times.eveningStart)}`,
    any: 'Daily ones remind all day',
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    void addHabit({ name, routine })
    setName('')
  }

  return (
    <>
      <section aria-labelledby="practice-heading">
        <div className="section-head">
          <h1 id="practice-heading" className="page-title">Habits and routines</h1>
          <span className="muted small">Tap any circle to tick for today</span>
        </div>
        {list.length === 0 && ready && <p className="empty">No habits yet.</p>}
        {ROUTINE_CHOICES.map((choice) => {
          const group = routineHabits(list, choice.value)
          if (group.length === 0) return null
          const id = `practice-${choice.value}-heading`
          return (
            <section key={choice.value} className="routine-group" aria-labelledby={id}>
              <div className="section-head">
                <h3 id={id}>{choice.label}</h3>
                <span className="muted small">{when[choice.value]}</span>
              </div>
              <div className="surface-card habit-card">
                <HabitList habits={group} logs={habitLogs} today={today} routinePicker />
              </div>
            </section>
          )
        })}
        <form className="settings-add practice-add surface-card" onSubmit={add} aria-label="Add a habit">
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
          <label className="field practice-routine">
            <span>Routine</span>
            <select value={routine} onChange={(e) => setRoutine(e.target.value as HabitRow['routine'])}>
              {ROUTINE_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.short}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="primary" disabled={!name.trim()}>
            <Plus size={16} />
            Add
          </button>
        </form>
      </section>
    </>
  )
}
