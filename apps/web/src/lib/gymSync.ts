// The gym routine and sets, synced to the account (gym_routines, gym_sets) and kept on the
// device so the Gym page and Today's card open at once and offline. Shared by every place
// that shows them; fetched again when the app comes back to the front.

import { useEffect, useSyncExternalStore } from 'react'
import { addDays } from '@kuteos/core'
import { readRoutine, sameExercise, type GymRoutine, type GymSet } from './gym.ts'
import { GYM_LOGGED_EVENT, habitToday, useAppState } from './store.ts'
import { supabase } from './supabase.ts'
import { showToast } from './toast.ts'

/** How far back sets are loaded: a year of "last time" and best lifts. */
export const GYM_SET_DAYS = 400

export interface GymState {
  userId: string | null
  routine: GymRoutine | null
  sets: GymSet[]
  /** 'missing': the server doesn't have the gym tables yet. */
  status: 'loading' | 'ready' | 'error' | 'missing'
  /** Today's session when it isn't the routine's one ("doing Legs today instead"): this device only. */
  pick: { date: string; weekday: number } | null
}

const EMPTY: GymState = { userId: null, routine: null, sets: [], status: 'loading', pick: null }
let state: GymState = EMPTY
const listeners = new Set<() => void>()
let lastFetch = 0
let fetching: Promise<void> | null = null

function set(next: Partial<GymState>) {
  state = { ...state, ...next }
  for (const l of listeners) l()
}

const keyFor = (userId: string) => `kuteos.gym.v1:${userId}`

function readSet(raw: unknown): GymSet | null {
  const r = (raw ?? {}) as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.local_date !== 'string' || typeof r.exercise !== 'string') return null
  const setNo = Number(r.set_no)
  const reps = Number(r.reps)
  const weight = r.weight === null || r.weight === undefined ? null : Number(r.weight)
  if (!Number.isFinite(setNo) || !Number.isFinite(reps) || (weight !== null && !Number.isFinite(weight))) return null
  return { id: r.id, local_date: r.local_date.slice(0, 10), exercise: r.exercise, set_no: setNo, reps, weight }
}

function load(userId: string): GymState {
  try {
    const s = JSON.parse(localStorage.getItem(keyFor(userId)) ?? 'null') as { routine?: unknown; sets?: unknown; pick?: unknown } | null
    if (s) {
      const pick = s.pick as GymState['pick']
      return {
        userId,
        routine: readRoutine(s.routine),
        sets: (Array.isArray(s.sets) ? s.sets : []).map(readSet).filter((x): x is GymSet => x !== null),
        status: 'ready',
        pick: pick && typeof pick.date === 'string' && typeof pick.weekday === 'number' ? pick : null,
      }
    }
  } catch {
    // start fresh
  }
  return { ...EMPTY, userId }
}

function keep() {
  if (!state.userId) return
  try {
    localStorage.setItem(keyFor(state.userId), JSON.stringify({ routine: state.routine, sets: state.sets, pick: state.pick }))
  } catch {
    // fine: the account has them
  }
}

const isMissingTable = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code
  return code === 'PGRST205' || code === '42P01'
}

async function fetchSets(): Promise<GymSet[]> {
  const since = addDays(habitToday(), -GYM_SET_DAYS)
  const page = 1000
  const all: GymSet[] = []
  for (let from = 0; ; from += page) {
    const { data, error } = await supabase
      .from('gym_sets')
      .select('id, local_date, exercise, set_no, reps, weight')
      .gte('local_date', since)
      .order('local_date', { ascending: false })
      .order('id')
      .range(from, from + page - 1)
    if (error) throw error
    all.push(...(data ?? []).map(readSet).filter((x): x is GymSet => x !== null))
    if ((data ?? []).length < page) return all
  }
}

/** Fetches the routine and sets; changes waiting to be saved are kept on top. */
export function refreshGym(): Promise<void> {
  if (fetching) return fetching
  const userId = state.userId
  if (!userId) return Promise.resolve()
  lastFetch = Date.now()
  fetching = (async () => {
    try {
      const [routine, sets] = await Promise.all([
        supabase.from('gym_routines').select('days').maybeSingle(),
        fetchSets(),
      ])
      if (routine.error) throw routine.error
      if (state.userId !== userId) return
      set({ routine: readRoutine(routine.data?.days), sets, status: 'ready' })
      keep()
    } catch (e) {
      if (state.userId !== userId) return
      if (isMissingTable(e)) set({ status: 'missing' })
      else {
        console.warn('Kuteos: gym refresh failed', e)
        set({ status: state.status === 'ready' ? 'ready' : 'error' })
      }
    } finally {
      fetching = null
    }
  })()
  return fetching
}

// A dump that logged sets: fetch them now, or on the next look if nothing is showing gym data.
if (typeof window !== 'undefined') {
  window.addEventListener(GYM_LOGGED_EVENT, () => {
    lastFetch = 0
    void refreshGym()
  })
}

function useUser(userId: string | null) {
  if (state.userId !== userId) {
    state = userId ? load(userId) : EMPTY
    lastFetch = 0
  }
}

/** The gym data for the signed-in user, fetched on first use and when the app comes back. */
export function useGym(): GymState {
  const { userId } = useAppState()
  useUser(userId)
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
  useEffect(() => {
    if (!userId) return
    if (Date.now() - lastFetch > 15_000) void refreshGym()
    const onShow = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetch > 15_000) void refreshGym()
    }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [userId])
  return snap
}

/** Saves the whole routine (shows at once). */
export async function saveRoutine(routine: GymRoutine): Promise<boolean> {
  const userId = state.userId
  if (!userId) return false
  const before = state.routine
  set({ routine })
  keep()
  const { error } = await supabase.from('gym_routines').upsert({ user_id: userId, days: routine }, { onConflict: 'user_id' })
  if (error) {
    console.warn('Kuteos: saving the routine failed', error)
    if (state.userId === userId) {
      set({ routine: before })
      keep()
    }
    showToast("The routine couldn't be saved. Try again.")
    return false
  }
  return true
}

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const sameSlot = (s: GymSet, date: string, exercise: string, setNo: number) =>
  s.local_date === date && s.set_no === setNo && sameExercise(s.exercise, exercise)

/** Saves one set, or changes it if it was saved before (shows at once). */
export async function saveSet(input: { date: string; exercise: string; setNo: number; reps: number; weight: number | null }): Promise<boolean> {
  const userId = state.userId
  if (!userId) return false
  const old = state.sets.find((s) => sameSlot(s, input.date, input.exercise, input.setNo))
  const row: GymSet = {
    id: old?.id ?? uuid(),
    local_date: input.date,
    exercise: old?.exercise ?? input.exercise,
    set_no: input.setNo,
    reps: input.reps,
    weight: input.weight,
  }
  set({ sets: [row, ...state.sets.filter((s) => s !== old)] })
  keep()
  const { data, error } = await supabase
    .from('gym_sets')
    .upsert(
      { id: row.id, local_date: row.local_date, exercise: row.exercise, set_no: row.set_no, reps: row.reps, weight: row.weight },
      { onConflict: 'user_id,local_date,exercise,set_no' },
    )
    .select('id, local_date, exercise, set_no, reps, weight')
    .single()
  if (state.userId !== userId) return false
  if (error || !data) {
    console.warn('Kuteos: saving a set failed', error)
    set({ sets: [...(old ? [old] : []), ...state.sets.filter((s) => s.id !== row.id)] })
    keep()
    showToast("That set couldn't be saved. Try again.")
    return false
  }
  const saved = readSet(data)
  if (saved) {
    set({ sets: [saved, ...state.sets.filter((s) => s.id !== row.id && !sameSlot(s, saved.local_date, saved.exercise, saved.set_no))] })
    keep()
  }
  return true
}

/** Takes a set back (shows at once). */
export async function removeSet(target: GymSet): Promise<void> {
  const userId = state.userId
  if (!userId) return
  set({ sets: state.sets.filter((s) => s.id !== target.id) })
  keep()
  const { error } = await supabase.from('gym_sets').delete().eq('id', target.id)
  if (error && state.userId === userId) {
    console.warn('Kuteos: removing a set failed', error)
    set({ sets: [target, ...state.sets] })
    keep()
    showToast("That set couldn't be removed. Try again.")
  }
}

/** Does another day's session today, on this device; null goes back to the routine's. */
export function pickSession(date: string, weekday: number | null) {
  set({ pick: weekday === null ? null : { date, weekday } })
  keep()
}

/** Today's weekday in the routine: the one picked for today, else today's own. */
export function sessionWeekday(s: Pick<GymState, 'pick'>, date: string, own: number): number {
  return s.pick && s.pick.date === date ? s.pick.weekday : own
}
