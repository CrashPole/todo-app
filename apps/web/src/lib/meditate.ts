// The meditation timer as plain data: a session is a start time plus paused time, so the
// elapsed time is always worked out from the clock (a locked phone loses nothing), and the
// bells are a schedule checked against it. No DOM, no audio: those live in MeditateView & bells.ts.
// The calendar helpers (month grid, shading) are here too.

import { addDays, dayNumber, fromDayNumber, isoWeekday, type DateOnly } from '@kuteos/core'

export const MINUTE_MS = 60_000
export const PRESET_MINUTES = [5, 10, 15, 20, 30] as const
export const MAX_MINUTES = 240
export const MAX_WARMUP_S = 120

export type IntervalMode = 'none' | 'every' | 'halfway' | 'random'

export interface TimerConfig {
  /** Length of the sit itself, warm-up not included. */
  durationMs: number
  /** Quiet lead-in before the start bell; 0 for none. */
  warmupMs: number
  /** A bell every this often during the sit; 0 for none. */
  intervalMs: number
  /** Optional explicit interval bell offsets (ms inside the sit), used for halfway or random intervals. */
  intervalTimes?: number[]
}

export interface TimerSession {
  /** Also the habit log's ref_id, so a session is logged once however often it's sent. */
  id: string
  config: TimerConfig
  /** Wall-clock ms when Start was pressed (the warm-up begins then). */
  startedAt: number
  /** Paused time already over. */
  pausedMs: number
  /** When the current pause began; null while running. */
  pausedAt: number | null
  /** The owner's date when the session started: the day it's logged on. */
  localDate: DateOnly
}

export type Phase = 'warmup' | 'sitting' | 'done'

export interface TimerView {
  phase: Phase
  paused: boolean
  /** Warm-up still to go (0 once sitting). */
  warmupLeftMs: number
  /** Time sat so far, at most the duration. */
  elapsedMs: number
  /** Time left to sit. */
  remainingMs: number
}

/** A config with every value in range; minutes and seconds as the owner types them. */
export function makeConfig(
  minutes: number,
  warmupSeconds = 0,
  intervalMinutes = 0,
  intervalTimes?: number[],
): TimerConfig {
  const m = clampInt(minutes, 1, MAX_MINUTES)
  const w = clampInt(warmupSeconds, 0, MAX_WARMUP_S)
  const i = clampInt(intervalMinutes, 0, MAX_MINUTES)
  const durationMs = m * MINUTE_MS
  const cleanedTimes = intervalTimes
    ? [...new Set(intervalTimes.map((t) => Math.round(t)).filter((t) => Number.isFinite(t) && t > 0 && t < durationMs))].sort(
        (a, b) => a - b,
      )
    : undefined
  const base: TimerConfig = {
    durationMs,
    warmupMs: w * 1000,
    intervalMs: !cleanedTimes && i > 0 && i < m ? i * MINUTE_MS : 0,
  }
  if (cleanedTimes && cleanedTimes.length > 0) base.intervalTimes = cleanedTimes
  return base
}

/**
 * Generates well-spaced interval offsets (ms from sit start) for 'halfway' or 'random'
 * Insight Timer-style intervals. Returns undefined for 'none' or 'every'.
 */
export function buildIntervalTimes(
  durationMs: number,
  mode: IntervalMode,
  random: () => number = Math.random,
): number[] | undefined {
  if (mode === 'halfway') {
    return durationMs >= 2 * MINUTE_MS ? [Math.round(durationMs / 2)] : []
  }
  if (mode === 'random') {
    // At least 1 random mindfulness bell for 3+ min sits, up to 3 for longer sits,
    // never within 60s of the start or end, and evenly partitioned so bells never clump.
    if (durationMs < 3 * MINUTE_MS) return []
    const count = durationMs >= 20 * MINUTE_MS ? 3 : durationMs >= 10 * MINUTE_MS ? 2 : 1
    const margin = MINUTE_MS
    const usable = durationMs - margin * 2
    if (usable <= 0) return []
    const slot = usable / count
    const out: number[] = []
    for (let k = 0; k < count; k++) {
      const start = margin + k * slot + slot * 0.15
      const span = slot * 0.7
      out.push(Math.round(start + random() * span))
    }
    return out
  }
  return undefined
}

function clampInt(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo
  return Math.min(hi, Math.max(lo, Math.round(n)))
}

export function startSession(config: TimerConfig, now: number, localDate: DateOnly, id: string): TimerSession {
  return { id, config, startedAt: now, pausedMs: 0, pausedAt: null, localDate }
}

export function pauseSession(s: TimerSession, now: number): TimerSession {
  if (s.pausedAt !== null || timerView(s, now).phase === 'done') return s
  return { ...s, pausedAt: now }
}

export function resumeSession(s: TimerSession, now: number): TimerSession {
  if (s.pausedAt === null) return s
  return { ...s, pausedMs: s.pausedMs + Math.max(0, now - s.pausedAt), pausedAt: null }
}

/** Time the clock has run (warm-up included), pauses left out. */
export function activeMs(s: TimerSession, now: number): number {
  const until = s.pausedAt ?? now
  return Math.max(0, until - s.startedAt - s.pausedMs)
}

export function timerView(s: TimerSession, now: number): TimerView {
  const active = activeMs(s, now)
  const { warmupMs, durationMs } = s.config
  const sat = Math.min(durationMs, Math.max(0, active - warmupMs))
  const phase: Phase = active < warmupMs ? 'warmup' : sat >= durationMs ? 'done' : 'sitting'
  return {
    phase,
    paused: s.pausedAt !== null && phase !== 'done',
    warmupLeftMs: Math.max(0, warmupMs - active),
    elapsedMs: sat,
    remainingMs: durationMs - sat,
  }
}

/** Whole minutes sat, for the log. */
export function sessionMinutes(s: TimerSession, now: number): number {
  return Math.floor(timerView(s, now).elapsedMs / MINUTE_MS)
}

/** A stopped session is logged once it reaches a minute; a finished one always is. */
export function shouldLog(s: TimerSession, now: number): boolean {
  return sessionMinutes(s, now) >= 1
}

// ---------------------------------------------------------------------------
// Bells
// ---------------------------------------------------------------------------

export type BellKind = 'start' | 'interval' | 'end'

export interface Bell {
  kind: BellKind
  /** When it rings, in active ms from Start (warm-up included). */
  at: number
}

/** Every bell of a session, in order: start, the interval bells, end. */
export function bellSchedule(config: TimerConfig): Bell[] {
  const { warmupMs, durationMs, intervalMs, intervalTimes } = config
  const out: Bell[] = [{ kind: 'start', at: warmupMs }]
  if (intervalTimes && intervalTimes.length > 0) {
    for (const t of intervalTimes) {
      if (t > 0 && t < durationMs) out.push({ kind: 'interval', at: warmupMs + t })
    }
  } else if (intervalMs > 0) {
    for (let t = intervalMs; t < durationMs; t += intervalMs) out.push({ kind: 'interval', at: warmupMs + t })
  }
  out.push({ kind: 'end', at: warmupMs + durationMs })
  return out
}

/**
 * The bell to ring when the clock moves from `fromMs` to `toMs` (active ms), or null.
 * Rings once however far it jumped (a phone back from a locked screen): the end bell if
 * the end was passed, else the latest bell passed. Pass -1 as `fromMs` for a fresh start,
 * so a start bell with no warm-up (at 0) rings.
 */
export function dueBell(config: TimerConfig, fromMs: number, toMs: number): BellKind | null {
  if (toMs <= fromMs) return null
  const passed = bellSchedule(config).filter((b) => b.at > fromMs && b.at <= toMs)
  if (!passed.length) return null
  return passed.some((b) => b.kind === 'end') ? 'end' : passed[passed.length - 1]!.kind
}

/** The next upcoming bell from `activeNowMs`, or null if none left. */
export function nextBell(config: TimerConfig, activeNowMs: number): { kind: BellKind; inMs: number } | null {
  const upcoming = bellSchedule(config).find((b) => b.at > activeNowMs)
  return upcoming ? { kind: upcoming.kind, inMs: upcoming.at - activeNowMs } : null
}

// ---------------------------------------------------------------------------
// Saving a running session (so a reload keeps it)
// ---------------------------------------------------------------------------

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A stored session read back, or null if it's missing or not one. */
export function parseSession(raw: string | null): TimerSession | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<TimerSession> | null
    const c = v?.config as Partial<TimerConfig> | undefined
    if (!v || typeof v.id !== 'string' || !v.id || typeof v.localDate !== 'string') return null
    if (!c || !num(c.durationMs) || c.durationMs <= 0 || !num(c.warmupMs) || !num(c.intervalMs)) return null
    if (!num(v.startedAt) || !num(v.pausedMs) || !(v.pausedAt === null || num(v.pausedAt))) return null
    dayNumber(v.localDate)
    const config: TimerConfig = {
      durationMs: c.durationMs,
      warmupMs: Math.max(0, c.warmupMs),
      intervalMs: Math.max(0, c.intervalMs),
    }
    if (Array.isArray(c.intervalTimes) && c.intervalTimes.every(num) && c.intervalTimes.length > 0) {
      config.intervalTimes = c.intervalTimes
    }
    return {
      id: v.id,
      config,
      startedAt: v.startedAt,
      pausedMs: Math.max(0, v.pausedMs),
      pausedAt: v.pausedAt,
      localDate: v.localDate,
    }
  } catch {
    return null
  }
}

/** "4:05", "12:00", "1:02:03". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/** "2026-12" moved by `by` months. */
export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number)
  const i = y! * 12 + (m! - 1) + by
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
}

/** The month's days in Monday-first weeks; null pads the first and last week. */
export function monthGrid(month: string): (DateOnly | null)[][] {
  const first = `${month}-01`
  const next = `${shiftMonth(month, 1)}-01`
  const days = dayNumber(next) - dayNumber(first)
  const cells: (DateOnly | null)[] = Array.from({ length: isoWeekday(first) - 1 }, () => null)
  for (let n = 0; n < days; n++) cells.push(addDays(first, n))
  while (cells.length % 7) cells.push(null)
  const weeks: (DateOnly | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** The last day of a month. */
export function monthEnd(month: string): DateOnly {
  return fromDayNumber(dayNumber(`${shiftMonth(month, 1)}-01`) - 1)
}

/** Shade 0 (none) to 4 for a day's minutes: 1-9, 10-19, 20-39, 40 and more. */
export function shade(minutes: number): 0 | 1 | 2 | 3 | 4 {
  if (!(minutes > 0)) return 0
  if (minutes < 10) return 1
  if (minutes < 20) return 2
  if (minutes < 40) return 3
  return 4
}
