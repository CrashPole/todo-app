// Live text in the iPhone and Android apps. Each platform's own speech recognition (free)
// listens through the SpeechRecognition Capacitor plugin, in place of the web view's own
// (which, on kuteos.com, wrote nothing on a second take in the same dump). It is
// shaped like the browser's SpeechRecognition so voice.ts can use it unchanged. The audio
// is still recorded by voice.ts as in the browser.

import type { Recognition, RecognitionConstructor, SpeechResultList } from './voice.ts'

/** The parts of the plugin used here. */
export interface SpeechPlugin {
  available(): Promise<{ available: boolean }>
  checkPermissions(): Promise<{ speechRecognition: string }>
  requestPermissions(): Promise<{ speechRecognition: string }>
  start(options: { language: string; partialResults: boolean; popup: boolean; maxResults: number }): Promise<unknown>
  stop(): Promise<void>
  addListener(event: 'partialResults', listener: (data: { matches?: string[] }) => void): Promise<{ remove(): Promise<void> }>
  addListener(event: 'listeningState', listener: (data: { status: string }) => void): Promise<{ remove(): Promise<void> }>
}

/** English variants Apple's recognizer knows; anything else listens as US English. */
const LANGUAGES = new Set(['en-US', 'en-GB', 'en-AU', 'en-CA', 'en-IE', 'en-IN', 'en-NZ', 'en-SG', 'en-ZA'])

export function appLanguage(lang: string): string {
  return LANGUAGES.has(lang) ? lang : 'en-US'
}

/** The words heard so far in one listening stretch, as a browser would report them. */
export function appResults(text: string): SpeechResultList {
  return [Object.assign([{ transcript: text }], { isFinal: false })]
}

/** How long stop() waits for the native call itself to answer before opening the final-words window. */
export const STOP_CALL_MS = 400
/** After stop(), how long to wait for the plugin's last words before giving up on them. */
export const FINAL_WAIT_MS = 1800
/** The longest a new listening session waits for the one before it to finish. */
export const SETTLE_WAIT_MS = 2500

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * A SpeechRecognition-like class over the plugin. `load` gives the plugin; it is called
 * each time instead of being kept in a promise, because a Capacitor plugin answers to
 * `then` and a promise of one never settles.
 *
 * The plugin keeps one engine and one request for every session, and a session's last result
 * comes in after stop() and resets them. A second take started before that result was in got
 * its engine stopped and its audio dropped, so it wrote nothing. Two rules keep sessions apart:
 * a stopped session ends only once the plugin's own last stopped arrives (with the last
 * words), and a new session waits for the one before it to end.
 */
export function createAppRecognition(load: () => Promise<{ SpeechRecognition: SpeechPlugin }>): RecognitionConstructor {
  let previous: Promise<void> = Promise.resolve()

  return class AppRecognition implements Recognition {
    continuous = true
    interimResults = true
    lang = 'en-US'
    onresult: Recognition['onresult'] = null
    onerror: Recognition['onerror'] = null
    onend: Recognition['onend'] = null
    private ended = false
    private stopping = false
    /** The plugin has answered stop(); its own stopped before that answer is not the last one. */
    private stopAnswered = false
    private handles: Promise<{ remove(): Promise<void> }>[] = []
    private release: () => void = () => {}
    private finished = new Promise<void>((resolve) => (this.release = resolve))

    start(): void {
      const before = previous
      previous = this.finished
      void this.run(before)
    }

    stop(): void {
      if (this.stopping) return
      this.stopping = true
      void Promise.race([
        load().then(({ SpeechRecognition }) => SpeechRecognition.stop()),
        wait(STOP_CALL_MS),
      ])
        .catch(() => {})
        .finally(() => {
          this.stopAnswered = true
          // The plugin sends its last stopped with the last words; this is only a backstop.
          setTimeout(() => this.end(), FINAL_WAIT_MS)
        })
    }

    abort(): void {
      this.stop()
      this.end()
    }

    private async run(before: Promise<void>): Promise<void> {
      try {
        await Promise.race([before, wait(SETTLE_WAIT_MS)])
        if (this.stopping) return this.end()
        const { SpeechRecognition: speech } = await load()
        if (!(await speech.available()).available) return this.fail('service-not-allowed')
        let permission = (await speech.checkPermissions()).speechRecognition
        if (permission !== 'granted') permission = (await speech.requestPermissions()).speechRecognition
        if (permission !== 'granted') return this.fail('not-allowed')
        if (this.stopping) return this.end()
        this.handles.push(
          speech.addListener('partialResults', ({ matches }) => {
            if (this.ended) return
            this.onresult?.({ results: appResults(matches?.[0] ?? '') })
          }),
          speech.addListener('listeningState', ({ status }) => {
            if (status !== 'stopped') return
            // stop() reports stopped itself before it answers; the last words come after.
            if (this.stopping && !this.stopAnswered) return
            this.end()
          }),
        )
        await speech.start({ language: appLanguage(this.lang), partialResults: true, popup: false, maxResults: 1 })
      } catch {
        this.fail('audio-capture')
      }
    }

    private fail(error: string): void {
      if (this.ended) return
      this.onerror?.({ error })
      this.end()
    }

    private end(): void {
      if (this.ended) return
      this.ended = true
      for (const handle of this.handles) void handle.then((h) => h.remove()).catch(() => {})
      this.release()
      this.onend?.()
    }
  }
}
