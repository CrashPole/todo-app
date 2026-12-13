import { describe, expect, it } from 'vitest'
import {
  bests,
  cleanWeight,
  isGymHabitName,
  isRest,
  lastTime,
  nextSession,
  prefill,
  progress,
  readRoutine,
  sessionText,
  setText,
  targetText,
  TEMPLATES,
  weekdayIndex,
  type GymSet,
} from '../src/lib/gym.ts'

let n = 0
const set = (local_date: string, exercise: string, set_no: number, reps: number, weight: number | null): GymSet => ({
  id: `s${++n}`,
  local_date,
  exercise,
  set_no,
  reps,
  weight,
})

const ppl = TEMPLATES.find((t) => t.id === 'ppl')!.make()

describe('gym routine', () => {
  it('every template is seven clean days that read back the same', () => {
    for (const t of TEMPLATES) {
      const r = t.make()
      expect(r).toHaveLength(7)
      expect(readRoutine(JSON.parse(JSON.stringify(r)))).toEqual(r)
    }
  })

  it('cleans what it reads, and refuses what is not a week', () => {
    expect(readRoutine([])).toBeNull()
    expect(readRoutine({ days: 7 })).toBeNull()
    const r = readRoutine([
      { name: '  Push  day ', exercises: [{ name: ' Bench ', sets: 99, reps: 0.4, weight: '62,5' }, { name: '' }] },
      { name: '', exercises: [{ name: 'Squat', sets: 3, reps: 5, weight: -1 }] },
      null, {}, {}, {}, {},
    ])!
    expect(r[0]).toEqual({ name: 'Push day', exercises: [{ name: 'Bench', sets: 20, reps: 1, weight: 62.5 }] })
    expect(r[1].name).toBe('Workout')
    expect(r[1].exercises[0].weight).toBeNull()
    expect(r[2]).toEqual({ name: 'Rest', exercises: [] })
    expect(isRest(r[2])).toBe(true)
  })

  it('finds the weekday, Monday first, and the next session', () => {
    expect(weekdayIndex('2026-12-14')).toBe(0) // Monday
    expect(weekdayIndex('2026-12-13')).toBe(6) // Sunday
    expect(nextSession(ppl, '2026-12-14')).toMatchObject({ weekday: 2, day: { name: 'Pull' } })
    expect(nextSession(ppl, '2026-12-13')).toMatchObject({ weekday: 0, day: { name: 'Push' } })
    expect(nextSession(TEMPLATES.find((t) => t.id === 'blank')!.make(), '2026-12-14')).toBeNull()
    expect(sessionText(ppl[0])).toBe('Push · 5 exercises')
    expect(sessionText(ppl[1])).toBe('Rest day')
  })
})

describe('gym sets', () => {
  const sets = [
    set('2026-12-07', 'Bench press', 1, 8, 60),
    set('2026-12-07', 'Bench press', 2, 7, 60),
    set('2026-12-10', 'bench  press', 1, 8, 62.5),
    set('2026-12-10', 'Bench press', 2, 6, 62.5),
    set('2026-12-10', 'Pull-up', 1, 10, null),
    set('2026-12-14', 'Bench press', 1, 8, 65),
  ]

  it("finds last time's sets, whatever the case or spacing, before today", () => {
    expect(lastTime(sets, 'Bench Press', '2026-12-14').map((s) => s.weight)).toEqual([62.5, 62.5])
    expect(lastTime(sets, 'Bench press', '2026-12-07')).toEqual([])
  })

  it('fills a set in from the same set last time, then the set before, then the target', () => {
    const target = { name: 'Bench press', sets: 3, reps: 8, weight: 50 }
    const last = lastTime(sets, 'Bench press', '2026-12-14')
    expect(prefill(target, 2, [], last)).toEqual({ reps: 6, weight: 62.5 })
    expect(prefill(target, 3, [], last)).toEqual({ reps: 6, weight: 62.5 })
    expect(prefill(target, 2, [set('2026-12-14', 'Bench press', 1, 8, 65)], [])).toEqual({ reps: 8, weight: 65 })
    expect(prefill(target, 1, [], [])).toEqual({ reps: 8, weight: 50 })
  })

  it('keeps each lift best and where it started', () => {
    const b = bests(sets)
    expect(b.map((x) => x.exercise)).toEqual(['Bench press', 'Pull-up'])
    expect(b[0]).toMatchObject({ weight: 65, reps: 8, date: '2026-12-14', firstWeight: 60, firstReps: 8 })
    expect(b[0].history.map((h) => h.date)).toEqual(['2026-12-07', '2026-12-10', '2026-12-14'])
    expect(b[1]).toMatchObject({ weight: null, reps: 10 })
  })

  it("counts today's progress", () => {
    const today = [set('2026-12-14', 'Bench press', 1, 8, 65), set('2026-12-14', 'Bench press', 2, 8, 65), set('2026-12-14', 'Bench press', 3, 8, 65), set('2026-12-14', 'Lateral raise', 1, 12, 8)]
    expect(progress(ppl[0], today, '2026-12-14')).toEqual({ done: 0, total: 5, sets: 4 })
    today.push(set('2026-12-14', 'Bench press', 4, 6, 65))
    expect(progress(ppl[0], today, '2026-12-14')).toEqual({ done: 1, total: 5, sets: 5 })
  })

  it('writes sets and weights plainly', () => {
    expect(setText({ weight: 62.5, reps: 8 })).toBe('62.5 kg × 8')
    expect(setText({ weight: 60, reps: 8 })).toBe('60 kg × 8')
    expect(setText({ weight: null, reps: 10 })).toBe('10 reps')
    expect(targetText({ name: 'x', sets: 3, reps: 8, weight: 40 })).toBe('3 × 8 · 40 kg')
    expect(cleanWeight('62,5')).toBe(62.5)
    expect(cleanWeight('61.1')).toBe(61)
    expect(cleanWeight('')).toBeNull()
    expect(cleanWeight('abc')).toBeNull()
  })

  it('knows which habit a workout ticks', () => {
    expect(isGymHabitName('Gym')).toBe(true)
    expect(isGymHabitName(' workout ')).toBe(true)
    expect(isGymHabitName('Strength training')).toBe(true)
    expect(isGymHabitName('Run')).toBe(false)
    expect(isGymHabitName('Gym bag ready')).toBe(false)
  })
})
