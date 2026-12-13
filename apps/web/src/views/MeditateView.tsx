// Meditate, inside Practice: a calm timer. Pick a length on the dial and begin; bells, warm-up
// and background sound fold away under "Bells and sounds". While sitting, soft breathing rings
// and a thin progress ring; then streak and totals, the month's calendar and past sessions.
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
import { Bell, Check, ChevronDown, ChevronLeft, ChevronRight, Pause, Play, Plus, Square, Trash2, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  AMBIENT_SOUNDS,
  BELL_SOUNDS,
  holdWakeLock,
  playBell,
  previewAmbient,
  previewBell,
  startAmbient,
  stopAmbient,
  stopBells,
  unlockAudio,
  type AmbientSound,
  type BellSound,
} from '../lib/bells.ts'
import {
  activeMs,
  buildIntervalTimes,
  dueBell,
  formatClock,
  makeConfig,
  MAX_MINUTES,
  monthEnd,
  monthGrid,
  nextBell,
  parseSession,
  pauseSession,
  PRESET_MINUTES,
  resumeSession,
  sessionMinutes,
  shade,
  shiftMonth,
  startSession,
  timerView,
  type IntervalMode,
  type TimerSession,
} from '../lib/meditate.ts'
import { habitToday, logHabit, unlogHabit, useAppState } from '../lib/store.ts'
import { showToast } from '../lib/toast.ts'
import { plural } from '../lib/today.ts'

const SESSION_KEY = 'kuteos.meditate.session'
const PREFS_KEY = 'kuteos.meditate.prefs.v2'
export const MEDITATION_SOURCE = 'meditation'

interface Prefs {
  minutes: number
  warmup: number
  intervalMode: IntervalMode
  intervalEvery: number
  startBell: BellSound
  intervalBell: BellSound
  endBell: BellSound
  endStrikes: 1 | 2 | 3
  ambient: AmbientSound
  muted: boolean
}

const DEFAULT_PREFS: Prefs = {
  minutes: 10,
  warmup: 10,
  intervalMode: 'none',
  intervalEvery: 5,
  startBell: 'basuu',
  intervalBell: 'woodblock',
  endBell: 'basuu',
  endStrikes: 3,
  ambient: 'none',
  muted: false,
}

const BELL_IDS = new Set<string>(BELL_SOUNDS.map((b) => b.id))
const AMBIENT_IDS = new Set<string>(AMBIENT_SOUNDS.map((a) => a.id))
const INTERVAL_MODES = new Set<string>(['none', 'every', 'halfway', 'random'])

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY) ?? localStorage.getItem('kuteos.meditate.prefs')
    const v = JSON.parse(raw ?? 'null') as (Partial<Prefs> & { interval?: number }) | null
    if (!v) return DEFAULT_PREFS
    const legacyInterval = typeof v.interval === 'number' && v.interval > 0 ? v.interval : 0
    return {
      minutes: typeof v.minutes === 'number' && v.minutes >= 1 ? Math.min(MAX_MINUTES, v.minutes) : DEFAULT_PREFS.minutes,
      warmup: typeof v.warmup === 'number' && v.warmup >= 0 ? v.warmup : DEFAULT_PREFS.warmup,
      intervalMode:
        typeof v.intervalMode === 'string' && INTERVAL_MODES.has(v.intervalMode)
          ? (v.intervalMode as IntervalMode)
          : legacyInterval > 0
            ? 'every'
            : DEFAULT_PREFS.intervalMode,
      intervalEvery:
        typeof v.intervalEvery === 'number' && v.intervalEvery >= 1
          ? v.intervalEvery
          : legacyInterval || DEFAULT_PREFS.intervalEvery,
      startBell: typeof v.startBell === 'string' && BELL_IDS.has(v.startBell) ? (v.startBell as BellSound) : DEFAULT_PREFS.startBell,
      intervalBell:
        typeof v.intervalBell === 'string' && BELL_IDS.has(v.intervalBell) ? (v.intervalBell as BellSound) : DEFAULT_PREFS.intervalBell,
      endBell: typeof v.endBell === 'string' && BELL_IDS.has(v.endBell) ? (v.endBell as BellSound) : DEFAULT_PREFS.endBell,
      endStrikes: v.endStrikes === 1 || v.endStrikes === 2 || v.endStrikes === 3 ? v.endStrikes : DEFAULT_PREFS.endStrikes,
      ambient: typeof v.ambient === 'string' && AMBIENT_IDS.has(v.ambient) ? (v.ambient as AmbientSound) : DEFAULT_PREFS.ambient,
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
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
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

  return (
    <>
      <Timer habitId={habit?.id ?? null} />
      {habit ? (
        <>
          <Summary logs={logs} today={today} />
          <Calendar logs={logs} today={today} />
          <Sessions habitId={habit.id} logs={logs} today={today} />
        </>
      ) : (
        ready && <p className="empty">The Meditate habit is archived or not set up yet.</p>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// The timer
// ---------------------------------------------------------------------------

interface CompletedSit {
  minutes: number
  logged: boolean
}

function Timer({ habitId }: { habitId: string | null }) {
  const [prefs, setPrefs] = useState(loadPrefs)
  const [session, setSession] = useState<TimerSession | null>(readSession)
  const [completed, setCompleted] = useState<CompletedSit | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [custom, setCustom] = useState(() => !(PRESET_MINUTES as readonly number[]).includes(loadPrefs().minutes))
  const [customDraft, setCustomDraft] = useState(() => String(loadPrefs().minutes))

  // Active ms at the last tick: bells between it and now ring. null = restored from reload.
  const last = useRef<number | null>(null)
  const finishing = useRef(false)
  const prefsRef = useRef(prefs)
  prefsRef.current = prefs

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

  const ring = useCallback((kind: 'start' | 'interval' | 'end') => {
    const p = prefsRef.current
    if (p.muted) return
    if (kind === 'start') playBell(p.startBell, 1)
    else if (kind === 'interval') playBell(p.intervalBell, 1, 0.72)
    else playBell(p.endBell, p.endStrikes)
  }, [])

  const finish = useCallback(
    async (s: TimerSession, at: number, { showDone = true, discard = false }: { showDone?: boolean; discard?: boolean } = {}) => {
      if (finishing.current) return
      finishing.current = true
      stopAmbient(discard ? 200 : 1200)
      if (discard) stopBells()
      const minutes = discard ? 0 : sessionMinutes(s, at)
      store(SESSION_KEY, null)
      setSession(null)
      last.current = null
      let logged = false
      if (!discard && minutes >= 1) {
        const id = habitId
          ? await logHabit(habitId, { value: minutes, source: MEDITATION_SOURCE, date: s.localDate, refId: s.id })
          : null
        logged = Boolean(id)
        if (logged) showToast(`${minutesText(minutes)} of meditation logged.`)
      } else if (!discard) {
        showToast('Under a minute: not logged.')
      }
      if (showDone && !discard && minutes >= 1) {
        setCompleted({ minutes, logged })
      }
      finishing.current = false
    },
    [habitId],
  )

  // Clean up audio if the user navigates away while nothing is running.
  useEffect(() => {
    return () => {
      stopAmbient(200)
      stopBells()
    }
  }, [])

  // Tick while a session is active; also immediately when the page comes back into view.
  useEffect(() => {
    if (!session) return
    const tick = () => {
      const t = Date.now()
      setNow(t)
      const active = activeMs(session, t)
      const view = timerView(session, t)
      if (last.current === null) {
        // Restored from a reload: only ring if the sit ended while away.
        if (view.phase === 'done') ring('end')
      } else {
        const bell = dueBell(session.config, last.current, active)
        if (bell) ring(bell)
      }
      last.current = active
      if (view.phase === 'done') void finish(session, t, { showDone: true })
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
  }, [session, finish, ring])

  // Keep the screen on while the clock runs.
  const running = !!session && session.pausedAt === null
  useEffect(() => (running ? holdWakeLock() : undefined), [running])

  // Keep ambient in sync if muted/unmuted mid-session.
  useEffect(() => {
    if (!running) return
    startAmbient(prefs.ambient, prefs.muted, 500)
  }, [running, prefs.ambient, prefs.muted])

  const start = () => {
    stopBells()
    unlockAudio()
    setCompleted(null)
    const durationMs = prefs.minutes * 60_000
    const intervalTimes = buildIntervalTimes(durationMs, prefs.intervalMode)
    const every = prefs.intervalMode === 'every' ? prefs.intervalEvery : 0
    const config = makeConfig(prefs.minutes, prefs.warmup, every, intervalTimes)
    const t = Date.now()
    // Start ambient (or silent keep-alive) synchronously inside the tap gesture so iOS unlocks audio!
    startAmbient(prefs.ambient, prefs.muted, 1400)
    // If there is no warm-up, fire the start bell right inside the user tap so it's instant and guaranteed.
    if (config.warmupMs === 0) {
      ring('start')
      last.current = 0
    } else {
      last.current = -1
    }
    save(startSession(config, t, habitToday(), newId()))
    setNow(t)
  }

  const toggleMute = () => {
    const nextMuted = !prefs.muted
    setPref({ muted: nextMuted })
    if (nextMuted) stopBells()
  }

  const bellName = (id: BellSound) => BELL_SOUNDS.find((b) => b.id === id)?.name ?? id
  const ambientName = AMBIENT_SOUNDS.find((a) => a.id === prefs.ambient)?.name ?? 'Silence'

  if (completed) {
    return (
      <section className="meditate-timer meditate-complete" aria-labelledby="meditate-heading">
        <h1 id="meditate-heading" className="sr-only">
          Meditate
        </h1>
        <div className="meditate-complete-body">
          <span className="meditate-complete-badge" aria-hidden="true">
            <Check size={26} strokeWidth={2.2} />
          </span>
          <h2>Session complete</h2>
          <p className="muted">
            {minutesText(completed.minutes)} {completed.logged ? 'logged to your practice.' : 'completed.'}
          </p>
        </div>
        <button
          type="button"
          className="primary meditate-begin"
          onClick={() => {
            stopBells()
            setCompleted(null)
          }}
        >
          Done
        </button>
      </section>
    )
  }

  if (session) {
    const view = timerView(session, now)
    const active = activeMs(session, now)
    const label = view.phase === 'warmup' ? 'Settling in' : view.paused ? 'Paused' : 'Breathe'
    const clock = view.phase === 'warmup' ? formatClock(view.warmupLeftMs) : formatClock(view.remainingMs)
    const progress =
      view.phase === 'warmup'
        ? session.config.warmupMs > 0
          ? 1 - view.warmupLeftMs / session.config.warmupMs
          : 1
        : Math.min(1, view.elapsedMs / session.config.durationMs)
    const radius = 118
    const circumference = 2 * Math.PI * radius
    const dashOffset = circumference * (1 - progress)
    const upcoming = nextBell(session.config, active)
    const satMinutes = sessionMinutes(session, now)
    const still = view.paused || view.phase === 'warmup'

    return (
      <section className="meditate-timer meditate-running" aria-labelledby="meditate-heading">
        <h1 id="meditate-heading" className="sr-only">
          Meditate
        </h1>
        <div className="meditate-top">
          <span className="meditate-phase">{label}</span>
          <MuteButton muted={prefs.muted} onToggle={toggleMute} />
        </div>
        <div className="meditate-face">
          <div className={still ? 'meditate-breath still' : 'meditate-breath'} aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <svg className="meditate-ring" viewBox="0 0 248 248" aria-hidden="true">
            <circle className="meditate-ring-track" cx="124" cy="124" r={radius} />
            <circle
              className="meditate-ring-fill"
              cx="124"
              cy="124"
              r={radius}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="meditate-clock">
            <span className="meditate-time" role="timer" aria-label={`${clock} left`}>
              {clock}
            </span>
            <span className="meditate-sub">
              {upcoming && upcoming.kind === 'interval'
                ? `Next bell in ${formatClock(upcoming.inMs)}`
                : `of ${minutesText(session.config.durationMs / 60_000)}`}
            </span>
          </div>
        </div>
        <div className="meditate-controls">
          {view.paused ? (
            <button
              type="button"
              className="meditate-round"
              aria-label="Resume"
              title="Resume"
              onClick={() => {
                unlockAudio()
                startAmbient(prefs.ambient, prefs.muted, 600)
                const t = Date.now()
                save(resumeSession(session, t))
                setNow(t)
              }}
            >
              <Play size={24} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              className="meditate-round"
              aria-label="Pause"
              title="Pause"
              onClick={() => {
                stopAmbient(300)
                save(pauseSession(session, Date.now()))
              }}
            >
              <Pause size={24} fill="currentColor" />
            </button>
          )}
          <div className="meditate-secondary">
            {satMinutes >= 1 ? (
              <>
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => {
                    const t = Date.now()
                    ring('end')
                    void finish(session, t, { showDone: true })
                  }}
                >
                  <Check size={15} strokeWidth={2.4} />
                  Finish ({satMinutes} min)
                </button>
                <button
                  type="button"
                  className="ghost small danger"
                  onClick={() => void finish(session, Date.now(), { showDone: false, discard: true })}
                >
                  Discard
                </button>
              </>
            ) : (
              <button
                type="button"
                className="ghost small"
                onClick={() => void finish(session, Date.now(), { showDone: false, discard: true })}
              >
                <Square size={13} />
                Cancel
              </button>
            )}
          </div>
        </div>
        <p className="meditate-note">
          {prefs.ambient !== 'none' && !prefs.muted ? `${ambientName} · ` : ''}
          Ends with {prefs.endStrikes}× {bellName(prefs.endBell)}
        </p>
      </section>
    )
  }

  const soundSummary = [
    bellName(prefs.startBell),
    prefs.warmup ? `${prefs.warmup < 60 ? `${prefs.warmup} s` : '1 min'} to settle` : 'no warm-up',
    prefs.ambient === 'none' ? 'silence' : ambientName.toLowerCase(),
  ].join(' · ')

  return (
    <section className="meditate-timer meditate-idle" aria-labelledby="meditate-heading">
      <div className="meditate-top">
        <h1 id="meditate-heading" className="page-title">
          Meditate
        </h1>
        <MuteButton muted={prefs.muted} onToggle={toggleMute} />
      </div>

      <div className="meditate-dial" aria-hidden="true">
        <span className="meditate-dial-halo" />
        <span className="meditate-dial-num">{prefs.minutes}</span>
        <span className="meditate-dial-unit">{prefs.minutes === 1 ? 'minute' : 'minutes'}</span>
      </div>

      <div className="meditate-presets" role="group" aria-label="Length">
        {PRESET_MINUTES.map((m) => (
          <button
            key={m}
            type="button"
            className="meditate-preset"
            aria-pressed={!custom && prefs.minutes === m}
            aria-label={minutesText(m)}
            onClick={() => {
              setCustom(false)
              setCustomDraft(String(m))
              setPref({ minutes: m })
            }}
          >
            {m}
          </button>
        ))}
        <button
          type="button"
          className="meditate-preset meditate-preset-custom"
          aria-pressed={custom}
          onClick={() => {
            setCustomDraft(String(prefs.minutes))
            setCustom(true)
          }}
        >
          Other
        </button>
      </div>

      {custom && (
        <label className="meditate-custom">
          <span>Minutes</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_MINUTES}
            value={customDraft}
            onChange={(e) => {
              const raw = e.target.value
              setCustomDraft(raw)
              const parsed = Math.round(Number(raw))
              if (Number.isFinite(parsed) && parsed >= 1 && parsed <= MAX_MINUTES) {
                setPref({ minutes: parsed })
              }
            }}
            onBlur={() => {
              const parsed = Math.min(MAX_MINUTES, Math.max(1, Math.round(Number(customDraft) || prefs.minutes)))
              setCustomDraft(String(parsed))
              setPref({ minutes: parsed })
            }}
          />
        </label>
      )}

      <button type="button" className="primary meditate-begin" onClick={start}>
        <Play size={17} fill="currentColor" />
        Begin
      </button>

      <details className="meditate-sounds">
        <summary>
          <span className="meditate-sounds-title">
            <Bell size={15} aria-hidden="true" />
            Bells and sounds
          </span>
          <span className="meditate-sounds-summary">{soundSummary}</span>
          <ChevronDown className="meditate-sounds-chevron" size={16} aria-hidden="true" />
        </summary>

        <div className="meditate-settings">
          <div className="meditate-setting">
            <span>Warm-up</span>
            <div className="meditate-sound-row">
              <select aria-label="Warm-up" value={prefs.warmup} onChange={(e) => setPref({ warmup: Number(e.target.value) })}>
                <option value={0}>None</option>
                <option value={10}>10 seconds</option>
                <option value={15}>15 seconds</option>
                <option value={30}>30 seconds</option>
                <option value={60}>1 minute</option>
              </select>
            </div>
          </div>

          <div className="meditate-setting">
            <span>Starting bell</span>
            <div className="meditate-sound-row">
              <select
                aria-label="Starting bell"
                value={prefs.startBell}
                onChange={(e) => setPref({ startBell: e.target.value as BellSound })}
              >
                {BELL_SOUNDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <PreviewButton
                label="Preview starting bell"
                onPreview={() => previewBell(prefs.startBell, 1)}
              />
            </div>
          </div>

          <div className="meditate-setting">
            <span>Interval bells</span>
            <div className="meditate-sound-row">
              <select
                aria-label="Interval schedule"
                value={prefs.intervalMode === 'every' ? `every:${prefs.intervalEvery}` : prefs.intervalMode}
                onChange={(e) => {
                  const v = e.target.value
                  if (v.startsWith('every:')) {
                    setPref({ intervalMode: 'every', intervalEvery: Number(v.slice(6)) })
                  } else {
                    setPref({ intervalMode: v as IntervalMode })
                  }
                }}
              >
                <option value="none">None</option>
                <option value="halfway" disabled={prefs.minutes < 2}>
                  Halfway
                </option>
                <option value="random" disabled={prefs.minutes < 3}>
                  Random mindfulness
                </option>
                {[1, 2, 5, 10, 15].map((m) => (
                  <option key={m} value={`every:${m}`} disabled={m >= prefs.minutes}>
                    Every {plural(m, 'minute')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {prefs.intervalMode !== 'none' && (
            <div className="meditate-setting">
              <span>Interval sound</span>
              <div className="meditate-sound-row">
                <select
                  aria-label="Interval bell sound"
                  value={prefs.intervalBell}
                  onChange={(e) => setPref({ intervalBell: e.target.value as BellSound })}
                >
                  {BELL_SOUNDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <PreviewButton
                  label="Preview interval bell"
                  onPreview={() => previewBell(prefs.intervalBell, 1)}
                />
              </div>
            </div>
          )}

          <div className="meditate-setting">
            <span>Ending bell</span>
            <div className="meditate-sound-row">
              <select
                aria-label="Ending bell"
                value={prefs.endBell}
                onChange={(e) => setPref({ endBell: e.target.value as BellSound })}
              >
                {BELL_SOUNDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Ending bell chimes"
                className="meditate-strikes"
                value={prefs.endStrikes}
                onChange={(e) => setPref({ endStrikes: Number(e.target.value) as 1 | 2 | 3 })}
              >
                <option value={1}>1×</option>
                <option value={2}>2×</option>
                <option value={3}>3×</option>
              </select>
              <PreviewButton
                label="Preview ending bell"
                onPreview={() => previewBell(prefs.endBell, prefs.endStrikes)}
              />
            </div>
          </div>

          <div className="meditate-setting">
            <span>Background</span>
            <div className="meditate-sound-row">
              <select
                aria-label="Ambient sound"
                value={prefs.ambient}
                onChange={(e) => setPref({ ambient: e.target.value as AmbientSound })}
              >
                {AMBIENT_SOUNDS.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <PreviewButton
                label="Preview ambient sound"
                disabled={prefs.ambient === 'none'}
                icon={<Volume2 size={16} />}
                onPreview={() => previewAmbient(prefs.ambient)}
              />
            </div>
          </div>
          <p className="meditate-hint">The screen stays awake while you sit, and the time stays right if you leave the app.</p>
        </div>
      </details>
    </section>
  )
}

function PreviewButton({
  label,
  onPreview,
  disabled = false,
  icon = <Bell size={16} />,
}: {
  label: string
  onPreview: () => void
  disabled?: boolean
  icon?: ReactNode
}) {
  return (
    <button
      type="button"
      className="icon-button meditate-preview"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={() => {
        unlockAudio()
        onPreview()
      }}
    >
      {icon}
    </button>
  )
}

function MuteButton({ muted, onToggle }: { muted: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="icon-button meditate-mute"
      aria-pressed={muted}
      aria-label={muted ? 'Sound is off' : 'Sound is on'}
      title={muted ? 'Sound off: tap to turn on' : 'Sound on: tap to turn off'}
      onClick={onToggle}
    >
      {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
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
  const cells = [
    { label: 'Streak', value: streak.current, unit: streak.current === 1 ? 'day' : 'days' },
    { label: 'Longest', value: streak.longest, unit: streak.longest === 1 ? 'day' : 'days' },
    { label: 'This week', value: week.value, unit: 'min' },
    { label: 'This month', value: month.value, unit: 'min' },
  ]
  return (
    <section aria-label="Meditation streak and totals">
      <dl className="meditate-stats">
        {cells.map((c) => (
          <div key={c.label}>
            <dt>{c.label}</dt>
            <dd>
              <strong>{c.value}</strong> <span>{c.unit}</span>
            </dd>
          </div>
        ))}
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
    <section className="meditate-card" aria-labelledby="meditate-calendar-heading">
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

  const [adding, setAdding] = useState(false)
  const add = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    const id = await logHabit(habitId, { value: n, source: MEDITATION_SOURCE, date, note: 'Added by hand' })
    if (id) {
      setMinutes('')
      setAdding(false)
      showToast(`${minutesText(n)} added.`)
    }
  }

  const shown = all ? sessions : sessions.slice(0, SHOWN)

  return (
    <section aria-labelledby="meditate-sessions-heading">
      <div className="section-head">
        <h2 id="meditate-sessions-heading">Sessions</h2>
        {!adding && (
          <button type="button" className="ghost small" onClick={() => setAdding(true)}>
            <Plus size={15} />
            Add by hand
          </button>
        )}
      </div>
      {adding && (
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
            Add
          </button>
          <button type="button" className="ghost small" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
      {shown.length > 0 ? (
        <ul className="items card-items meditate-sessions">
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
