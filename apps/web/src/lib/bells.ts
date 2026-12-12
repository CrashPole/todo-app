// Insight Timer-inspired meditation bells and ambient soundscapes, synthesized offline.
//
// Hybrid audio architecture (works reliably on iPhone Safari/Capacitor, macOS, Windows):
// 1. All bells and seamless ambient loops are synthesized into Web Audio AudioBuffers on a
//    single unlocked AudioContext, routed through GainNodes. This gives sample-accurate
//    gapless looping, overlapping 3-chime Tibetan bowls, and real volume fades on iOS
//    (where HTMLAudioElement.volume is read-only).
// 2. While a session or preview plays, we set `navigator.audioSession.type = 'playback'`
//    (iOS 17+) and play a tiny 1-second silent HTML5 <audio loop> WAV. That switches iOS's
//    AVAudioSession into Playback mode so Web Audio bells ring even when the iPhone's
//    physical Ring/Silent switch is on silent, and keeps the audio session awake during
//    warm-ups and quiet sits.

export type BellSound = 'basuu' | 'kangse' | 'sakya' | 'koshi' | 'woodblock'
export type AmbientSound = 'none' | 'rain' | 'drone' | 'ocean'

export const BELL_SOUNDS: readonly { id: BellSound; name: string; hint: string }[] = [
  { id: 'basuu', name: 'Basuu', hint: 'Warm Tibetan singing bowl' },
  { id: 'kangse', name: 'Kangse', hint: 'Clear, bright bowl' },
  { id: 'sakya', name: 'Sakya', hint: 'Deep monastery gong' },
  { id: 'koshi', name: 'Koshi chime', hint: 'Gentle wind-chime triad' },
  { id: 'woodblock', name: 'Woodblock', hint: 'Crisp Zen cue' },
]

export const AMBIENT_SOUNDS: readonly { id: AmbientSound; name: string }[] = [
  { id: 'none', name: 'Silence' },
  { id: 'rain', name: 'Soft rain' },
  { id: 'drone', name: 'Om drone' },
  { id: 'ocean', name: 'Ocean waves' },
]

const SAMPLE_RATE = 22_050

// ---------------------------------------------------------------------------
// Bell synthesis (authentic beating Tibetan bowl partials & Zen instruments)
// ---------------------------------------------------------------------------

interface Partial {
  freq: number
  amp: number
  decay: number
  /** Slight twin detune in Hz for authentic Tibetan bowl shimmering pulse. */
  beat?: number
}

function renderPartials(durationSec: number, partials: readonly Partial[], attackSec = 0.015, malletAmp = 0.08): Float32Array {
  const total = Math.floor(durationSec * SAMPLE_RATE)
  const buf = new Float32Array(total)
  const twoPi = Math.PI * 2
  let peak = 0

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE
    const attack = t < attackSec ? t / attackSec : 1
    const tail = durationSec - t < 0.2 ? Math.max(0, (durationSec - t) / 0.2) : 1
    let sum = 0

    for (const p of partials) {
      const env = Math.exp(-t / p.decay)
      if (env < 0.0002) continue
      if (p.beat) {
        const s1 = Math.sin(twoPi * p.freq * t)
        const s2 = Math.sin(twoPi * (p.freq + p.beat) * t)
        sum += p.amp * env * 0.55 * (s1 + s2)
      } else {
        sum += p.amp * env * Math.sin(twoPi * p.freq * t)
      }
    }

    // Soft felt-mallet impact thud in the first 30ms.
    if (malletAmp > 0 && t < 0.04) {
      const mEnv = Math.exp(-t / 0.007)
      sum += malletAmp * mEnv * Math.sin(twoPi * 110 * t + Math.sin(twoPi * 340 * t) * 0.5)
    }

    const v = sum * attack * tail
    buf[i] = v
    const abs = Math.abs(v)
    if (abs > peak) peak = abs
  }

  const scale = peak > 0 ? 0.86 / peak : 1
  for (let i = 0; i < total; i++) buf[i] *= scale
  return buf
}

function renderKoshi(): Float32Array {
  const durationSec = 5.5
  const total = Math.floor(durationSec * SAMPLE_RATE)
  const buf = new Float32Array(total)
  const twoPi = Math.PI * 2
  const notes = [
    { start: 0, freq: 528, amp: 0.7 },
    { start: 0.11, freq: 660, amp: 0.55 },
    { start: 0.22, freq: 792, amp: 0.45 },
    { start: 0.34, freq: 1056, amp: 0.28 },
  ]
  let peak = 0
  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE
    const tail = durationSec - t < 0.2 ? Math.max(0, (durationSec - t) / 0.2) : 1
    let sum = 0
    for (const n of notes) {
      const dt = t - n.start
      if (dt < 0) continue
      const att = dt < 0.008 ? dt / 0.008 : 1
      const env = Math.exp(-dt / 1.45)
      const shimmer = 0.22 * Math.exp(-dt / 0.65) * Math.sin(twoPi * n.freq * 2.004 * dt)
      sum += n.amp * att * (env * Math.sin(twoPi * n.freq * dt) + shimmer)
    }
    const v = sum * tail
    buf[i] = v
    const abs = Math.abs(v)
    if (abs > peak) peak = abs
  }
  const scale = peak > 0 ? 0.82 / peak : 1
  for (let i = 0; i < total; i++) buf[i] *= scale
  return buf
}

function renderWoodblock(): Float32Array {
  const durationSec = 1.1
  const total = Math.floor(durationSec * SAMPLE_RATE)
  const buf = new Float32Array(total)
  const twoPi = Math.PI * 2
  let peak = 0
  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE
    const att = t < 0.002 ? t / 0.002 : 1
    const body = Math.exp(-t / 0.085) * Math.sin(twoPi * 660 * t)
    const woody = 0.52 * Math.exp(-t / 0.045) * Math.sin(twoPi * 1065 * t)
    const click = 0.35 * Math.exp(-t / 0.008) * Math.sin(twoPi * 2420 * t)
    const tail = durationSec - t < 0.05 ? Math.max(0, (durationSec - t) / 0.05) : 1
    const v = (body + woody + click) * att * tail
    buf[i] = v
    const abs = Math.abs(v)
    if (abs > peak) peak = abs
  }
  const scale = peak > 0 ? 0.82 / peak : 1
  for (let i = 0; i < total; i++) buf[i] *= scale
  return buf
}

function synthBell(sound: BellSound): Float32Array {
  switch (sound) {
    case 'basuu':
      return renderPartials(
        8.0,
        [
          { freq: 196.0, amp: 1.0, decay: 2.9, beat: 1.35 },
          { freq: 540.2, amp: 0.44, decay: 1.9, beat: 1.9 },
          { freq: 1059.0, amp: 0.16, decay: 1.05, beat: 2.4 },
          { freq: 1694.0, amp: 0.05, decay: 0.5 },
        ],
        0.018,
        0.1,
      )
    case 'kangse':
      return renderPartials(
        7.0,
        [
          { freq: 396.0, amp: 1.0, decay: 2.5, beat: 1.75 },
          { freq: 1074.0, amp: 0.38, decay: 1.5, beat: 2.3 },
          { freq: 2051.0, amp: 0.13, decay: 0.8 },
          { freq: 3110.0, amp: 0.04, decay: 0.35 },
        ],
        0.012,
        0.06,
      )
    case 'sakya':
      return renderPartials(
        9.0,
        [
          { freq: 146.8, amp: 1.0, decay: 3.6, beat: 0.85 },
          { freq: 220.2, amp: 0.42, decay: 2.6, beat: 1.1 },
          { freq: 354.0, amp: 0.36, decay: 2.0, beat: 1.7 },
          { freq: 562.0, amp: 0.18, decay: 1.25, beat: 2.2 },
          { freq: 896.0, amp: 0.08, decay: 0.7 },
        ],
        0.024,
        0.14,
      )
    case 'koshi':
      return renderKoshi()
    case 'woodblock':
      return renderWoodblock()
  }
}

// ---------------------------------------------------------------------------
// Ambient soundscape synthesis (seamless crossfaded loops)
// ---------------------------------------------------------------------------

function makeSeamlessLoop(raw: Float32Array, xfadeSec = 1.5): Float32Array {
  const xfade = Math.min(Math.floor(xfadeSec * SAMPLE_RATE), Math.floor(raw.length / 4))
  const outLen = raw.length - xfade
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    if (i < xfade) {
      const a = i / xfade
      const fadeIn = Math.sin(a * Math.PI * 0.5)
      const fadeOut = Math.cos(a * Math.PI * 0.5)
      out[i] = raw[i]! * fadeIn + raw[outLen + i]! * fadeOut
    } else {
      out[i] = raw[i]!
    }
  }
  return out
}

function synthAmbient(sound: Exclude<AmbientSound, 'none'>): Float32Array {
  if (sound === 'drone') {
    const duration = 12.0
    const total = Math.floor(duration * SAMPLE_RATE)
    const buf = new Float32Array(total)
    const twoPi = Math.PI * 2
    // Integer cycles inside 12s guarantee an exact phase-locked seamless loop.
    const f1 = Math.round(136.1 * duration) / duration
    const f2 = Math.round(204.15 * duration) / duration
    const f3 = Math.round(272.2 * duration) / duration
    const f4 = Math.round(68.05 * duration) / duration
    for (let i = 0; i < total; i++) {
      const t = i / SAMPLE_RATE
      const swell = 0.78 + 0.22 * Math.sin(twoPi * (1 / duration) * t)
      const v =
        0.48 * Math.sin(twoPi * f1 * t) +
        0.24 * Math.sin(twoPi * f2 * t) +
        0.16 * Math.sin(twoPi * f3 * t) +
        0.26 * Math.sin(twoPi * f4 * t)
      buf[i] = v * swell * 0.24
    }
    return buf
  }

  let seed = sound === 'rain' ? 0x2f6e2b1 : 0x7a4d913
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return (seed / 0xffffffff) * 2 - 1
  }

  const duration = 11.5
  const total = Math.floor(duration * SAMPLE_RATE)
  const raw = new Float32Array(total)
  let b0 = 0
  let b1 = 0
  let b2 = 0
  let lp = 0
  const twoPi = Math.PI * 2

  for (let i = 0; i < total; i++) {
    const white = rand()
    b0 = 0.99765 * b0 + white * 0.099046
    b1 = 0.963 * b1 + white * 0.2965164
    b2 = 0.57 * b2 + white * 1.0526913
    const pink = (b0 + b1 + b2 + white * 0.1848) * 0.14

    if (sound === 'rain') {
      lp = lp * 0.72 + pink * 0.28
      raw[i] = lp * 0.52
    } else {
      const t = i / SAMPLE_RATE
      const wave = 0.35 + 0.65 * Math.pow(0.5 - 0.5 * Math.cos(twoPi * (t / 10)), 1.6)
      lp = lp * (0.94 - wave * 0.12) + pink * (0.06 + wave * 0.12)
      raw[i] = lp * wave * 0.85
    }
  }
  return makeSeamlessLoop(raw, 1.5)
}

// ---------------------------------------------------------------------------
// Silent WAV keep-alive (unlocks iOS playback session past hardware mute switch)
// ---------------------------------------------------------------------------

function makeSilentWavUrl(): string | null {
  if (typeof URL === 'undefined' || typeof Blob === 'undefined') return null
  const sampleRate = 8_000
  const numSamples = sampleRate // 1 second of silence (~16 KB)
  const buffer = new ArrayBuffer(44 + numSamples * 2)
  const view = new DataView(buffer)
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + numSamples * 2, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, numSamples * 2, true)
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
}

// ---------------------------------------------------------------------------
// Hybrid Web Audio engine + iOS silent keep-alive
// ---------------------------------------------------------------------------

let ctx: AudioContext | null = null
let keepAliveEl: HTMLAudioElement | null = null
let silentWavUrl: string | null = null
const bellBuffers = new Map<BellSound, AudioBuffer>()
const ambientBuffers = new Map<Exclude<AmbientSound, 'none'>, AudioBuffer>()
const activeBellNodes = new Set<AudioBufferSourceNode>()
const pendingTimers = new Set<number>()

let ambientNode: AudioBufferSourceNode | null = null
let ambientGain: GainNode | null = null
let activeAmbientKind: AmbientSound = 'none'
let ambientStopTimer: number | null = null
let previewAmbientTimer: number | null = null

function getContext(): AudioContext | null {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    ctx ??= new AC()
    return ctx
  } catch {
    return null
  }
}

function toAudioBuffer(ac: AudioContext, samples: Float32Array): AudioBuffer {
  const ab = ac.createBuffer(1, samples.length, SAMPLE_RATE)
  ab.getChannelData(0).set(samples)
  return ab
}

function getBellBuffer(ac: AudioContext, sound: BellSound): AudioBuffer {
  let buf = bellBuffers.get(sound)
  if (!buf) {
    buf = toAudioBuffer(ac, synthBell(sound))
    bellBuffers.set(sound, buf)
  }
  return buf
}

function getAmbientBuffer(ac: AudioContext, sound: Exclude<AmbientSound, 'none'>): AudioBuffer {
  let buf = ambientBuffers.get(sound)
  if (!buf) {
    buf = toAudioBuffer(ac, synthAmbient(sound))
    ambientBuffers.set(sound, buf)
  }
  return buf
}

function startKeepAlive(): void {
  if (typeof Audio === 'undefined') return
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } }
    if (nav.audioSession) nav.audioSession.type = 'playback'
  } catch {
    // ignore
  }
  try {
    silentWavUrl ??= makeSilentWavUrl()
    if (!silentWavUrl) return
    if (!keepAliveEl) {
      keepAliveEl = new Audio(silentWavUrl)
      keepAliveEl.loop = true
      keepAliveEl.preload = 'auto'
      keepAliveEl.setAttribute('playsinline', '')
    }
    if (keepAliveEl.paused) void keepAliveEl.play().catch(() => {})
  } catch {
    // ignore
  }
}

function stopKeepAlive(): void {
  if (!keepAliveEl) return
  try {
    keepAliveEl.pause()
    keepAliveEl.currentTime = 0
  } catch {
    // ignore
  }
}

/**
 * Call synchronously inside a user tap (Start, Resume, Preview): unlocks Web Audio and
 * activates the iOS playback audio session so bells play past the hardware mute switch.
 */
export function unlockAudio(): void {
  startKeepAlive()
  const ac = getContext()
  if (!ac) return
  try {
    if (ac.state === 'suspended') void ac.resume()
    // Play a 1-sample silent buffer inside the tap gesture to guarantee Safari unlocks Web Audio.
    const empty = ac.createBuffer(1, 1, SAMPLE_RATE)
    const src = ac.createBufferSource()
    src.buffer = empty
    src.connect(ac.destination)
    src.start(0)
  } catch {
    // Audio unavailable; timer still runs cleanly.
  }
}

function scheduleSingleBell(ac: AudioContext, sound: BellSound, delaySec: number, volume: number): void {
  const buf = getBellBuffer(ac, sound)
  const src = ac.createBufferSource()
  const gain = ac.createGain()
  src.buffer = buf
  gain.gain.value = Math.max(0, Math.min(1, volume))
  src.connect(gain).connect(ac.destination)
  activeBellNodes.add(src)
  src.onended = () => {
    activeBellNodes.delete(src)
    src.disconnect()
    gain.disconnect()
  }
  src.start(ac.currentTime + Math.max(0.02, delaySec))
}

/** Stops any ringing bell or scheduled multi-chime bell sequence. */
export function stopBells(): void {
  for (const id of pendingTimers) window.clearTimeout(id)
  pendingTimers.clear()
  for (const node of [...activeBellNodes]) {
    try {
      node.stop()
      node.disconnect()
    } catch {
      // ignore
    }
  }
  activeBellNodes.clear()
}

/**
 * Rings a chosen bell sound `strikes` times (1 to 3), spaced gently like Insight Timer.
 */
export function playBell(sound: BellSound = 'basuu', strikes: 1 | 2 | 3 = 1, volume = 0.82): void {
  const ac = getContext()
  if (!ac) return
  try {
    const fire = () => {
      const gapSec = sound === 'woodblock' ? 0.95 : sound === 'koshi' ? 1.65 : 2.15
      const levels = [1, 0.8, 0.62]
      for (let i = 0; i < strikes; i++) {
        scheduleSingleBell(ac, sound, 0.03 + i * gapSec, volume * (levels[i] ?? 0.62))
      }
    }
    if (ac.state === 'suspended') {
      void ac.resume().then(fire).catch(() => {})
    } else {
      fire()
    }
  } catch {
    // No sound is fine.
  }
}

/** Previews a bell sound once, cutting off any earlier preview so browsing sounds feels instant. */
export function previewBell(sound: BellSound, strikes: 1 | 2 | 3 = 1): void {
  stopBells()
  playBell(sound, strikes, 0.82)
}

function clearAmbientTimers(): void {
  if (previewAmbientTimer !== null) {
    window.clearTimeout(previewAmbientTimer)
    previewAmbientTimer = null
  }
  if (ambientStopTimer !== null) {
    window.clearTimeout(ambientStopTimer)
    ambientStopTimer = null
  }
}

function tearDownAmbientNode(): void {
  if (ambientNode) {
    try {
      ambientNode.stop()
      ambientNode.disconnect()
    } catch {
      // ignore
    }
    ambientNode = null
  }
  if (ambientGain) {
    try {
      ambientGain.disconnect()
    } catch {
      // ignore
    }
    ambientGain = null
  }
  activeAmbientKind = 'none'
}

/** Starts (or switches) the gapless ambient loop and iOS keep-alive session. */
export function startAmbient(sound: AmbientSound, muted = false, fadeMs = 1200): void {
  clearAmbientTimers()
  startKeepAlive()

  if (muted || sound === 'none') {
    fadeOutAmbientNode(Math.min(fadeMs, 400), false)
    return
  }

  const ac = getContext()
  if (!ac) return
  try {
    if (ac.state === 'suspended') void ac.resume()
    const targetVol = sound === 'drone' ? 0.34 : 0.44
    const fadeSec = Math.max(0.05, fadeMs / 1000)

    if (ambientNode && ambientGain && activeAmbientKind === sound) {
      const now = ac.currentTime
      ambientGain.gain.cancelScheduledValues(now)
      ambientGain.gain.setValueAtTime(ambientGain.gain.value, now)
      ambientGain.gain.linearRampToValueAtTime(targetVol, now + fadeSec)
      return
    }

    tearDownAmbientNode()
    const src = ac.createBufferSource()
    src.buffer = getAmbientBuffer(ac, sound)
    src.loop = true
    const gain = ac.createGain()
    const now = ac.currentTime
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(targetVol, now + fadeSec)
    src.connect(gain).connect(ac.destination)
    src.start(now)
    ambientNode = src
    ambientGain = gain
    activeAmbientKind = sound
  } catch {
    // ignore
  }
}

function fadeOutAmbientNode(fadeMs: number, alsoStopKeepAlive: boolean): void {
  const ac = ctx
  if (!ambientNode || !ambientGain || !ac || fadeMs <= 0) {
    tearDownAmbientNode()
    if (alsoStopKeepAlive) stopKeepAlive()
    return
  }
  try {
    const now = ac.currentTime
    const fadeSec = fadeMs / 1000
    ambientGain.gain.cancelScheduledValues(now)
    ambientGain.gain.setValueAtTime(ambientGain.gain.value, now)
    ambientGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec)
    ambientStopTimer = window.setTimeout(() => {
      ambientStopTimer = null
      tearDownAmbientNode()
      if (alsoStopKeepAlive) stopKeepAlive()
    }, fadeMs + 60)
  } catch {
    tearDownAmbientNode()
    if (alsoStopKeepAlive) stopKeepAlive()
  }
}

/** Gently fades out and stops both the ambient soundscape and keep-alive session. */
export function stopAmbient(fadeMs = 800): void {
  clearAmbientTimers()
  fadeOutAmbientNode(fadeMs, true)
}

/** Previews an ambient soundscape for 4 seconds, then fades it out cleanly. */
export function previewAmbient(sound: AmbientSound): void {
  clearAmbientTimers()
  if (sound === 'none') {
    stopAmbient(300)
    return
  }
  startAmbient(sound, false, 450)
  previewAmbientTimer = window.setTimeout(() => {
    previewAmbientTimer = null
    stopAmbient(750)
  }, 3800)
}

// ---------------------------------------------------------------------------
// Screen Wake Lock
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
