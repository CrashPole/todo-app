// The routine on Today: the "2 of 4 morning practices done" pill under the greeting, the
// reminder strip of practices still open (each one tap to start, with its streak), and
// the combined Today + This week numbers card.
import { progressText, type DateOnly, type HabitLogRow, type HabitRow, type RoutinePart } from '@kuteos/core'
import { Check } from 'lucide-react'
import { weekCells, type WeekNumbers } from '../lib/morning.ts'
import { logHabit } from '../lib/store.ts'
import { habitStatus, reminderFor, streakText, streakUnit, type DayNumbers } from '../lib/today.ts'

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

export function ReminderStrip({
  habits,
  part,
  logs,
  today,
  heading,
  className,
}: {
  habits: HabitRow[]
  part: RoutinePart
  logs?: readonly HabitLogRow[]
  today?: DateOnly
  heading?: string
  className?: string
}) {
  if (habits.length === 0) return null
  return (
    <section
      className={className ? `today-panel ${className}` : 'today-panel'}
      aria-label={heading ? undefined : 'Reminders'}
      aria-labelledby={heading ? 'today-practices-heading' : undefined}
    >
      {heading && (
        <div className="section-head">
          <h2 id="today-practices-heading">{heading}</h2>
          <a className="muted small" href="#practice">
            Practice
          </a>
        </div>
      )}
      <ul className="reminders">
        {habits.map((h) => {
          const r = reminderFor(h, part)
          const status = logs && today ? habitStatus(h, logs, today) : null
          const streak =
            status && (status.streak.current > 0 || status.streak.longest > 0)
              ? streakText(status.streak, streakUnit(h))
              : null
          return (
            <li key={h.id} className="reminder">
              <div className="reminder-text">
                <strong>{r.title}</strong>
                <span className="muted small">{[r.hint, streak].filter(Boolean).join(' · ')}</span>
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

/** Today and this week together in one compact card, so the two never compete. */
export function NumbersStripCard({ day, week }: { day: DayNumbers; week: WeekNumbers }) {
  const todayCells = [
    { label: 'Tasks done', value: String(day.tasksDone) },
    { label: 'Meditated', value: `${day.minutesMeditated} min` },
    ...(day.practices > 0 ? [{ label: 'Practices', value: `${day.practicesDone} of ${day.practices}` }] : []),
  ]
  const thisWeek = weekCells(week)
  return (
    <section className="today-panel" aria-labelledby="today-numbers-heading">
      <div className="section-head">
        <h2 id="today-numbers-heading">Numbers</h2>
        <a className="muted small" href="#numbers">
          All charts
        </a>
      </div>
      <div className="surface-card numbers-strip">
        <div className="numbers-strip-row">
          <span className="numbers-strip-label">Today</span>
          <dl className="day-numbers">
            {todayCells.map((c) => (
              <div key={c.label}>
                <dt className="muted small">{c.label}</dt>
                <dd>{c.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="numbers-strip-row">
          <span className="numbers-strip-label">This week</span>
          <dl className="day-numbers">
            {thisWeek.map((c) => (
              <div key={c.label}>
                <dt className="muted small">{c.label}</dt>
                <dd>{c.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  )
}

/** The day's numbers, shown on its own when needed. */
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
