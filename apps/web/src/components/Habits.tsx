// A habit as a row: every habit (built-in or custom) can be ticked by tapping its circle,
// while built-ins also fill in automatically from the timer, entries, or reading list.
// On Practice each row also has a picker for its routine (morning, evening, any time).
import type { DateOnly, HabitLogRow, HabitRow } from '@kuteos/core'
import { Check } from 'lucide-react'
import { useState } from 'react'
import { logHabit, unlogHabit, updateHabit } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { habitStatus, ROUTINE_CHOICES, streakText, streakUnit } from '../lib/today.ts'
import { ChipSelect } from './Item.tsx'

const AUTO_HINT: Record<string, string> = {
  meditate: 'Tap to tick · or from timer',
  gratitude: 'Tap to tick · or from Gratitude',
  journal: 'Tap to tick · or from Journal',
  run: 'Tap to tick · or from Strava',
  read: 'Tap to tick · or from Read',
}

const AUTO_SOURCE_PAGE: Record<string, string> = {
  meditation: 'Meditate',
  gratitude: 'Gratitude',
  journal: 'Journal',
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
  const [busy, setBusy] = useState(false)
  const s = habitStatus(habit, logs, today)
  const manual = habit.source === 'manual'
  const state = s.week
    ? `${s.week.progress} of ${s.week.target} this week`
    : s.done
      ? 'Done today'
      : manual
        ? 'Not yet today'
        : (habit.key && AUTO_HINT[habit.key]) || 'Tap to tick'

  const toggle = async () => {
    if (busy) return
    setBusy(true)
    try {
      if (!s.loggedToday) {
        await logHabit(habit.id)
        return
      }
      const todays = logs.filter((l) => l.habit_id === habit.id && l.local_date === today && l.source !== 'rest')
      const manualLogs = todays.filter((l) => l.source === 'manual')
      if (manualLogs.length > 0) {
        for (const l of manualLogs) await unlogHabit(habit.id, { logId: l.id })
        return
      }
      const autoSource = todays[0]?.source
      const where = autoSource && AUTO_SOURCE_PAGE[autoSource]
      if (where) {
        showToast(`Logged from ${where} — edit or delete it there to undo.`)
      } else {
        await unlogHabit(habit.id, { date: today })
      }
    } finally {
      setBusy(false)
    }
  }

  const checked = s.loggedToday

  return (
    <li className={checked ? 'item habit-row done' : 'item habit-row'}>
      <div className="item-line">
        <button
          type="button"
          className={checked ? 'check checked' : 'check'}
          disabled={busy}
          aria-label={s.loggedToday ? `Untick ${habit.name} for today` : `Tick ${habit.name} for today`}
          aria-pressed={checked}
          onClick={() => void toggle()}
        >
          {checked && <Check size={14} strokeWidth={2.6} />}
        </button>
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
