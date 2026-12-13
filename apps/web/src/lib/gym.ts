// Gym (GY1): a weekly routine of sessions and the sets done in each workout. The routine is
// one private row per user (gym_routines.days: seven sessions, Monday first); each set done is
// a gym_sets row dated by the owner's own day. This holds the shapes, the templates and the
// sums: today's session, what to fill a set in with, last time and the best lift.

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
export const WEEKDAYS_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

export const MAX_EXERCISES = 12
export const MAX_SETS = 20
export const NAME_MAX = 60

export interface GymExercise {
  name: string
  /** Target sets and reps. */
  sets: number
  reps: number
  /** Kilograms to start from when there's no last time; null for bodyweight. */
  weight: number | null
}

export interface GymDay {
  /** "Push", "Legs"; a day with no exercises is a rest day. */
  name: string
  exercises: GymExercise[]
}

/** Seven sessions, Monday first. */
export type GymRoutine = GymDay[]

export interface GymSet {
  id: string
  local_date: string
  exercise: string
  set_no: number
  reps: number
  /** Kilograms; null for a bodyweight set. */
  weight: number | null
}

const ex = (name: string, sets: number, reps: number): GymExercise => ({ name, sets, reps, weight: null })
const rest = (): GymDay => ({ name: 'Rest', exercises: [] })

const PUSH = (): GymDay => ({
  name: 'Push',
  exercises: [ex('Bench press', 4, 8), ex('Overhead press', 3, 8), ex('Incline dumbbell press', 3, 10), ex('Lateral raise', 3, 12), ex('Triceps pushdown', 3, 12)],
})
const PULL = (): GymDay => ({
  name: 'Pull',
  exercises: [ex('Deadlift', 3, 5), ex('Pull-up', 3, 8), ex('Barbell row', 3, 8), ex('Face pull', 3, 15), ex('Biceps curl', 3, 12)],
})
const LEGS = (): GymDay => ({
  name: 'Legs',
  exercises: [ex('Squat', 4, 6), ex('Romanian deadlift', 3, 8), ex('Leg press', 3, 10), ex('Leg curl', 3, 12), ex('Calf raise', 4, 15)],
})
const UPPER = (): GymDay => ({
  name: 'Upper',
  exercises: [ex('Bench press', 4, 6), ex('Barbell row', 4, 8), ex('Overhead press', 3, 8), ex('Pull-up', 3, 8), ex('Biceps curl', 2, 12), ex('Triceps pushdown', 2, 12)],
})
const LOWER = (): GymDay => ({
  name: 'Lower',
  exercises: [ex('Squat', 4, 6), ex('Romanian deadlift', 3, 8), ex('Leg press', 3, 10), ex('Leg curl', 3, 12), ex('Calf raise', 3, 15)],
})
const FULL = (): GymDay => ({
  name: 'Full body',
  exercises: [ex('Squat', 3, 5), ex('Bench press', 3, 5), ex('Barbell row', 3, 8), ex('Overhead press', 3, 8), ex('Pull-up', 3, 8)],
})

export const TEMPLATES: readonly { id: string; name: string; hint: string; make: () => GymRoutine }[] = [
  { id: 'ppl', name: 'Push / Pull / Legs', hint: 'Mon, Wed, Fri', make: () => [PUSH(), rest(), PULL(), rest(), LEGS(), rest(), rest()] },
  { id: 'upper-lower', name: 'Upper / Lower', hint: 'Mon, Tue, Thu, Fri', make: () => [UPPER(), LOWER(), rest(), UPPER(), LOWER(), rest(), rest()] },
  { id: 'full', name: 'Full body', hint: 'Mon, Wed, Fri', make: () => [FULL(), rest(), FULL(), rest(), FULL(), rest(), rest()] },
  { id: 'blank', name: 'Start empty', hint: 'Fill in your own', make: () => Array.from({ length: 7 }, rest) },
]

export const isRest = (day: GymDay | undefined): boolean => !day || day.exercises.length === 0

const int = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : fallback

/** A weight as kept: kilograms to the nearest 0.25, 0–2000; null when not a weight. */
export function cleanWeight(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v.replace(',', '.').trim()) : v
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || (typeof v === 'string' && !v.trim())) return null
  return Math.min(2000, Math.round(n * 4) / 4)
}

export const cleanName = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '')

/** A stored routine (or anything) as seven clean days; null when it isn't one. */
export function readRoutine(raw: unknown): GymRoutine | null {
  if (!Array.isArray(raw) || raw.length !== 7) return null
  return raw.map((d) => {
    const day = (d ?? {}) as { name?: unknown; exercises?: unknown }
    const exercises = (Array.isArray(day.exercises) ? day.exercises : [])
      .map((e) => {
        const x = (e ?? {}) as Record<string, unknown>
        return { name: cleanName(x.name), sets: int(x.sets, 1, MAX_SETS, 3), reps: int(x.reps, 1, 100, 8), weight: cleanWeight(x.weight) }
      })
      .filter((e) => e.name)
      .slice(0, MAX_EXERCISES)
    return { name: cleanName(day.name) || (exercises.length ? 'Workout' : 'Rest'), exercises }
  })
}

/** Monday 0 … Sunday 6, for a YYYY-MM-DD day. */
export function weekdayIndex(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

/** The next day after `date` with a session: its weekday and session, or null if none. */
export function nextSession(routine: GymRoutine, date: string): { weekday: number; day: GymDay } | null {
  const start = weekdayIndex(date)
  for (let i = 1; i <= 7; i++) {
    const w = (start + i) % 7
    if (!isRest(routine[w])) return { weekday: w, day: routine[w] }
  }
  return null
}

/** Same exercise, whatever the case or spacing. */
export const sameExercise = (a: string, b: string): boolean => cleanName(a).toLowerCase() === cleanName(b).toLowerCase()

/** The sets of one exercise on its most recent day before `date`, in order. */
export function lastTime(sets: readonly GymSet[], exercise: string, date: string): GymSet[] {
  let day = ''
  for (const s of sets) if (s.local_date < date && s.local_date > day && sameExercise(s.exercise, exercise)) day = s.local_date
  if (!day) return []
  return sets.filter((s) => s.local_date === day && sameExercise(s.exercise, exercise)).sort((a, b) => a.set_no - b.set_no)
}

/** One exercise's sets on `date`, in order. */
export function setsOn(sets: readonly GymSet[], exercise: string, date: string): GymSet[] {
  return sets.filter((s) => s.local_date === date && sameExercise(s.exercise, exercise)).sort((a, b) => a.set_no - b.set_no)
}

/**
 * What a set is filled in with: the same set last time, else the set before it today, else
 * the routine's target.
 */
export function prefill(
  target: GymExercise,
  setNo: number,
  today: readonly GymSet[],
  last: readonly GymSet[],
): { reps: number; weight: number | null } {
  const before = last.find((s) => s.set_no === setNo) ?? last[last.length - 1]
  const earlier = [...today].filter((s) => s.set_no < setNo).sort((a, b) => b.set_no - a.set_no)[0]
  const from = before ?? earlier
  if (from) return { reps: from.reps, weight: from.weight }
  return { reps: target.reps, weight: target.weight }
}

export interface Best {
  exercise: string
  /** The heaviest set (most reps at that weight); for bodyweight work, the most reps. */
  weight: number | null
  reps: number
  date: string
  /** The first day it was done, and the best of that day, to show how far it has come. */
  firstDate: string
  firstWeight: number | null
  firstReps: number
  /** The best of each day it was done, oldest first. */
  history: { date: string; weight: number | null; reps: number }[]
}

const better = (a: { weight: number | null; reps: number }, b: { weight: number | null; reps: number }): boolean =>
  (a.weight ?? 0) > (b.weight ?? 0) || ((a.weight ?? 0) === (b.weight ?? 0) && a.reps > b.reps)

/** Each exercise's best and its history, the most recently done first. */
export function bests(sets: readonly GymSet[]): Best[] {
  const by = new Map<string, Map<string, GymSet>>()
  const names = new Map<string, string>()
  for (const s of sets) {
    if (s.reps <= 0) continue
    const key = cleanName(s.exercise).toLowerCase()
    if (!key) continue
    if (!names.has(key)) names.set(key, cleanName(s.exercise))
    const days = by.get(key) ?? new Map<string, GymSet>()
    const top = days.get(s.local_date)
    if (!top || better(s, top)) days.set(s.local_date, s)
    by.set(key, days)
  }
  const out: Best[] = []
  for (const [key, days] of by) {
    const history = [...days.values()]
      .sort((a, b) => (a.local_date < b.local_date ? -1 : 1))
      .map((s) => ({ date: s.local_date, weight: s.weight, reps: s.reps }))
    let best = history[0]
    for (const h of history) if (better(h, best)) best = h
    const first = history[0]
    out.push({
      exercise: names.get(key) ?? key,
      weight: best.weight,
      reps: best.reps,
      date: best.date,
      firstDate: first.date,
      firstWeight: first.weight,
      firstReps: first.reps,
      history,
    })
  }
  return out.sort((a, b) => (a.history[a.history.length - 1].date < b.history[b.history.length - 1].date ? 1 : -1))
}

/** How far through a session today is. */
export function progress(day: GymDay, sets: readonly GymSet[], date: string): { done: number; total: number; sets: number } {
  let done = 0
  let count = 0
  for (const e of day.exercises) {
    const n = setsOn(sets, e.name, date).length
    count += n
    if (n >= e.sets) done++
  }
  return { done, total: day.exercises.length, sets: count }
}

export function weightText(w: number | null): string {
  return w === null ? 'bodyweight' : `${String(Number(w.toFixed(2)))} kg`
}

/** "60 kg × 8", or "8 reps" for bodyweight. */
export function setText(s: { weight: number | null; reps: number }): string {
  return s.weight === null ? `${s.reps} reps` : `${weightText(s.weight)} × ${s.reps}`
}

/** "3 × 8" with the starting weight, if there is one. */
export function targetText(e: GymExercise): string {
  return `${e.sets} × ${e.reps}${e.weight !== null ? ` · ${weightText(e.weight)}` : ''}`
}

/** "Push · 5 exercises", or "Rest day". */
export function sessionText(day: GymDay | undefined): string {
  if (isRest(day)) return 'Rest day'
  const n = day!.exercises.length
  return `${day!.name} · ${n} exercise${n === 1 ? '' : 's'}`
}

/** A habit that a finished workout ticks: one named Gym, Workout, Lifting or Training. */
export function isGymHabitName(name: string): boolean {
  return /^(the\s+)?(gym|workout|work\s*out|lift|lifting|weights|training|strength(\s+training)?)$/i.test(name.trim())
}

export const REST_CHOICES = [60, 90, 120, 180] as const

/** "1:30" */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
