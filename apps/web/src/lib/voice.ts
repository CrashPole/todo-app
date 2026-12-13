// Voice capture. While you speak, the browser's own speech recognition writes the
// words into the dump live, and MediaRecorder keeps the audio for playback.
// Both are feature-detected: where speech recognition is missing (Firefox, some app
// wrappers, possibly the iPhone home-screen app) the audio is still recorded.
//
// The top half is pure state logic (tested in test/voice.test.ts); the bottom half
// drives the browser APIs.

// ---------- State ----------

export type VoiceStatus = 'idle' | 'starting' | 'recording' | 'stopping'

export interface VoiceState {
  status: VoiceStatus
  /** The dump text as it was when recording started; speech is added after it. */
  base: string
  /** Speech the browser has finalised so far. */
  finals: string
  /** Words still being recognised; they may change. */
  interim: string
  /** Live text is running. */
  liveText: boolean
  /** Why live text is off, or why the mic couldn't start. */
  notice: string | null
  startedAt: number | null
}

export const idleVoice: VoiceState = {
  status: 'idle',
  base: '',
  finals: '',
  interim: '',
  liveText: false,
  notice: null,
  startedAt: null,
}

export type VoiceEvent =
  | { type: 'start'; base: string }
  | { type: 'started'; liveText: boolean; notice: string | null; at: number }
  | { type: 'speech'; finals: string; interim: string }
  | { type: 'liveTextLost'; notice: string }
  | { type: 'stop' }
  /** `heard`: the take added words to the dump. */
  | { type: 'stopped'; heard?: boolean }
  | { type: 'failed'; notice: string }
  | { type: 'dismiss' }

export function voiceReducer(s: VoiceState, e: VoiceEvent): VoiceState {
  switch (e.type) {
    case 'start':
      return s.status === 'idle' ? { ...idleVoice, status: 'starting', base: e.base } : s
    case 'started':
      return s.status === 'starting'
        ? { ...s, status: 'recording', liveText: e.liveText, notice: e.notice, startedAt: e.at }
        : s
    case 'speech':
      return s.status === 'recording' || s.status === 'stopping' ? { ...s, finals: e.finals, interim: e.interim } : s
    case 'liveTextLost':
      // Keep the words heard so far; nothing more will be added.
      return s.status === 'idle'
        ? s
        : { ...s, liveText: false, finals: joinText(s.finals, s.interim), interim: '', notice: e.notice }
    case 'stop':
      return s.status === 'recording' ? { ...s, status: 'stopping' } : s
    case 'stopped':
      // The notice stays so the reason live text was off is still readable. A take that ran
      // with live text and added nothing says so: the sorter reads only the words in the box.
      if (s.status === 'idle') return s
      return { ...idleVoice, notice: e.heard === false && s.liveText ? NO_WORDS : s.notice }
    case 'failed':
      return { ...idleVoice, notice: e.notice }
    case 'dismiss':
      return s.notice ? { ...s, notice: null } : s
  }
}

/** The dump text to show: what was typed, then what has been said. */
export function composeText(s: Pick<VoiceState, 'base' | 'finals' | 'interim'>): string {
  return joinText(joinText(s.base, s.finals), s.interim)
}

/** Appends spoken text with one space between, keeping a typed line break. */
export function joinText(before: string, added: string): string {
  const text = added.trim()
  if (!text) return before
  if (!before) return text
  return /\s$/.test(before) ? before + text : `${before} ${text}`
}

export interface SpeechAlternative {
  transcript: string
}
export type SpeechResult = ArrayLike<SpeechAlternative> & { isFinal: boolean }
export type SpeechResultList = ArrayLike<SpeechResult>

/** Reads one recognition session's results into finalised and still-changing text. */
export function readResults(results: SpeechResultList): { finals: string; interim: string } {
  let finals = ''
  let interim = ''
  for (let i = 0; i < results.length; i++) {
    const result = results[i]
    const words = result[0]?.transcript ?? ''
    if (result.isFinal) finals = joinText(finals, words)
    else interim = joinText(interim, words)
  }
  return { finals, interim }
}

/** Recording formats, best first: webm/opus (Chrome, Firefox), then mp4/aac (Safari). */
const MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/aac',
  'audio/ogg;codecs=opus',
]

/** The first recording format the browser supports; '' lets the browser choose. */
export function pickMimeType(isSupported: (type: string) => boolean): string {
  for (const type of MIME_TYPES) {
    try {
      if (isSupported(type)) return type
    } catch {
      // Some browsers throw for types they don't know.
    }
  }
  return ''
}

/** A file extension for a recording's MIME type. */
export function audioExtension(mime: string): string {
  const type = mime.split(';')[0].trim().toLowerCase()
  if (type === 'audio/webm' || type === 'video/webm') return 'webm'
  if (type === 'audio/mp4' || type === 'video/mp4' || type === 'audio/x-m4a' || type === 'audio/m4a') return 'm4a'
  if (type === 'audio/aac') return 'aac'
  if (type === 'audio/ogg') return 'ogg'
  if (type === 'audio/mpeg') return 'mp3'
  if (type === 'audio/wav' || type === 'audio/x-wav') return 'wav'
  return 'webm'
}

/** The upload's content type: the bucket accepts plain audio types, without codecs. */
export function audioContentType(mime: string): string {
  const types: Record<string, string> = {
    webm: 'audio/webm',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
  }
  return types[audioExtension(mime)]
}

/** 0:07, 1:32, 12:05 */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

const STILL_RECORDING = ' The audio is still recording.'

/**
 * What a speech-recognition error means for the user. Returns null for errors that
 * only end one listening stretch (silence, our own stop), so listening carries on.
 */
export function recognitionNotice(error: string, recordingAudio: boolean): string | null {
  const tail = recordingAudio ? STILL_RECORDING : ''
  switch (error) {
    case 'no-speech':
    case 'aborted':
      return null
    case 'network':
      return `Live text needs a connection.${tail}`
    case 'not-allowed':
    case 'service-not-allowed':
      return `Live text isn't allowed here.${tail}`
    case 'language-not-supported':
      return `Live text doesn't support this language here.${tail}`
    default:
      return `Live text stopped.${tail}`
  }
}

/** Why the microphone couldn't start, from getUserMedia's error. */
export function micNotice(err: unknown): string {
  const name = (err as { name?: unknown } | null)?.name
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return "Kuteos isn't allowed to use the microphone. Allow it in your browser's site settings, then try again."
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found.'
  if (name === 'NotReadableError') return 'The microphone is busy in another app.'
  return "Couldn't start the microphone."
}

export const NO_WORDS = "No words showed up for that take. Its recording is kept and written out once you save."

export const NO_LIVE_TEXT = "Live text isn't available in this browser, so only the audio is recorded."

/** After stop, how long to wait for the last words (the iPhone's come up to ~2 s later). */
export const FINAL_WORDS_MS = 2500

/** Recordings stop on their own after this long. */
export const MAX_RECORDING_MS = 10 * 60 * 1000

// ---------- Browser ----------

export interface Recognition {
  continuous: boolean
  interimResults: boolean
  lang: string
  onresult: ((event: { results: SpeechResultList }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void
  stop(): void
  abort(): void
}
export type RecognitionConstructor = new () => Recognition

/**
 * The iPhone app's own speech recognition (appSpeech.ts). It comes first when set: the app's
 * web view has WebKit's recognizer too (on kuteos.com, not on the app's old built-in address),
 * but there a second take in the same dump wrote nothing (seen on the phone, 13 Dec).
 */
let appRecognition: RecognitionConstructor | null = null

export function setAppRecognition(constructor: RecognitionConstructor | null): void {
  appRecognition = constructor
}

export function recognitionConstructor(): RecognitionConstructor | null {
  const w = globalThis as unknown as {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return appRecognition ?? w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export interface VoiceSupport {
  /** The audio can be recorded. */
  record: boolean
  /** The words can be written live. */
  liveText: boolean
}

export function voiceSupport(): VoiceSupport {
  const record =
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  return { record, liveText: recognitionConstructor() !== null }
}

/** Dumps are in English; keep the device's English variant if it has one. */
export function speechLanguage(): string {
  const lang = typeof navigator !== 'undefined' ? navigator.language : ''
  return lang?.toLowerCase().startsWith('en') ? lang : 'en-US'
}

export interface Recording {
  blob: Blob
  mime: string
  durationMs: number
}

export interface VoiceHandlers {
  /** All speech so far: finalised text and the words still being recognised. */
  onSpeech(finals: string, interim: string): void
  onLiveTextLost(notice: string): void
  /** Recording is over. `transcript` is everything heard, including unfinished words. */
  onStopped(recording: Recording | null, transcript: string): void
}

export interface VoiceSession {
  liveText: boolean
  notice: string | null
  stop(): void
  /** Stops without calling onStopped, e.g. when the dump box goes away. */
  cancel(): void
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Starts the microphone. Throws if it can't (use micNotice for the message).
 * Recording carries on until stop() or MAX_RECORDING_MS.
 */
export async function startVoice(handlers: VoiceHandlers, lang = speechLanguage()): Promise<VoiceSession> {
  const support = voiceSupport()
  if (!support.record && !support.liveText) throw new Error('No voice support in this browser')

  let stream: MediaStream | null = null
  let recorder: MediaRecorder | null = null
  const chunks: Blob[] = []
  const startedAt = Date.now()

  if (support.record) {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mime = pickMimeType((type) => MediaRecorder.isTypeSupported(type))
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data)
    }
    recorder.start(1000)
  }
  const recorderStopped = new Promise<void>((resolve) => {
    if (recorder) recorder.onstop = () => resolve()
    else resolve()
  })

  // Speech recognition ends by itself after a pause; it is restarted until we stop.
  // Each restart begins a new result list, so earlier sessions' text is kept here.
  let earlier = ''
  let current = { finals: '', interim: '' }
  let listening = support.liveText
  let notice: string | null = support.liveText ? null : NO_LIVE_TEXT
  let finished = false
  let endRecognition = () => {}
  const recognitionEnded = new Promise<void>((resolve) => (endRecognition = resolve))
  let recognition: Recognition | null = null

  const heard = () => joinText(joinText(earlier, current.finals), current.interim)

  const loseLiveText = (message: string) => {
    if (!listening) return
    listening = false
    handlers.onLiveTextLost(message)
    // With no audio either, there's nothing left to record.
    if (!recorder) stop()
  }

  const listen = () => {
    const Recognition = recognitionConstructor()
    if (!Recognition) return endRecognition()
    const r = new Recognition()
    r.continuous = true
    r.interimResults = true
    r.lang = lang
    r.onresult = (event) => {
      current = readResults(event.results)
      handlers.onSpeech(joinText(earlier, current.finals), current.interim)
    }
    r.onerror = (event) => {
      const message = recognitionNotice(event.error, recorder !== null)
      if (message) loseLiveText(message)
    }
    r.onend = () => {
      // Words still unfinished when a stretch ends are kept as they were heard.
      earlier = joinText(joinText(earlier, current.finals), current.interim)
      current = { finals: '', interim: '' }
      if (listening && !finished) {
        try {
          listen()
          return
        } catch {
          loseLiveText(recognitionNotice('', recorder !== null) ?? '')
        }
      }
      endRecognition()
    }
    recognition = r
    r.start()
  }

  if (listening) {
    try {
      listen()
    } catch {
      listening = false
      notice = recognitionNotice('', recorder !== null)
      endRecognition()
    }
  } else {
    endRecognition()
  }
  if (!recorder && !listening) throw new Error('Live text could not start')

  const timer = setTimeout(() => stop(), MAX_RECORDING_MS)

  function release() {
    clearTimeout(timer)
    stream?.getTracks().forEach((track) => track.stop())
  }

  function stop() {
    if (finished) return
    finished = true
    try {
      recognition?.stop()
    } catch {
      endRecognition()
    }
    if (recorder && recorder.state !== 'inactive') recorder.stop()
    void (async () => {
      // Final words arrive just after stop(); don't wait for them forever.
      await Promise.all([recorderStopped, Promise.race([recognitionEnded, wait(FINAL_WORDS_MS)])])
      release()
      const mime = recorder?.mimeType || chunks[0]?.type || ''
      const recording = chunks.length
        ? { blob: new Blob(chunks, { type: mime }), mime, durationMs: Date.now() - startedAt }
        : null
      handlers.onStopped(recording, heard())
    })()
  }

  function cancel() {
    if (finished) return
    finished = true
    try {
      recognition?.abort()
    } catch {
      // ignore
    }
    if (recorder) {
      recorder.onstop = null
      if (recorder.state !== 'inactive') recorder.stop()
    }
    release()
  }

  return { liveText: listening, notice, stop, cancel }
}
