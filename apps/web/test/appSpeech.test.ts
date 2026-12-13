import { afterEach, describe, expect, it, vi } from 'vitest'
import { appLanguage, appResults, createAppRecognition, FINAL_WAIT_MS, STOP_CALL_MS, type SpeechPlugin } from '../src/lib/appSpeech.ts'
import { readResults } from '../src/lib/voice.ts'

type Listener = (data: never) => void

function fakePlugin(options: { available?: boolean; permission?: string; afterRequest?: string } = {}) {
  const listeners = new Map<string, Set<Listener>>()
  const calls: string[] = []
  let permission = options.permission ?? 'granted'
  const plugin: SpeechPlugin = {
    available: async () => ({ available: options.available ?? true }),
    checkPermissions: async () => ({ speechRecognition: permission }),
    requestPermissions: async () => {
      calls.push('request')
      permission = options.afterRequest ?? permission
      return { speechRecognition: permission }
    },
    start: async (o) => void calls.push(`start ${o.language}`),
    // Like the plugin: stop() reports "stopped" itself, before it answers.
    stop: async () => {
      calls.push('stop')
      emit('listeningState', { status: 'stopped' })
    },
    addListener: (async (event: string, listener: Listener) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return { remove: async () => void listeners.get(event)?.delete(listener) }
    }) as SpeechPlugin['addListener'],
  }
  function emit(event: string, data: unknown) {
    for (const l of [...(listeners.get(event) ?? [])]) (l as (d: unknown) => void)(data)
  }
  return { plugin, calls, emit, listeners }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

function recognition(fake: ReturnType<typeof fakePlugin>, Recognition = createAppRecognition(async () => ({ SpeechRecognition: fake.plugin }))) {
  const r = new Recognition()
  const heard: string[] = []
  const errors: string[] = []
  let ended = 0
  r.onresult = (e) => void heard.push(readResults(e.results).interim)
  r.onerror = (e) => void errors.push(e.error)
  r.onend = () => void ended++
  return { r, heard, errors, ended: () => ended }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('live text in the iPhone app', () => {
  it('listens in an English Apple knows, else US English', () => {
    expect(appLanguage('en-GB')).toBe('en-GB')
    expect(appLanguage('en-NL')).toBe('en-US')
    expect(appLanguage('')).toBe('en-US')
  })

  it('reports words as still being heard, so a stretch keeps them when it ends', () => {
    expect(readResults(appResults('buy milk'))).toEqual({ finals: '', interim: 'buy milk' })
  })

  it('passes on the words heard and ends when the iPhone stops listening', async () => {
    const fake = fakePlugin()
    const t = recognition(fake)
    t.r.lang = 'en-GB'
    t.r.start()
    await settle()
    expect(fake.calls).toEqual(['start en-GB'])
    fake.emit('partialResults', { matches: ['call'] })
    fake.emit('partialResults', { matches: ['call the bank'] })
    expect(t.heard).toEqual(['call', 'call the bank'])
    fake.emit('listeningState', { status: 'stopped' })
    expect(t.ended()).toBe(1)
    // Late words after the end are ignored, and it ends only once.
    fake.emit('partialResults', { matches: ['late'] })
    fake.emit('listeningState', { status: 'stopped' })
    expect(t.heard).toHaveLength(2)
    expect(t.ended()).toBe(1)
  })

  it('stops when asked, and still takes the last words that come after', async () => {
    const fake = fakePlugin()
    const t = recognition(fake)
    t.r.start()
    await settle()
    fake.emit('partialResults', { matches: ['call the'] })
    t.r.stop()
    await settle()
    expect(fake.calls).toContain('stop')
    // stop()'s own "stopped" is not the end: the recognizer's last answer is still to come.
    expect(t.ended()).toBe(0)
    fake.emit('partialResults', { matches: ['Call the bank.'] })
    fake.emit('listeningState', { status: 'stopped' })
    expect(t.heard).toEqual(['call the', 'Call the bank.'])
    expect(t.ended()).toBe(1)
  })

  it('ends anyway when the last answer never comes', async () => {
    vi.useFakeTimers()
    const fake = fakePlugin()
    const t = recognition(fake)
    t.r.start()
    await vi.advanceTimersByTimeAsync(0)
    t.r.stop()
    await vi.advanceTimersByTimeAsync(FINAL_WAIT_MS - 100)
    expect(t.ended()).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(t.ended()).toBe(1)
  })

  it('starts a second take only once the first has finished, so they never share the engine', async () => {
    const fake = fakePlugin()
    const Recognition = createAppRecognition(async () => ({ SpeechRecognition: fake.plugin }))
    const first = recognition(fake, Recognition)
    first.r.start()
    await settle()
    first.r.stop()
    await settle()
    const second = recognition(fake, Recognition)
    second.r.start()
    await settle()
    expect(fake.calls).toEqual(['start en-US', 'stop'])
    // The first take's last answer arrives: it ends, and only then does the second start.
    fake.emit('partialResults', { matches: ['first take'] })
    fake.emit('listeningState', { status: 'stopped' })
    await settle()
    expect(first.ended()).toBe(1)
    expect(fake.calls).toEqual(['start en-US', 'stop', 'start en-US'])
    fake.emit('partialResults', { matches: ['second take'] })
    expect(first.heard).toEqual(['first take'])
    expect(second.heard).toEqual(['second take'])
    expect(second.ended()).toBe(0)
  })

  it('asks for permission once, and says so when it is refused', async () => {
    const asked = fakePlugin({ permission: 'prompt', afterRequest: 'granted' })
    const a = recognition(asked)
    a.r.start()
    await settle()
    expect(asked.calls).toEqual(['request', 'start en-US'])

    const refused = fakePlugin({ permission: 'prompt', afterRequest: 'denied' })
    const b = recognition(refused)
    b.r.start()
    await settle()
    expect(b.errors).toEqual(['not-allowed'])
    expect(b.ended()).toBe(1)
    expect(refused.calls).toEqual(['request'])
  })

  it('says when the iPhone has no speech recognition', async () => {
    const t = recognition(fakePlugin({ available: false }))
    t.r.start()
    await settle()
    expect(t.errors).toEqual(['service-not-allowed'])
    expect(t.ended()).toBe(1)
  })

  it('still finishes when a native stop() call never resolves', async () => {
    vi.useFakeTimers()
    const fake = fakePlugin()
    fake.plugin.stop = () => new Promise<void>(() => {})
    const t = recognition(fake)
    t.r.start()
    await vi.advanceTimersByTimeAsync(0)
    t.r.stop()
    await vi.advanceTimersByTimeAsync(STOP_CALL_MS + FINAL_WAIT_MS + 50)
    expect(t.ended()).toBe(1)
  })
})
