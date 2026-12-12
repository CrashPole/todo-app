// Live text in the iPhone app. Its web view has no speech recognition, so the iPhone's
// own (Apple's, free) does the listening through @capacitor-community/speech-recognition,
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

/**
 * A SpeechRecognition-like class over the plugin. `load` gives the plugin; it is called
 * each time instead of being kept in a promise, because a Capacitor plugin answers to
 * `then` and a promise of one never settles.
 */
export function createAppRecognition(load: () => Promise<{ SpeechRecognition: SpeechPlugin }>): RecognitionConstructor {
  return class AppRecognition implements Recognition {
    continuous = true
    interimResults = true
    lang = 'en-US'
    onresult: Recognition['onresult'] = null
    onerror: Recognition['onerror'] = null
    onend: Recognition['onend'] = null
    private ended = false
    private stopping = false
    private handles: Promise<{ remove(): Promise<void> }>[] = []

    start(): void {
      void this.run()
    }

    stop(): void {
      this.stopping = true
      void load()
        .then(({ SpeechRecognition }) => SpeechRecognition.stop())
        .catch(() => {})
        // The plugin says "stopped" once the last words are in; this is only a backstop.
        .finally(() => setTimeout(() => this.end(), 1500))
    }

    abort(): void {
      this.stop()
      this.end()
    }

    private async run(): Promise<void> {
      try {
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
            if (status === 'stopped') this.end()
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
      this.onend?.()
    }
  }
}
