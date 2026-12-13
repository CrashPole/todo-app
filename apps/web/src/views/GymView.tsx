// Gym (GY1): today's workout from the weekly routine, with each set ticked off as it's done
// (filled in from last time), a rest timer with Meditate's bells, and the routine's editor.
// The data and its syncing: lib/gymSync.ts; the sums: lib/gym.ts.

import { Check, Minus, Plus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { playBell, unlockAudio } from '../lib/bells.ts'
import {
  bests,
  clockText,
  cleanName,
  cleanWeight,
  isGymHabitName,
  isRest,
  lastTime,
  MAX_EXERCISES,
  MAX_SETS,
  nextSession,
  prefill,
  progress,
  readRoutine,
  REST_CHOICES,
  sessionText,
  setsOn,
  setText,
  targetText,
  TEMPLATES,
  WEEKDAYS,
  WEEKDAYS_SHORT,
  weekdayIndex,
  type Best,
  type GymDay,
  type GymExercise,
  type GymRoutine,
  type GymSet,
} from '../lib/gym.ts'
import { pickSession, removeSet, saveRoutine, saveSet, sessionWeekday, useGym } from '../lib/gymSync.ts'
import { addHabit, habitToday, logHabit, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { activeHabits } from '../lib/today.ts'

const REST_KEY = 'kuteos.gym.rest'

function savedRest(): number {
  try {
    const v = Number(localStorage.getItem(REST_KEY))
    return (REST_CHOICES as readonly number[]).includes(v) ? v : 90
  } catch {
    return 90
  }
}

/** Every exercise name in the templates, offered while typing one. */
const KNOWN_EXERCISES = [...new Set(TEMPLATES.flatMap((t) => t.make().flatMap((d) => d.exercises.map((e) => e.name))))].sort()

export function GymView() {
  const gym = useGym()
  const [editing, setEditing] = useState(false)

  if (gym.status === 'missing') {
    return (
      <section aria-labelledby="gym-heading">
        <h1 id="gym-heading" className="page-title">Gym</h1>
        <p className="empty">The Gym page needs a database update that isn't on the server yet.</p>
      </section>
    )
  }
  if (!gym.routine) {
    return (
      <section aria-labelledby="gym-heading">
        <h1 id="gym-heading" className="page-title">Gym</h1>
        {gym.status === 'loading' ? (
          <p className="muted small" aria-busy="true">Loading your routine…</p>
        ) : gym.status === 'error' ? (
          <p className="empty">Your routine couldn't be loaded. Check the connection and pull down to try again.</p>
        ) : (
          <Templates onPick={(r) => void saveRoutine(r)} />
        )}
      </section>
    )
  }
  if (editing) return <RoutineEditor routine={gym.routine} onDone={() => setEditing(false)} />
  return <Workout routine={gym.routine} sets={gym.sets} pick={gym.pick} onEdit={() => setEditing(true)} />
}

function Templates({ onPick }: { onPick: (r: GymRoutine) => void }) {
  return (
    <>
      <p className="muted gym-intro">Pick a weekly routine to start from. You can change every day and exercise after.</p>
      <div className="gym-templates">
        {TEMPLATES.map((t) => (
          <button key={t.id} type="button" className="surface-card gym-template" onClick={() => onPick(t.make())}>
            <strong>{t.name}</strong>
            <span className="muted small">{t.hint}</span>
          </button>
        ))}
      </div>
    </>
  )
}

function Workout({
  routine,
  sets,
  pick,
  onEdit,
}: {
  routine: GymRoutine
  sets: GymSet[]
  pick: { date: string; weekday: number } | null
  onEdit: () => void
}) {
  const { habits, habitLogs } = useAppState()
  const today = habitToday()
  const own = weekdayIndex(today)
  const weekday = sessionWeekday({ pick }, today, own)
  const day = routine[weekday]
  const best = useMemo(() => new Map(bests(sets).map((b) => [b.exercise.toLowerCase(), b])), [sets])
  const done = progress(day, sets, today)
  const [rest, setRest] = useState(savedRest)
  const [restEnd, setRestEnd] = useState<number | null>(null)
  const gymHabit = activeHabits(habits).find((h) => isGymHabitName(h.name)) ?? null
  const ticked = gymHabit ? habitLogs.some((l) => l.habit_id === gymHabit.id && l.local_date === today && l.source !== 'rest') : false
  const next = isRest(day) ? nextSession(routine, today) : null

  const startRest = () => {
    unlockAudio()
    setRestEnd(Date.now() + rest * 1000)
  }

  const finish = async () => {
    const n = done.sets
    if (gymHabit) {
      if (!ticked) await logHabit(gymHabit.id)
      showToast(`Workout done · ${n} set${n === 1 ? '' : 's'}. ${gymHabit.name} ticked for today.`)
    } else {
      showToast(`Workout done · ${n} set${n === 1 ? '' : 's'}.`, {
        label: 'Add a Gym habit',
        run: () => {
          void addHabit({ name: 'Gym', routine: 'any' }).then((id) => id && logHabit(id))
        },
      })
    }
    setRestEnd(null)
  }

  return (
    <section className="gym-view" aria-labelledby="gym-heading">
      <div className="section-head">
        <div>
          <h1 id="gym-heading" className="page-title">{isRest(day) ? 'Rest day' : day.name}</h1>
          <p className="muted small gym-sub">
            {WEEKDAYS[own]}
            {!isRest(day) && ` · ${day.exercises.length} exercise${day.exercises.length === 1 ? '' : 's'}`}
            {!isRest(day) && done.sets > 0 && ` · ${done.done} of ${done.total} done`}
          </p>
        </div>
        <button type="button" className="ghost small" onClick={onEdit}>
          Edit routine
        </button>
      </div>

      <div className="gym-controls">
        <label className="field gym-session-pick">
          <span>Today's session</span>
          <select
            value={weekday === own ? 'own' : String(weekday)}
            onChange={(e) => pickSession(today, e.target.value === 'own' ? null : Number(e.target.value))}
          >
            <option value="own">{`${WEEKDAYS_SHORT[own]} · ${isRest(routine[own]) ? 'Rest' : routine[own].name} (today's)`}</option>
            {routine.map((d, i) =>
              i === own || isRest(d) ? null : (
                <option key={i} value={i}>
                  {`${WEEKDAYS_SHORT[i]} · ${d.name}`}
                </option>
              ),
            )}
          </select>
        </label>
        {!isRest(day) && (
          <label className="field gym-rest-pick">
            <span>Rest between sets</span>
            <select
              value={rest}
              onChange={(e) => {
                const v = Number(e.target.value)
                setRest(v)
                try {
                  localStorage.setItem(REST_KEY, String(v))
                } catch {
                  // fine
                }
              }}
            >
              {REST_CHOICES.map((s) => (
                <option key={s} value={s}>
                  {clockText(s)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isRest(day) ? (
        <p className="empty">
          Nothing planned today.{' '}
          {next ? `Next: ${WEEKDAYS[next.weekday]}, ${next.day.name}. ` : ''}To train anyway, pick a session above.
        </p>
      ) : (
        <>
          <ol className="gym-exercises">
            {day.exercises.map((e, i) => (
              <ExerciseCard
                key={`${weekday}-${i}-${e.name}`}
                exercise={e}
                date={today}
                today={setsOn(sets, e.name, today)}
                last={lastTime(sets, e.name, today)}
                best={best.get(cleanName(e.name).toLowerCase()) ?? null}
                onSaved={startRest}
              />
            ))}
          </ol>
          <div className="gym-finish">
            <button type="button" className="primary" disabled={done.sets === 0} onClick={() => void finish()}>
              <Check size={16} aria-hidden="true" />
              {ticked ? 'Done today' : 'Finish workout'}
            </button>
            {gymHabit && <span className="muted small">Finishing ticks “{gymHabit.name}”.</span>}
          </div>
        </>
      )}
      {restEnd !== null && <RestTimer end={restEnd} onChange={setRestEnd} />}
    </section>
  )
}

function ExerciseCard({
  exercise,
  date,
  today,
  last,
  best,
  onSaved,
}: {
  exercise: GymExercise
  date: string
  today: GymSet[]
  last: GymSet[]
  best: Best | null
  onSaved: () => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const [extra, setExtra] = useState(0)
  const top = Math.max(0, ...today.map((s) => s.set_no))
  const count = Math.min(MAX_SETS, Math.max(exercise.sets, top) + extra)
  const complete = today.length >= exercise.sets

  return (
    <li className={`surface-card gym-exercise${complete ? ' complete' : ''}`}>
      <div className="gym-exercise-head">
        <h2 className="gym-exercise-name">{exercise.name}</h2>
        <span className="muted small">{targetText(exercise)}</span>
      </div>
      {(last.length > 0 || best) && (
        <p className="muted small gym-history">
          {last.length > 0 && <span>Last time: {last.map(setText).join(', ')}</span>}
          {best && <span>Best: {setText(best)}</span>}
        </p>
      )}
      <div className="gym-sets" role="group" aria-label={`${exercise.name} sets`}>
        {Array.from({ length: count }, (_, i) => i + 1).map((n) => {
          const s = today.find((x) => x.set_no === n)
          return (
            <button
              key={n}
              type="button"
              className={`gym-set${s ? ' done' : ''}`}
              aria-pressed={open === n}
              aria-label={s ? `Set ${n}: ${setText(s)}. Change it` : `Set ${n}: log it`}
              onClick={() => setOpen(open === n ? null : n)}
            >
              {s ? (
                <>
                  <Check size={13} aria-hidden="true" />
                  {s.weight === null ? `${s.reps}` : `${String(Number(s.weight.toFixed(2)))}×${s.reps}`}
                </>
              ) : (
                `Set ${n}`
              )}
            </button>
          )
        })}
        {count < MAX_SETS && (
          <button type="button" className="gym-set add" aria-label={`Add a set to ${exercise.name}`} onClick={() => setExtra((x) => x + 1)}>
            <Plus size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {open !== null && (
        <SetEditor
          key={open}
          label={`${exercise.name}, set ${open}`}
          saved={today.find((x) => x.set_no === open) ?? null}
          start={prefill(exercise, open, today, last)}
          onCancel={() => setOpen(null)}
          onSave={(reps, weight) => {
            const isNew = !today.some((x) => x.set_no === open)
            if (isNew) onSaved()
            setOpen(null)
            void saveSet({ date, exercise: exercise.name, setNo: open, reps, weight })
          }}
          onRemove={(s) => {
            setOpen(null)
            void removeSet(s)
          }}
        />
      )}
    </li>
  )
}

function SetEditor({
  label,
  saved,
  start,
  onSave,
  onCancel,
  onRemove,
}: {
  label: string
  saved: GymSet | null
  start: { reps: number; weight: number | null }
  onSave: (reps: number, weight: number | null) => void
  onCancel: () => void
  onRemove: (s: GymSet) => void
}) {
  const from = saved ?? start
  const [reps, setReps] = useState(String(from.reps))
  const [weight, setWeight] = useState(from.weight === null ? '' : String(from.weight))
  const repsN = Math.round(Number(reps))
  const ok = Number.isFinite(repsN) && repsN >= 0 && repsN <= 1000 && reps.trim() !== ''
  const step = (by: number) => {
    const w = cleanWeight(weight) ?? 0
    setWeight(String(Math.max(0, w + by)))
  }

  return (
    <form
      className="gym-set-editor"
      aria-label={label}
      onSubmit={(e) => {
        e.preventDefault()
        if (ok) onSave(repsN, cleanWeight(weight))
      }}
    >
      <div className="gym-stepper">
        <span className="gym-stepper-label">Weight (kg)</span>
        <button type="button" className="icon-button" aria-label="2.5 kg less" onClick={() => step(-2.5)}>
          <Minus size={16} />
        </button>
        <input
          type="text"
          inputMode="decimal"
          placeholder="Body"
          aria-label="Weight in kilograms, empty for bodyweight"
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
        />
        <button type="button" className="icon-button" aria-label="2.5 kg more" onClick={() => step(2.5)}>
          <Plus size={16} />
        </button>
      </div>
      <div className="gym-stepper">
        <span className="gym-stepper-label">Reps</span>
        <button type="button" className="icon-button" aria-label="One rep less" onClick={() => setReps(String(Math.max(0, (Number(reps) || 0) - 1)))}>
          <Minus size={16} />
        </button>
        <input type="text" inputMode="numeric" aria-label="Reps" value={reps} onChange={(e) => setReps(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        <button type="button" className="icon-button" aria-label="One rep more" onClick={() => setReps(String((Number(reps) || 0) + 1))}>
          <Plus size={16} />
        </button>
      </div>
      <div className="gym-set-actions">
        <button type="submit" className="primary" disabled={!ok}>
          <Check size={16} aria-hidden="true" /> {saved ? 'Save' : 'Done'}
        </button>
        {saved && (
          <button type="button" className="ghost small danger" onClick={() => onRemove(saved)}>
            <Trash2 size={15} aria-hidden="true" /> Remove
          </button>
        )}
        <button type="button" className="ghost small" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function RestTimer({ end, onChange }: { end: number; onChange: (end: number | null) => void }) {
  const [now, setNow] = useState(Date.now())
  const left = (end - now) / 1000

  // The bell rings once when the rest is over; the bar closes a few seconds later.
  useEffect(() => {
    const wait = Math.max(0, end - Date.now())
    const tick = window.setInterval(() => setNow(Date.now()), 250)
    const ring = window.setTimeout(() => {
      playBell('kangse', 2)
      navigator.vibrate?.([200, 100, 200])
    }, wait)
    const close = window.setTimeout(() => onChange(null), wait + 4000)
    return () => {
      window.clearInterval(tick)
      window.clearTimeout(ring)
      window.clearTimeout(close)
    }
  }, [end, onChange])

  return (
    <div className="gym-rest" role="timer" aria-live="off" aria-label="Rest timer">
      <span className="gym-rest-time">{left > 0 ? `Rest ${clockText(left)}` : 'Next set'}</span>
      <button type="button" className="ghost small" onClick={() => onChange(end - 15_000)} aria-label="15 seconds less">
        −15
      </button>
      <button type="button" className="ghost small" onClick={() => onChange(end + 15_000)} aria-label="15 seconds more">
        +15
      </button>
      <button type="button" className="icon-button" onClick={() => onChange(null)} aria-label="Stop the rest timer">
        <X size={16} />
      </button>
    </div>
  )
}

const copy = (r: GymRoutine): GymRoutine => r.map((d) => ({ name: d.name, exercises: d.exercises.map((e) => ({ ...e })) }))

function RoutineEditor({ routine, onDone }: { routine: GymRoutine; onDone: () => void }) {
  const [draft, setDraft] = useState(() => copy(routine))
  const [saving, setSaving] = useState(false)
  const change = (i: number, f: (d: GymDay) => GymDay) => setDraft((r) => r.map((d, j) => (j === i ? f(d) : d)))
  const changeEx = (i: number, k: number, patch: Partial<GymExercise>) =>
    change(i, (d) => ({ ...d, exercises: d.exercises.map((e, j) => (j === k ? { ...e, ...patch } : e)) }))

  const save = async () => {
    const clean = readRoutine(draft)
    if (!clean) return
    setSaving(true)
    const ok = await saveRoutine(clean)
    setSaving(false)
    if (ok) onDone()
  }

  return (
    <section className="gym-view gym-editor" aria-labelledby="gym-edit-heading">
      <div className="section-head">
        <h1 id="gym-edit-heading" className="page-title">Your routine</h1>
        <label className="field gym-template-pick">
          <span>Start over from</span>
          <select
            value=""
            onChange={(e) => {
              const t = TEMPLATES.find((x) => x.id === e.target.value)
              if (t && window.confirm(`Replace the whole week with ${t.name}?`)) setDraft(t.make())
            }}
          >
            <option value="">A template…</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <datalist id="gym-exercise-names">
        {KNOWN_EXERCISES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {draft.map((day, i) => (
        <fieldset key={i} className="surface-card gym-day">
          <legend className="gym-day-legend">
            {WEEKDAYS[i]} <span className="muted small">{sessionText(day)}</span>
          </legend>
          <label className="field">
            <span>Session name</span>
            <input
              type="text"
              maxLength={60}
              placeholder={day.exercises.length ? 'Push, Legs …' : 'Rest'}
              value={day.name}
              onChange={(e) => change(i, (d) => ({ ...d, name: e.target.value }))}
            />
          </label>
          {day.exercises.length > 0 && (
            <ul className="gym-day-exercises">
              {day.exercises.map((ex, k) => (
                <li key={k} className="gym-day-exercise">
                  <input
                    type="text"
                    list="gym-exercise-names"
                    maxLength={60}
                    aria-label={`${WEEKDAYS[i]}, exercise ${k + 1}`}
                    placeholder="Exercise"
                    value={ex.name}
                    onChange={(e) => changeEx(i, k, { name: e.target.value })}
                  />
                  <input
                    type="number"
                    min={1}
                    max={MAX_SETS}
                    aria-label="Sets"
                    value={ex.sets}
                    onChange={(e) => changeEx(i, k, { sets: Math.max(1, Math.min(MAX_SETS, Number(e.target.value) || 1)) })}
                  />
                  <span aria-hidden="true">×</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    aria-label="Reps"
                    value={ex.reps}
                    onChange={(e) => changeEx(i, k, { reps: Math.max(1, Math.min(100, Number(e.target.value) || 1)) })}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label="Starting weight in kilograms"
                    placeholder="kg"
                    value={ex.weight ?? ''}
                    onChange={(e) => changeEx(i, k, { weight: cleanWeight(e.target.value) })}
                  />
                  <button
                    type="button"
                    className="icon-button"
                    aria-label={`Remove ${ex.name || 'this exercise'}`}
                    onClick={() => change(i, (d) => ({ ...d, exercises: d.exercises.filter((_, j) => j !== k) }))}
                  >
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {day.exercises.length < MAX_EXERCISES && (
            <button
              type="button"
              className="ghost small"
              onClick={() =>
                change(i, (d) => ({
                  name: d.exercises.length ? d.name : d.name === 'Rest' ? '' : d.name,
                  exercises: [...d.exercises, { name: '', sets: 3, reps: 8, weight: null }],
                }))
              }
            >
              <Plus size={15} aria-hidden="true" /> Exercise
            </button>
          )}
        </fieldset>
      ))}
      <div className="gym-finish">
        <button type="button" className="primary" disabled={saving} onClick={() => void save()}>
          <Check size={16} aria-hidden="true" /> Save routine
        </button>
        <button type="button" className="ghost small" onClick={onDone}>
          Cancel
        </button>
      </div>
    </section>
  )
}
