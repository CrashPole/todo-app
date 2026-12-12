// A habit as a row: a tick for habits logged by hand, a quiet state for ones that fill
// in by themselves (timer, entries, Strava), and the streak beside it. On Practice each
// row also has a picker for its routine (morning, evening, any time).
import type { DateOnly, HabitLogRow, HabitRow } from '@kuteos/core'
import { Check } from 'lucide-react'
import { logHabit, unlogHabit, updateHabit } from '../lib/store.ts'
import { habitStatus, ROUTINE_CHOICES, streakText, streakUnit } from '../lib/today.ts'
import { ChipSelect } from './Item.tsx'

const AUTO_HINT: Record<string, string> = {
  meditate: 'From the meditation timer',
  gratitude: 'From a gratitude entry',
  journal: 'From a journal entry',
  run: 'From Strava',
  read: 'From the reading list',
}

export function HabitList({
  habits,
  logs,
  today,
  routinePicker = false,
}: {
  habits: HabitRow[]
  logs: HabitLogRow[]
  today: DateOnly
  /** Show the routine picker on each row (Practice). */
  routinePicker?: boolean
}) {
  return (
    <ul className="items habit-list">
      {habits.map((h) => (
        <HabitRowView key={h.id} habit={h} logs={logs} today={today} routinePicker={routinePicker} />
      ))}
    </ul>
  )
}

function HabitRowView({
  habit,
  logs,
  today,
  routinePicker,
}: {
  habit: HabitRow
  logs: HabitLogRow[]
  today: DateOnly
  routinePicker: boolean
}) {
  const s = habitStatus(habit, logs, today)
  const manual = habit.source === 'manual'
  const state = s.week
    ? `${s.week.progress} of ${s.week.target} this week`
    : s.done
      ? 'Done today'
      : manual
        ? 'Not yet today'
        : (habit.key && AUTO_HINT[habit.key]) || 'Fills in by itself'

  return (
    <li className="item habit-row">
      <div className="item-line">
        {manual ? (
          <button
            type="button"
            className={s.loggedToday ? 'check checked' : 'check'}
            aria-label={s.loggedToday ? `Untick ${habit.name} for today` : `Tick ${habit.name} for today`}
            aria-pressed={s.loggedToday}
            onClick={() => void (s.loggedToday ? unlogHabit(habit.id) : logHabit(habit.id))}
          >
            {s.loggedToday && <Check size={14} strokeWidth={2.6} />}
          </button>
        ) : (
          <span className={s.done ? 'check checked habit-auto' : 'check habit-auto'} aria-hidden="true">
            {s.done && <Check size={14} strokeWidth={2.6} />}
          </span>
        )}
        <div className="item-main">
          <span className="habit-name">{habit.name}</span>
          <span className="muted small habit-state">{state}</span>
        </div>
        {routinePicker && (
          <ChipSelect
            label={`Routine for ${habit.name}`}
            value={habit.routine}
            onChange={(v) => void updateHabit(habit.id, { routine: v as HabitRow['routine'] })}
            display={<span className="small">{ROUTINE_CHOICES.find((c) => c.value === habit.routine)?.short}</span>}
          >
            {ROUTINE_CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </ChipSelect>
        )}
        <span className="muted small habit-streak">{streakText(s.streak, streakUnit(habit))}</span>
      </div>
    </li>
  )
}
