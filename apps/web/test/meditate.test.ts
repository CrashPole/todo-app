import { describe, expect, it } from 'vitest'
import {
  activeMs,
  bellSchedule,
  buildIntervalTimes,
  dueBell,
  formatClock,
  makeConfig,
  monthEnd,
  monthGrid,
  nextBell,
  parseSession,
  pauseSession,
  resumeSession,
  sessionMinutes,
  shade,
  shiftMonth,
  shouldLog,
  startSession,
  timerView,
} from '../src/lib/meditate.ts'

const M = 60_000
const T0 = 1_800_000_000_000

describe('makeConfig', () => {
  it('turns minutes and seconds into ms, in range', () => {
    expect(makeConfig(10, 10, 2)).toEqual({ durationMs: 10 * M, warmupMs: 10_000, intervalMs: 2 * M })
    expect(makeConfig(0, -5, 0)).toEqual({ durationMs: M, warmupMs: 0, intervalMs: 0 })
    expect(makeConfig(Number.NaN).durationMs).toBe(M)
    expect(makeConfig(9999).durationMs).toBe(240 * M)
  })

  it('drops an interval as long as the sit', () => {
    expect(makeConfig(5, 0, 5).intervalMs).toBe(0)
  })
})

describe('the timer', () => {
  const config = makeConfig(10, 10, 0)
  const s = startSession(config, T0, '2026-12-12', 'id-1')

  it('warms up, then sits, then is done', () => {
    expect(timerView(s, T0 + 4_000)).toMatchObject({ phase: 'warmup', warmupLeftMs: 6_000, elapsedMs: 0 })
    expect(timerView(s, T0 + 10_000 + 3 * M)).toMatchObject({ phase: 'sitting', elapsedMs: 3 * M, remainingMs: 7 * M })
    expect(timerView(s, T0 + 10_000 + 10 * M)).toMatchObject({ phase: 'done', elapsedMs: 10 * M, remainingMs: 0 })
  })

  it('counts from the start time, so a long gap (a locked phone) loses nothing', () => {
    expect(timerView(s, T0 + 10_000 + 60 * M)).toMatchObject({ phase: 'done', elapsedMs: 10 * M })
  })

  it('leaves pauses out', () => {
    let p = pauseSession(s, T0 + 10_000 + 2 * M)
    expect(timerView(p, T0 + 10_000 + 50 * M)).toMatchObject({ paused: true, elapsedMs: 2 * M })
    expect(pauseSession(p, T0 + 99 * M)).toBe(p)
    p = resumeSession(p, T0 + 10_000 + 7 * M)
    expect(p.pausedMs).toBe(5 * M)
    expect(timerView(p, T0 + 10_000 + 8 * M)).toMatchObject({ paused: false, elapsedMs: 3 * M })
    expect(resumeSession(p, T0)).toBe(p)
    expect(activeMs(p, T0 + 10_000 + 8 * M)).toBe(10_000 + 3 * M)
  })

  it("can't be paused once done", () => {
    const done = T0 + 11 * M
    expect(pauseSession(s, done)).toBe(s)
  })

  it('logs whole minutes, and only from one minute', () => {
    expect(sessionMinutes(s, T0 + 10_000 + 59_000)).toBe(0)
    expect(shouldLog(s, T0 + 10_000 + 59_000)).toBe(false)
    expect(sessionMinutes(s, T0 + 10_000 + 3 * M + 59_000)).toBe(3)
    expect(shouldLog(s, T0 + 10_000 + M)).toBe(true)
    expect(sessionMinutes(s, T0 + 99 * M)).toBe(10)
  })
})

describe('bells', () => {
  it('rings start after the warm-up, every interval, and at the end', () => {
    expect(bellSchedule(makeConfig(10, 10, 3))).toEqual([
      { kind: 'start', at: 10_000 },
      { kind: 'interval', at: 10_000 + 3 * M },
      { kind: 'interval', at: 10_000 + 6 * M },
      { kind: 'interval', at: 10_000 + 9 * M },
      { kind: 'end', at: 10_000 + 10 * M },
    ])
    expect(bellSchedule(makeConfig(10, 0, 5)).map((b) => b.kind)).toEqual(['start', 'interval', 'end'])
  })

  it('finds the bell passed between two ticks', () => {
    const c = makeConfig(10, 0, 3)
    expect(dueBell(c, -1, 0)).toBe('start')
    expect(dueBell(c, 0, 250)).toBeNull()
    expect(dueBell(c, 3 * M - 100, 3 * M + 150)).toBe('interval')
    expect(dueBell(c, 3 * M + 150, 3 * M + 400)).toBeNull()
    expect(dueBell(c, 10 * M, 10 * M)).toBeNull()
  })

  it('rings once after a jump, the end bell if the end was passed', () => {
    const c = makeConfig(10, 10, 1)
    expect(dueBell(c, 0, 10_000 + 5.5 * M)).toBe('interval')
    expect(dueBell(c, 0, 60 * M)).toBe('end')
  })

  it('supports halfway and random mindfulness intervals and reports nextBell', () => {
    const half = buildIntervalTimes(10 * M, 'halfway')
    expect(half).toEqual([5 * M])
    const halfCfg = makeConfig(10, 10, 0, half)
    expect(bellSchedule(halfCfg)).toEqual([
      { kind: 'start', at: 10_000 },
      { kind: 'interval', at: 10_000 + 5 * M },
      { kind: 'end', at: 10_000 + 10 * M },
    ])
    expect(nextBell(halfCfg, 10_000 + 2 * M)).toEqual({ kind: 'interval', inMs: 3 * M })

    const rand = buildIntervalTimes(20 * M, 'random', () => 0.5)
    expect(rand).toHaveLength(3)
    expect(rand!.every((t) => t >= M && t <= 19 * M)).toBe(true)
    expect(rand![0]! < rand![1]! && rand![1]! < rand![2]!).toBe(true)
  })
})

describe('parseSession', () => {
  const s = pauseSession(startSession(makeConfig(5, 0, 0), T0, '2026-12-12', 'abc'), T0 + M)

  it('reads back what was saved', () => {
    expect(parseSession(JSON.stringify(s))).toEqual(s)
  })

  it('ignores anything else', () => {
    expect(parseSession(null)).toBeNull()
    expect(parseSession('not json')).toBeNull()
    expect(parseSession('null')).toBeNull()
    expect(parseSession(JSON.stringify({ ...s, id: '' }))).toBeNull()
    expect(parseSession(JSON.stringify({ ...s, localDate: '2026-02-30' }))).toBeNull()
    expect(parseSession(JSON.stringify({ ...s, config: { durationMs: 0, warmupMs: 0, intervalMs: 0 } }))).toBeNull()
    expect(parseSession(JSON.stringify({ ...s, startedAt: 'soon' }))).toBeNull()
  })
})

describe('formatClock', () => {
  it('shows minutes and seconds, rounding up', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(4_001)).toBe('0:05')
    expect(formatClock(12 * M)).toBe('12:00')
    expect(formatClock(62 * M + 3_000)).toBe('1:02:03')
  })
})

describe('calendar', () => {
  it('moves between months across years', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-06', -18)).toBe('2024-12')
  })

  it('lays a month out in Monday-first weeks', () => {
    // December 2026 starts on a Tuesday and has 31 days.
    const grid = monthGrid('2026-12')
    expect(grid[0]).toEqual([null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(grid.flat().filter(Boolean)).toHaveLength(31)
    expect(grid.every((w) => w.length === 7)).toBe(true)
    expect(monthGrid('2027-02').flat().filter(Boolean)).toHaveLength(28)
    expect(monthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29)
    expect(monthEnd('2028-02')).toBe('2028-02-29')
  })

  it('shades by minutes', () => {
    expect([0, 1, 9, 10, 19, 20, 39, 40, 120].map(shade)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4])
  })
})
