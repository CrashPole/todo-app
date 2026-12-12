// The routine on Today: the "2 of 4 morning practices done" pill under the greeting, the
// reminder strip of practices still open (each one tap to start), and the day's numbers
// in the evening. Which practices are open: @kuteos/core routines.ts.
import { progressText, type RoutinePart } from '@kuteos/core'
import type { HabitRow } from '@kuteos/core'
import { Check } from 'lucide-react'
import { logHabit } from '../lib/store.ts'
import { reminderFor, type DayNumbers } from '../lib/today.ts'

/** The pill with a dot per practice, lit when done. */
export function RoutinePill({ progress }: { progress: { part: RoutinePart; done: number; total: number } }) {
  const text = progressText(progress)
  if (!text) return null
  const dots = Math.min(progress.total, 8)
  return (
    <div className="routine-pill">
      <span className="routine-dots" aria-hidden="true">
        {Array.from({ length: dots }, (_, i) => (
          <span key={i} className={i < progress.done ? 'routine-dot on' : 'routine-dot'} />
        ))}
      </span>
      <span>{text}</span>
    </div>
  )
}

export function ReminderStrip({ habits, part }: { habits: HabitRow[]; part: RoutinePart }) {
  if (habits.length === 0) return null
  return (
    <section aria-label="Reminders">
      <ul className="reminders">
        {habits.map((h) => {
          const r = reminderFor(h, part)
          return (
            <li key={h.id} className="reminder">
              <div className="reminder-text">
                <strong>{r.title}</strong>
                <span className="muted small">{r.hint}</span>
              </div>
              {r.href ? (
                <a className="reminder-start" href={r.href}>
                  {r.action}
                </a>
              ) : (
                <button
                  type="button"
                  className="reminder-start"
                  aria-label={`Tick ${h.name} for today`}
                  onClick={() => void logHabit(h.id)}
                >
                  <Check size={14} strokeWidth={2.6} aria-hidden="true" />
                  {r.action}
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** The day's numbers, shown high up in the evening. */
export function DayNumbersCard({ numbers }: { numbers: DayNumbers }) {
  const cells = [
    { label: 'Tasks done', value: String(numbers.tasksDone) },
    { label: 'Meditated', value: `${numbers.minutesMeditated} min` },
    ...(numbers.practices > 0 ? [{ label: 'Practices', value: `${numbers.practicesDone} of ${numbers.practices}` }] : []),
  ]
  return (
    <section aria-labelledby="today-day-heading">
      <div className="section-head">
        <h2 id="today-day-heading">Today in numbers</h2>
        <a className="muted small" href="#numbers">
          Numbers
        </a>
      </div>
      <dl className="day-numbers">
        {cells.map((c) => (
          <div key={c.label}>
            <dt className="muted small">{c.label}</dt>
            <dd>{c.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
