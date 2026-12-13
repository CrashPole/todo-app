import assert from 'node:assert/strict'
import { ProcessError } from '../errors.ts'
import {
  audioTypes,
  buildTranscribeRequest,
  createGeminiTranscriber,
  MAX_AUDIO_BYTES,
  ownAudioPath,
  readTranscript,
} from '../transcribe.ts'
import { CAPTURE_ID, capture, USER_ID } from './fakes.ts'

const PATH = `${USER_ID}/0b8f0c1e-1111-4222-8333-944455556666.m4a`
const voice = (extra = {}) => capture({ source: 'voice', raw_text: '', audio_path: PATH, ...extra })
const answer = (text: string) => ({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text }] } }] })

function setup(responses: Response[], bytes = new Uint8Array([1, 2, 3])) {
  const calls: { mime: string }[] = []
  const saved: [string, string][] = []
  const fetchImpl = ((_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    calls.push({ mime: body.contents[0].parts[0].inlineData.mimeType })
    return Promise.resolve(responses.shift() ?? new Response('{}', { status: 500 }))
  }) as typeof fetch
  const transcribe = createGeminiTranscriber(
    { apiKey: 'test', model: 'gemini-3.8-flash', fetchImpl },
    { userId: USER_ID, loadAudio: () => Promise.resolve(bytes), saveTranscript: (id, text) => Promise.resolve(void saved.push([id, text])) },
  )
  return { transcribe, calls, saved }
}

Deno.test('a recording without words is written out, and the words are kept on the dump', async () => {
  const { transcribe, calls, saved } = setup([Response.json(answer(' Call mum tonight and buy milk. '))])
  assert.equal(await transcribe(voice()), 'Call mum tonight and buy milk.')
  assert.deepEqual(calls, [{ mime: 'audio/mp4' }])
  assert.deepEqual(saved, [[CAPTURE_ID, 'Call mum tonight and buy milk.']])
})

Deno.test('when Gemini turns the audio type down, the same file goes as video', async () => {
  const { transcribe, calls } = setup([new Response('{"error":{}}', { status: 400 }), Response.json(answer('Book the dentist'))])
  assert.equal(await transcribe(voice({ audio_path: `${USER_ID}/abc.webm` })), 'Book the dentist')
  assert.deepEqual(calls.map((c) => c.mime), ['audio/webm', 'video/webm'])
})

Deno.test("a recording outside the user's folder, too big, or silent is refused plainly", async () => {
  const other = setup([])
  await assert.rejects(other.transcribe(voice({ audio_path: '00000000-0000-4000-8000-000000000999/x.m4a' })), ProcessError)
  assert.equal(other.calls.length, 0)
  const big = setup([], new Uint8Array(MAX_AUDIO_BYTES + 1))
  await assert.rejects(big.transcribe(voice()), /too long/)
  const silent = setup([Response.json(answer('   '))])
  await assert.rejects(silent.transcribe(voice()), /No words/)
  assert.equal(silent.saved.length, 0)
})

Deno.test('a Gemini failure says the recording is kept', async () => {
  const { transcribe } = setup([new Response('{}', { status: 503 })])
  await assert.rejects(transcribe(voice()), (e: unknown) => e instanceof ProcessError && e.code === 'sorter_failed')
})

Deno.test('the request, the types and the answer', () => {
  assert.deepEqual(audioTypes('u/x.m4a'), ['audio/mp4', 'video/mp4'])
  assert.deepEqual(audioTypes('u/x.ogg'), ['audio/ogg'])
  assert.deepEqual(audioTypes('u/x.weird'), ['audio/webm', 'video/webm'])
  assert.equal(ownAudioPath(PATH, USER_ID), true)
  assert.equal(ownAudioPath(`${USER_ID}/../x.m4a`, USER_ID), false)
  const req = buildTranscribeRequest('audio/mp4', 'AAA', 'gemini-3.8-flash') as {
    generationConfig: { thinkingConfig?: unknown }
  }
  assert.deepEqual(req.generationConfig.thinkingConfig, { thinkingLevel: 'LOW' })
  assert.equal(readTranscript(answer('Hello')), 'Hello')
  assert.equal(readTranscript(null), '')
})
