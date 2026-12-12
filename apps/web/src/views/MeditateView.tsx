// Meditate, inside Practice: the timer, a calendar of minutes per day, the streak and
// totals, and the sessions themselves. A session is logged to the built-in Meditate habit
// (value = whole minutes, source 'meditation'); the timer logic lives in lib/meditate.ts.
import {
  dailySeries,
  dailyStreak,
  logsFor,
  monthKey,
  totalBetween,
  weekStart,
  type DateOnly,
  type HabitLogRow,
} from '@kuteos/core'
import { ChevronLeft, ChevronRight, Pause, Play, Plus, Square, Trash2, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { holdWakeLock, ringBell, unlockAudio } from '../lib/bells.ts'
import {
  activeMs,
  dueBell,
  formatClock,
  makeConfig,
  MAX_MINUTES,
  monthEnd,
  monthGrid,
  parseSession,
  pauseSession,
  PRESET_MINUTES,
  resumeSession,
  sessionMinutes,
  shade,
  shiftMonth,
  startSession,
  timerView,
  type TimerSession,
} from '../lib/meditate.ts'
import { habitToday, logHabit, unlogHabit, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { plural } from '../lib/today.ts'

const SESSION_KEY = 'kuteos.meditate.session'
const PREFS_KEY = 'kuteos.meditate.prefs'
export const MEDITATION_SOURCE = 'meditation'

interface Prefs {
  minutes: number
  warmup: number
  interval: number
  muted: boolean
}

const DEFAULT_PREFS: Prefs = { minutes: 10, warmup: 10, interval: 0, muted: false }

function loadPrefs(): Prefs {
  try {
    const v = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null
    if (!v) return DEFAULT_PREFS
    return {
      minutes: typeof v.minutes === 'number' ? v.minutes : DEFAULT_PREFS.minutes,
      warmup: typeof v.warmup === 'number' ? v.warmup : DEFAULT_PREFS.warmup,
      interval: typeof v.interval === 'number' ? v.interval : DEFAULT_PREFS.interval,
      muted: v.muted === true,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function store(key: string, value: unknown): void {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode: the timer still runs, it just won't survive a reload.
  }
}

function readSession(): TimerSession | null {
  try {
    return parseSession(localStorage.getItem(SESSION_KEY))
  } catch {
    return null
  }
}

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

const minutesText = (n: number) => plural(n, 'minute')

const monthName = (month: string) =>
  new Date(`${month}-01T12:00:00Z`).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' })

const dayName = (date: DateOnly) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  })

export function MeditateView() {
  const { habits, habitLogs, ready } = useAppState()
  const today = habitToday()
  const habit = useMemo(() => habits.find((h) => h.key === 'meditate' && !h.archived_at) ?? null, [habits])
  const logs = useMemo(() => (habit ? logsFor(habit.id, habitLogs) : []), [habit, habitLogs])

  if (!habit) {
    return ready ? <p className="empty">The Meditate habit is archived or not set up yet.</p> : null
  }

  return (
    <>
      <Timer habitId={habit.id} />
      <Summary logs={logs} today={today} />
      <Calendar logs={logs} today={today} />
      <Sessions habitId={habit.id} logs={logs} today={today} />
    </>
  )
}

// ---------------------------------------------------------------------------
// The timer
// ---------------------------------------------------------------------------

function Timer({ habitId }: { habitId: string }) {
  const [prefs, setPrefs] = useState(loadPrefs)
  const [session, setSession] = useState<TimerSession | null>(readSession)
  const [now, setNow] = useState(() => Date.now())
  const [custom, setCustom] = useState(() => !(PRESET_MINUTES as readonly number[]).includes(loadPrefs().minutes))
  // Active ms at the last tick: bells between it and now ring. null = just restored.
  const last = useRef<number | null>(null)
  const finishing = useRef(false)
  const mutedRef = useRef(prefs.muted)
  mutedRef.current = prefs.muted

  const setPref = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch }
      store(PREFS_KEY, next)
      return next
    })

  const save = (s: TimerSession | null) => {
    store(SESSION_KEY, s)
    setSession(s)
  }

  const finish = useCallback(
    async (s: TimerSession, at: number) => {
      if (finishing.current) return
      finishing.current = true
      const minutes = sessionMinutes(s, at)
      store(SESSION_KEY, null)
      setSession(null)
      last.current = null
      if (minutes >= 1) {
        const id = await logHabit(habitId, { value: minutes, source: MEDITATION_SOURCE, date: s.localDate, refId: s.id })
        if (id) showToast(`${minutesText(minutes)} of meditation logged.`)
      } else {
        showToast('Under a minute: not logged.')
      }
      finishing.current = false
    },
    [habitId],
  )

  // Tick while a session is on; also at once when the page comes back into view.
  useEffect(() => {
    if (!session) return
    const tick = () => {
      const t = Date.now()
      setNow(t)
      const active = activeMs(session, t)
      const view = timerView(session, t)
      if (last.current === null) {
        // Restored (a reload, or back after the end): ring only if it ended meanwhile.
        if (view.phase === 'done' && !mutedRef.current) ringBell('end')
      } else {
        const bell = dueBell(session.config, last.current, active)
        if (bell && !mutedRef.current) ringBell(bell)
      }
      last.current = active
      if (view.phase === 'done') void finish(session, t)
    }
    tick()
    const id = window.setInterval(tick, 250)
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [session, finish])

  // Keep the screen on while the clock runs.
  const running = !!session && session.pausedAt === null
  useEffect(() => (running ? holdWakeLock() : undefined), [running])

  const start = () => {
    unlockAudio()
    const t = Date.now()
    last.current = -1
    save(startSession(makeConfig(prefs.minutes, prefs.warmup, prefs.interval), t, habitToday(), newId()))
    setNow(t)
  }

  if (session) {
    const view = timerView(session, now)
    const label = view.phase === 'warmup' ? 'Settling in' : view.paused ? 'Paused' : 'Sitting'
    const clock = view.phase === 'warmup' ? formatClock(view.warmupLeftMs) : formatClock(view.remainingMs)
    return (
      <section className="meditate-timer" aria-labelledby="meditate-heading">
        <div className="section-head">
          <h1 id="meditate-heading" className="page-title">Meditate</h1>
          <MuteButton muted={prefs.muted} onToggle={() => setPref({ muted: !prefs.muted })} />
        </div>
        <div className="meditate-face">
          <div className={view.paused || view.phase === 'warmup' ? 'meditate-breath still' : 'meditate-breath'} aria-hidden="true" />
          <div className="meditate-clock">
            <span className="meditate-phase">{label}</span>
            <span className="meditate-time" role="timer" aria-label={`${clock} left`}>
              {clock}
            </span>
            <span className="muted small">{minutesText(session.config.durationMs / 60_000)}</span>
          </div>
        </div>
        <div className="meditate-controls">
          {view.paused ? (
            <button
              type="button"
              className="primary"
              onClick={() => {
                unlockAudio()
                const t = Date.now()
                save(resumeSession(session, t))
                setNow(t)
              }}
            >
              <Play size={16} />
              Resume
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => save(pauseSession(session, Date.now()))}>
              <Pause size={16} />
              Pause
            </button>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => {
              const t = Date.now()
              if (!mutedRef.current && sessionMinutes(session, t) >= 1) ringBell('end')
              void finish(session, t)
            }}
          >
            <Square size={14} />
            Stop
          </button>
        </div>
        <p className="muted small">Stopped after a minute or more, the time so far is logged.</p>
      </section>
    )
  }

  return (
    <section className="meditate-timer" aria-labelledby="meditate-heading">
      <div className="section-head">
        <h1 id="meditate-heading" className="page-title">Meditate</h1>
        <MuteButton muted={prefs.muted} onToggle={() => setPref({ muted: !prefs.muted })} />
      </div>
      <div className="chips meditate-presets" role="group" aria-label="Length">
        {PRESET_MINUTES.map((m) => (
          <button
            key={m}
            type="button"
            className="chip"
            aria-pressed={!custom && prefs.minutes === m}
            onClick={() => {
              setCustom(false)
              setPref({ minutes: m })
            }}
          >
            {m} min
          </button>
        ))}
        <button type="button" className="chip" aria-pressed={custom} onClick={() => setCustom(true)}>
          Custom
        </button>
      </div>
      <div className="meditate-options">
        {custom && (
          <label className="field">
            <span>Minutes</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_MINUTES}
              value={prefs.minutes}
              onChange={(e) => setPref({ minutes: Math.min(MAX_MINUTES, Math.max(1, Math.round(Number(e.target.value) || 1))) })}
            />
          </label>
        )}
        <label className="field">
          <span>Warm-up</span>
          <select value={prefs.warmup} onChange={(e) => setPref({ warmup: Number(e.target.value) })}>
            <option value={0}>None</option>
            <option value={10}>10 seconds</option>
            <option value={30}>30 seconds</option>
            <option value={60}>1 minute</option>
          </select>
        </label>
        <label className="field">
          <span>Interval bell</span>
          <select value={prefs.interval} onChange={(e) => setPref({ interval: Number(e.target.value) })}>
            <option value={0}>None</option>
            {[1, 2, 5, 10].map((m) => (
              <option key={m} value={m}>
                Every {plural(m, 'minute')}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button type="button" className="primary wide" onClick={start}>
        <Play size={16} />
        Start {prefs.minutes} min
      </button>
      <p className="muted small">
        The timer counts from the start time. If the phone locks, the time stays right but the end bell may come late.
      </p>
    </section>
  )
}

function MuteButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="ghost small" aria-pressed={muted} onClick={onToggle}>
      {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
      {muted ? 'Bells off' : 'Bells on'}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Streak and totals
// ---------------------------------------------------------------------------

function Summary({ logs, today }: { logs: HabitLogRow[]; today: DateOnly }) {
  const streak = dailyStreak(logs, today)
  const week = totalBetween(logs, weekStart(today), today)
  const month = totalBetween(logs, `${monthKey(today)}-01`, today)
  return (
    <section aria-label="Meditation streak and totals">
      <dl className="meditate-stats">
        <div>
          <dt>Streak</dt>
          <dd>{plural(streak.current, 'day')}</dd>
        </div>
        <div>
          <dt>Longest</dt>
          <dd>{plural(streak.longest, 'day')}</dd>
        </div>
        <div>
          <dt>This week</dt>
          <dd>{week.value} min</dd>
        </div>
        <div>
          <dt>This month</dt>
          <dd>{month.value} min</dd>
        </div>
      </dl>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function Calendar({ logs, today }: { logs: HabitLogRow[]; today: DateOnly }) {
  const [month, setMonth] = useState(() => monthKey(today))
  const minutes = useMemo(() => {
    const out = new Map<DateOnly, number>()
    for (const d of dailySeries(logs, `${month}-01`, monthEnd(month))) out.set(d.date, d.value)
    return out
  }, [logs, month])
  const total = [...minutes.values()].reduce((a, b) => a + b, 0)
  const isThisMonth = month >= monthKey(today)

  return (
    <section aria-labelledby="meditate-calendar-heading">
      <div className="section-head">
        <h2 id="meditate-calendar-heading">{monthName(month)}</h2>
        <div className="meditate-month-nav">
          <button type="button" className="ghost small" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="ghost small"
            aria-label="Next month"
            disabled={isThisMonth}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <table className="meditate-calendar">
        <caption className="muted small">{minutesText(total)} this month</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th key={d} scope="col">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(month).map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => {
                if (!date) return <td key={j} />
                const m = minutes.get(date) ?? 0
                const future = date > today
                return (
                  <td key={j}>
                    <span
                      className={`meditate-day shade-${shade(m)}${date === today ? ' today' : ''}${future ? ' future' : ''}`}
                      aria-label={`${dayName(date)}: ${m ? minutesText(m) : 'none'}`}
                      title={m ? minutesText(m) : undefined}
                    >
                      {Number(date.slice(8))}
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Sessions: add one by hand, delete one
// ---------------------------------------------------------------------------

const SHOWN = 10

function Sessions({ habitId, logs, today }: { habitId: string; logs: HabitLogRow[]; today: DateOnly }) {
  const [date, setDate] = useState(today)
  const [minutes, setMinutes] = useState('')
  const [all, setAll] = useState(false)
  const sessions = useMemo(
    () =>
      logs
        .filter((l) => l.source !== 'rest')
        .sort((a, b) => b.local_date.localeCompare(a.local_date) || b.created_at.localeCompare(a.created_at)),
    [logs],
  )
  const n = Math.round(Number(minutes))
  const valid = n >= 1 && n <= MAX_MINUTES && !!date && date <= today

  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    const id = await logHabit(habitId, { value: n, source: MEDITATION_SOURCE, date, note: 'Added by hand' })
    if (id) {
      setMinutes('')
      showToast(`${minutesText(n)} added.`)
    }
  }

  const shown = all ? sessions : sessions.slice(0, SHOWN)

  return (
    <section aria-labelledby="meditate-sessions-heading">
      <div className="section-head">
        <h2 id="meditate-sessions-heading">Sessions</h2>
      </div>
      <form className="settings-add meditate-add" onSubmit={(e) => void add(e)} aria-label="Add a session">
        <label className="field">
          <span>Date</span>
          <input type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="field">
          <span>Minutes</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_MINUTES}
            placeholder="15"
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={!valid}>
          <Plus size={16} />
          Add a session
        </button>
      </form>
      {shown.length > 0 ? (
        <ul className="items meditate-sessions">
          {shown.map((l) => (
            <li key={l.id} className="item">
              <div className="item-line">
                <div className="item-main">
                  <span>{minutesText(Number(l.value) || 0)}</span>
                  <span className="muted small">
                    {dayName(l.local_date)}
                    {l.source === MEDITATION_SOURCE && !l.ref_id ? ' · added by hand' : l.source === 'manual' ? ' · ticked' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="ghost small danger"
                  aria-label={`Delete the session of ${dayName(l.local_date)}, ${minutesText(Number(l.value) || 0)}`}
                  onClick={() => void unlogHabit(habitId, { logId: l.id })}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No sessions yet. Start the timer, or add one from another app.</p>
      )}
      {sessions.length > SHOWN && (
        <button type="button" className="ghost small" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${sessions.length}`}
        </button>
      )}
    </section>
  )
}
