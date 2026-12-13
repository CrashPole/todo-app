import type { CaptureRow } from '@kuteos/core'
import { afterEach, describe, expect, it } from 'vitest'
import { captureState, isAudioOnly } from '../src/lib/logic.ts'
import {
  audioContentType,
  audioExtension,
  composeText,
  formatDuration,
  idleVoice,
  NO_WORDS,
  joinText,
  micNotice,
  pickMimeType,
  readResults,
  recognitionConstructor,
  recognitionNotice,
  setAppRecognition,
  voiceReducer,
  type RecognitionConstructor,
  type VoiceEvent,
  type VoiceState,
} from '../src/lib/voice.ts'

const run = (events: VoiceEvent[], from: VoiceState = idleVoice) => events.reduce(voiceReducer, from)

describe('voiceReducer', () => {
  it('goes idle → starting → recording → stopping → idle', () => {
    let s = voiceReducer(idleVoice, { type: 'start', base: 'Typed first' })
    expect(s.status).toBe('starting')
    expect(s.base).toBe('Typed first')
    s = voiceReducer(s, { type: 'started', liveText: true, notice: null, at: 1000 })
    expect(s).toMatchObject({ status: 'recording', liveText: true, startedAt: 1000 })
    s = voiceReducer(s, { type: 'speech', finals: 'buy milk', interim: 'and' })
    expect(composeText(s)).toBe('Typed first buy milk and')
    s = voiceReducer(s, { type: 'stop' })
    expect(s.status).toBe('stopping')
    // Final words still arrive while stopping.
    s = voiceReducer(s, { type: 'speech', finals: 'buy milk and eggs', interim: '' })
    expect(composeText(s)).toBe('Typed first buy milk and eggs')
    s = voiceReducer(s, { type: 'stopped' })
    expect(s).toEqual(idleVoice)
  })

  it('ignores events that do not fit the current state', () => {
    expect(voiceReducer(idleVoice, { type: 'speech', finals: 'x', interim: '' })).toBe(idleVoice)
    expect(voiceReducer(idleVoice, { type: 'stop' })).toBe(idleVoice)
    expect(voiceReducer(idleVoice, { type: 'stopped' })).toBe(idleVoice)
    expect(voiceReducer(idleVoice, { type: 'started', liveText: true, notice: null, at: 1 })).toBe(idleVoice)
    const recording = run([
      { type: 'start', base: '' },
      { type: 'started', liveText: false, notice: null, at: 1 },
    ])
    expect(voiceReducer(recording, { type: 'start', base: 'again' })).toBe(recording)
    // Stop isn't possible while the mic is still starting.
    const starting = run([{ type: 'start', base: '' }])
    expect(voiceReducer(starting, { type: 'stop' })).toBe(starting)
  })

  it('keeps the words heard so far when live text is lost', () => {
    const s = run([
      { type: 'start', base: '' },
      { type: 'started', liveText: true, notice: null, at: 1 },
      { type: 'speech', finals: 'call the bank', interim: 'about' },
      { type: 'liveTextLost', notice: 'Live text needs a connection.' },
    ])
    expect(s).toMatchObject({ liveText: false, finals: 'call the bank about', interim: '', status: 'recording' })
    expect(s.notice).toBe('Live text needs a connection.')
  })

  it('keeps the notice after stopping until dismissed', () => {
    let s = run([
      { type: 'start', base: '' },
      { type: 'started', liveText: false, notice: 'No live text here.', at: 1 },
      { type: 'stop' },
      { type: 'stopped' },
    ])
    expect(s).toMatchObject({ status: 'idle', notice: 'No live text here.' })
    s = voiceReducer(s, { type: 'dismiss' })
    expect(s.notice).toBeNull()
    expect(voiceReducer(s, { type: 'dismiss' })).toBe(s)
  })

  it('says so when a take with live text added no words', () => {
    const take = (heard: boolean, liveText = true) =>
      run([
        { type: 'start', base: 'first take' },
        { type: 'started', liveText, notice: liveText ? null : 'No live text here.', at: 1 },
        { type: 'stop' },
        { type: 'stopped', heard },
      ])
    expect(take(false)).toMatchObject({ status: 'idle', notice: NO_WORDS })
    expect(take(true)).toMatchObject({ status: 'idle', notice: null })
    // Without live text the reason is already on screen.
    expect(take(false, false).notice).toBe('No live text here.')
  })

  it('returns to idle with a notice when the mic fails', () => {
    const s = run([{ type: 'start', base: 'draft' }, { type: 'failed', notice: 'No microphone was found.' }])
    expect(s).toEqual({ ...idleVoice, notice: 'No microphone was found.' })
  })
})

describe('joinText', () => {
  it('adds one space between typed and spoken text', () => {
    expect(joinText('', ' hello ')).toBe('hello')
    expect(joinText('one', 'two')).toBe('one two')
    expect(joinText('one ', 'two')).toBe('one two')
    expect(joinText('line one\n', 'two')).toBe('line one\ntwo')
    expect(joinText('keep', '   ')).toBe('keep')
  })
})

describe('readResults', () => {
  const result = (transcript: string, isFinal: boolean) => Object.assign([{ transcript }], { isFinal })

  it('splits finalised and still-changing words', () => {
    expect(readResults([result('buy milk', true), result(' and eggs', true), result('then call', false)])).toEqual({
      finals: 'buy milk and eggs',
      interim: 'then call',
    })
    expect(readResults([])).toEqual({ finals: '', interim: '' })
  })
})

describe('pickMimeType', () => {
  it('prefers webm/opus, then mp4', () => {
    expect(pickMimeType(() => true)).toBe('audio/webm;codecs=opus')
    expect(pickMimeType((t) => t.startsWith('audio/mp4'))).toBe('audio/mp4;codecs=mp4a.40.2')
    expect(pickMimeType((t) => t === 'audio/mp4')).toBe('audio/mp4')
  })

  it("lets the browser choose when it supports none, or throws", () => {
    expect(pickMimeType(() => false)).toBe('')
    expect(
      pickMimeType(() => {
        throw new Error('unknown type')
      }),
    ).toBe('')
  })
})

describe('audioExtension', () => {
  it('maps recording formats to file extensions', () => {
    expect(audioExtension('audio/webm;codecs=opus')).toBe('webm')
    expect(audioExtension('audio/mp4')).toBe('m4a')
    expect(audioExtension('audio/mp4;codecs=mp4a.40.2')).toBe('m4a')
    expect(audioExtension('audio/aac')).toBe('aac')
    expect(audioExtension('audio/ogg;codecs=opus')).toBe('ogg')
    expect(audioExtension('')).toBe('webm')
  })
})

describe('formatDuration', () => {
  it('shows minutes and seconds', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(7_400)).toBe('0:07')
    expect(formatDuration(92_000)).toBe('1:32')
    expect(formatDuration(-5)).toBe('0:00')
  })
})

describe('recognitionNotice', () => {
  it('carries on after silence or our own stop', () => {
    expect(recognitionNotice('no-speech', true)).toBeNull()
    expect(recognitionNotice('aborted', false)).toBeNull()
  })

  it('explains the errors that end live text', () => {
    expect(recognitionNotice('network', true)).toBe('Live text needs a connection. The audio is still recording.')
    expect(recognitionNotice('not-allowed', false)).toBe("Live text isn't allowed here.")
    expect(recognitionNotice('audio-capture', false)).toBe('Live text stopped.')
  })
})

describe('micNotice', () => {
  it('explains why the mic could not start', () => {
    expect(micNotice({ name: 'NotAllowedError' })).toMatch(/isn't allowed/)
    expect(micNotice({ name: 'NotFoundError' })).toBe('No microphone was found.')
    expect(micNotice(new Error('x'))).toBe("Couldn't start the microphone.")
    expect(micNotice(null)).toBe("Couldn't start the microphone.")
  })
})

describe('audioContentType', () => {
  it('drops codecs and maps to a type the voice bucket accepts', () => {
    expect(audioContentType('audio/webm;codecs=opus')).toBe('audio/webm')
    expect(audioContentType('audio/mp4;codecs=mp4a.40.2')).toBe('audio/mp4')
    expect(audioContentType('video/webm')).toBe('audio/webm')
    expect(audioContentType('audio/aac')).toBe('audio/aac')
    expect(audioContentType('')).toBe('audio/webm')
  })
})

describe('audio-only dumps', () => {
  const voice = (over: Partial<CaptureRow> = {}): CaptureRow => ({
    id: 'c',
    user_id: 'u',
    client_id: null,
    source: 'voice',
    raw_text: null,
    url: null,
    audio_path: 'u/c.webm',
    transcript: null,
    summary: null,
    status: 'queued',
    error: null,
    created_at: '2026-12-09T12:00:00.000Z',
    updated_at: '2026-12-09T12:00:00.000Z',
    processed_at: null,
    ...over,
  })

  it('shows a voice dump without words as saved, to be written out by the server', () => {
    expect(isAudioOnly(voice())).toBe(true)
    expect(captureState(voice(), false, 0)).toEqual({ label: 'Saved as audio only', tone: 'waiting', canRetry: true })
    expect(captureState(voice(), true, 0).label).toBe('Writing out…')
    expect(captureState(voice({ status: 'failed' }), false, 0).label).toBe("Couldn't write this out")
  })

  it('sorts a voice dump that has a transcript as usual', () => {
    expect(isAudioOnly(voice({ transcript: 'call the dentist' }))).toBe(false)
    expect(isAudioOnly(voice({ transcript: '   ' }))).toBe(true)
    expect(isAudioOnly(voice({ source: 'text', raw_text: 'x', audio_path: null }))).toBe(false)
    expect(captureState(voice({ transcript: 'x' }), false, 0).label).toBe('Waiting to be sorted')
  })
})


describe('which speech recognition listens', () => {
  const w = globalThis as unknown as { webkitSpeechRecognition?: unknown }
  afterEach(() => {
    setAppRecognition(null)
    delete w.webkitSpeechRecognition
  })

  it("uses the iPhone app's own over the web view's", () => {
    class WebKit {}
    class App {}
    w.webkitSpeechRecognition = WebKit
    setAppRecognition(App as unknown as RecognitionConstructor)
    expect(recognitionConstructor()).toBe(App)
  })

  it("uses the browser's own on the website", () => {
    class WebKit {}
    w.webkitSpeechRecognition = WebKit
    expect(recognitionConstructor()).toBe(WebKit)
  })
})
