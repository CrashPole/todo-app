// Soft bells made with Web Audio (no sound files), and the screen wake lock, for the
// meditation timer. Both fail quietly where the browser doesn't have them.
import type { BellKind } from './meditate.ts'

let ctx: AudioContext | null = null

/** Call from a tap (Start): browsers only let sound start after one. */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    ctx = null
  }
}

/** A singing-bowl-like tone: a few soft partials that fade over several seconds. */
function strike(at: number, base: number, gain: number, length: number): void {
  if (!ctx) return
  const out = ctx.createGain()
  out.gain.setValueAtTime(0.0001, at)
  out.gain.exponentialRampToValueAtTime(gain, at + 0.02)
  out.gain.exponentialRampToValueAtTime(0.0001, at + length)
  out.connect(ctx.destination)
  for (const [ratio, level] of [
    [1, 1],
    [2.76, 0.35],
    [5.4, 0.12],
  ] as const) {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = base * ratio
    g.gain.value = level
    osc.connect(g).connect(out)
    osc.start(at)
    osc.stop(at + length + 0.1)
  }
}

export function ringBell(kind: BellKind): void {
  if (!ctx) unlockAudio()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime + 0.05
    if (kind === 'interval') strike(t, 528, 0.12, 3.5)
    else if (kind === 'start') strike(t, 432, 0.2, 6)
    else {
      strike(t, 432, 0.2, 6)
      strike(t + 1.6, 432, 0.16, 6)
      strike(t + 3.2, 432, 0.12, 7)
    }
  } catch {
    // No sound is fine.
  }
}

// ---------------------------------------------------------------------------

interface Sentinel {
  release(): Promise<void>
}
type WakeLockNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } }

/** Keeps the screen on while held; asks again when the page comes back into view. */
export function holdWakeLock(): () => void {
  const nav = navigator as WakeLockNav
  if (!nav.wakeLock) return () => {}
  let sentinel: Sentinel | null = null
  let held = true
  const request = () => {
    if (!held || document.visibilityState !== 'visible') return
    nav.wakeLock
      ?.request('screen')
      .then((s) => {
        if (held) sentinel = s
        else void s.release()
      })
      .catch(() => {})
  }
  const onVisible = () => request()
  document.addEventListener('visibilitychange', onVisible)
  request()
  return () => {
    held = false
    document.removeEventListener('visibilitychange', onVisible)
    void sentinel?.release().catch(() => {})
    sentinel = null
  }
}
