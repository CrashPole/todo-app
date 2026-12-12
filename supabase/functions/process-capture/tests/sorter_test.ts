import assert from 'node:assert/strict'
import { CONTRACT } from '../contract.ts'
import { ProcessError } from '../errors.ts'
import { buildGeminiRequest, createGeminiSorter, DEFAULT_GEMINI_MODEL, geminiThinkingLevel, readGeminiResponse } from '../gemini.ts'
import { processCapture } from '../pipeline.ts'
import { createSorter, DEFAULT_CLAUDE_MODEL, parseProvider, resolveSorterConfig } from '../sorter.ts'
import { CAPTURE_ID, CATEGORIES, capture, FakeStore, sequentialIds, sorterOutput, toWire } from './fakes.ts'

const envOf = (values: Record<string, string | undefined>) => (name: string) => values[name]

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

Deno.test('resolveSorterConfig picks Gemini when GEMINI_API_KEY is set, otherwise Claude', () => {
  const both = resolveSorterConfig(envOf({ GEMINI_API_KEY: 'gem-1', ANTHROPIC_API_KEY: 'ant-1' }))
  assert.deepEqual(both, {
    provider: 'gemini',
    apiKey: 'gem-1',
    model: DEFAULT_GEMINI_MODEL,
    effort: undefined,
    deadlineMs: undefined,
  })

  const claudeOnly = resolveSorterConfig(envOf({ ANTHROPIC_API_KEY: 'ant-1' }))
  assert.deepEqual(claudeOnly, {
    provider: 'claude',
    apiKey: 'ant-1',
    model: DEFAULT_CLAUDE_MODEL,
    effort: undefined,
    deadlineMs: undefined,
  })
})

Deno.test('SORTER_PROVIDER selects the provider and never falls back from Gemini to Claude', () => {
  const forcedClaude = resolveSorterConfig(
    envOf({ SORTER_PROVIDER: 'claude', GEMINI_API_KEY: 'gem-1', ANTHROPIC_API_KEY: 'ant-1', SORTER_MODEL: 'claude-custom' }),
  )
  assert.equal(forcedClaude.provider, 'claude')
  assert.equal(forcedClaude.model, 'claude-custom')

  // Gemini selected explicitly, Anthropic key present, Gemini key missing -> must fail, not fall back.
  assert.throws(
    () => resolveSorterConfig(envOf({ SORTER_PROVIDER: 'gemini', ANTHROPIC_API_KEY: 'ant-1' })),
    (e: unknown) => {
      assert.ok(e instanceof ProcessError)
      assert.equal(e.code, 'internal')
      assert.match(e.message, /GEMINI_API_KEY is missing/)
      return true
    },
  )

  assert.throws(
    () => resolveSorterConfig(envOf({ SORTER_PROVIDER: 'openai', GEMINI_API_KEY: 'gem-1' })),
    (e: unknown) => {
      assert.ok(e instanceof ProcessError)
      assert.match(e.message, /Unknown SORTER_PROVIDER "openai"/)
      return true
    },
  )
})

Deno.test('SORTER_MODEL, SORTER_EFFORT and SORTER_DEADLINE_MS are honoured', () => {
  const config = resolveSorterConfig(
    envOf({
      GEMINI_API_KEY: 'gem-1',
      SORTER_MODEL: 'gemini-3.8-flash-custom',
      SORTER_EFFORT: 'high',
      SORTER_DEADLINE_MS: '90000',
    }),
  )
  assert.equal(config.provider, 'gemini')
  assert.equal(config.model, 'gemini-3.8-flash-custom')
  assert.equal(config.effort, 'high')
  assert.equal(config.deadlineMs, 90_000)
  assert.equal(parseProvider(' GEMINI '), 'gemini')
  assert.equal(parseProvider('unknown'), undefined)
})

Deno.test('buildGeminiRequest sends systemInstruction, responseJsonSchema and supported thinkingLevel', () => {
  assert.equal(geminiThinkingLevel('low'), 'LOW')
  assert.equal(geminiThinkingLevel('medium'), 'MEDIUM')
  assert.equal(geminiThinkingLevel('high'), 'HIGH')
  assert.equal(geminiThinkingLevel('max'), 'HIGH')

  const body = buildGeminiRequest(
    { system: 'system prompt', user: 'user dump' },
    CONTRACT,
    DEFAULT_GEMINI_MODEL,
    'high',
  )
  assert.deepEqual(body.systemInstruction, { parts: [{ text: 'system prompt' }] })
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'user dump' }] }])
  const cfg = body.generationConfig as Record<string, unknown>
  assert.equal(cfg.responseMimeType, 'application/json')
  assert.deepEqual(cfg.responseJsonSchema, CONTRACT.outputSchema)
  assert.deepEqual(cfg.thinkingConfig, { thinkingLevel: 'HIGH' })
})

Deno.test('createGeminiSorter calls Gemini REST API with header auth and parses wire output', async () => {
  const expected = sorterOutput()
  const calls: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = []
  const fetchImpl: typeof fetch = (input, init) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    })
    return Promise.resolve(
      jsonResponse({
        modelVersion: 'gemini-3.8-flash-001',
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                { thought: true, text: 'let me think about this dump...' },
                { text: JSON.stringify(toWire(expected)) },
              ],
            },
          },
        ],
        usageMetadata: {
          promptTokenCount: 1200,
          candidatesTokenCount: 350,
          thoughtsTokenCount: 410,
          cachedContentTokenCount: 800,
          totalTokenCount: 1960,
          extraFieldNotLogged: 'secret',
        },
      }),
    )
  }

  const sort = createSorter({
    provider: 'gemini',
    apiKey: 'secret-gem-key',
    model: DEFAULT_GEMINI_MODEL,
    contract: CONTRACT,
    fetchImpl,
  })
  const result = await sort({ system: 'sys', user: 'usr' })

  assert.equal(calls.length, 1)
  assert.equal(
    calls[0].url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
  )
  assert.ok(!calls[0].url.includes('secret-gem-key'), 'API key goes in header, never URL')
  assert.equal(calls[0].headers.get('x-goog-api-key'), 'secret-gem-key')
  assert.deepEqual(result.output, expected)
  assert.equal(result.model, 'gemini-3.8-flash-001')
  assert.deepEqual(result.usage, {
    promptTokenCount: 1200,
    candidatesTokenCount: 350,
    thoughtsTokenCount: 410,
    cachedContentTokenCount: 800,
    totalTokenCount: 1960,
  })
})

Deno.test('readGeminiResponse turns safety blocks and MAX_TOKENS into readable errors', () => {
  assert.throws(
    () => readGeminiResponse({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }, CONTRACT),
    /declined to sort this dump \(safety: PROHIBITED_CONTENT\)/,
  )
  assert.throws(
    () => readGeminiResponse({ candidates: [{ finishReason: 'SAFETY', content: { parts: [] } }] }, CONTRACT),
    /declined to sort this dump \(safety: SAFETY\)/,
  )
  assert.throws(
    () =>
      readGeminiResponse(
        { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"summary":"cut' }] } }] },
        CONTRACT,
      ),
    /too long to sort in one go\. Your dump is saved: split the list into a few smaller dumps/,
  )
  assert.throws(
    () => readGeminiResponse({ candidates: [] }, CONTRACT),
    /didn't return an answer/,
  )
})

Deno.test('Gemini HTTP and network failures become plain-English sorter errors', async () => {
  const callWith = (impl: typeof fetch) =>
    createGeminiSorter({ contract: CONTRACT, apiKey: 'k', retryDelaysMs: [], fetchImpl: impl })({ system: 's', user: 'u' })

  await assert.rejects(
    callWith(() =>
      Promise.resolve(jsonResponse({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } }, 429)),
    ),
    /rate limit or allowance has been reached\. Your dump is saved and can be sorted later/,
  )
  await assert.rejects(
    callWith(() =>
      Promise.resolve(jsonResponse({ error: { status: 'PERMISSION_DENIED', message: 'Budget cap reached' } }, 403)),
    ),
    /spending limit or allowance has been reached/,
  )
  await assert.rejects(
    callWith(() =>
      Promise.resolve(jsonResponse({ error: { status: 'PERMISSION_DENIED', message: 'API key not valid' } }, 403)),
    ),
    /Gemini API key is missing or not valid/,
  )
  await assert.rejects(
    callWith(() => Promise.resolve(jsonResponse({ error: { message: 'Unavailable' } }, 503))),
    /Gemini is overloaded or having trouble/,
  )
  await assert.rejects(
    callWith(() => Promise.reject(new TypeError('network down'))),
    /Couldn't reach Gemini\. Your dump is saved/,
  )
  await assert.rejects(
    callWith(() => Promise.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))),
    /Sorting took too long/,
  )
})

Deno.test('pipeline with Gemini logs ids/model/usage only and leaves dump saved on 429', async () => {
  const secretText = 'private bank PIN 9999 call mum tonight'
  const store = new FakeStore({
    capture: capture({ raw_text: secretText }),
    categories: CATEGORIES,
  })
  const logs: Array<{ message: string; extra?: Record<string, unknown> }> = []
  const okSort = createGeminiSorter({
    contract: CONTRACT,
    apiKey: 'k',
    fetchImpl: () =>
      Promise.resolve(
        jsonResponse({
          modelVersion: 'gemini-3.8-flash',
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(toWire(sorterOutput())) }] } }],
          usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 120, totalTokenCount: 620 },
        }),
      ),
  })

  const result = await processCapture(
    {
      store,
      sort: okSort,
      contract: CONTRACT,
      dailyLimit: 20,
      newId: sequentialIds('g'),
      log: (message, extra) => logs.push({ message, extra }),
    },
    CAPTURE_ID,
  )
  assert.equal(result.status, 'done')
  assert.equal(result.items.length, 2)
  assert.ok(!JSON.stringify(logs).includes(secretText), 'dump text is never logged')
  const sortedLog = logs.find((l) => l.message === 'sorted')
  assert.deepEqual(sortedLog?.extra, {
    capture_id: CAPTURE_ID,
    model: 'gemini-3.8-flash',
    usage: { promptTokenCount: 500, candidatesTokenCount: 120, totalTokenCount: 620 },
  })

  // When Gemini hits its allowance, the capture stays saved with a readable error (no fallback).
  const store2 = new FakeStore({ capture: capture(), categories: CATEGORIES })
  const exhaustedSort = createGeminiSorter({
    contract: CONTRACT,
    apiKey: 'k',
    fetchImpl: () =>
      Promise.resolve(jsonResponse({ error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota' } }, 429)),
  })
  await assert.rejects(
    processCapture({ store: store2, sort: exhaustedSort, contract: CONTRACT, dailyLimit: 20 }, CAPTURE_ID),
    /allowance has been reached/,
  )
  const failed = store2.captures.get(CAPTURE_ID)!
  assert.equal(failed.status, 'failed')
  assert.match(failed.error!, /Your dump is saved and can be sorted later/)
})

/** Answers each call with the next response (or error); the last one repeats. */
function scripted(...answers: Array<Response | Error | (() => Response)>) {
  let calls = 0
  const fetchImpl: typeof fetch = () => {
    const answer = answers[Math.min(calls, answers.length - 1)]
    calls++
    if (answer instanceof Error) return Promise.reject(answer)
    return Promise.resolve(typeof answer === 'function' ? answer() : answer)
  }
  const sort = createGeminiSorter({ contract: CONTRACT, apiKey: 'k', retryDelaysMs: [0, 0], fetchImpl })
  return { run: () => sort({ system: 's', user: 'u' }), calls: () => calls }
}

const busy = () => jsonResponse({ error: { status: 'UNAVAILABLE', message: 'Overloaded' } }, 503)
const sorted = () =>
  jsonResponse({
    candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(toWire(sorterOutput())) }] } }],
  })

Deno.test('Gemini is tried again when it is briefly busy or unreachable', async () => {
  const afterBusy = scripted(busy, sorted)
  assert.deepEqual((await afterBusy.run()).output, sorterOutput())
  assert.equal(afterBusy.calls(), 2)

  const afterDrop = scripted(new TypeError('connection reset'), busy, sorted)
  assert.deepEqual((await afterDrop.run()).output, sorterOutput())
  assert.equal(afterDrop.calls(), 3)
})

Deno.test('Gemini retries stop after two, and never repeat a limit, a bad request or a timeout', async () => {
  const stillBusy = scripted(busy)
  await assert.rejects(stillBusy.run(), /Gemini is overloaded or having trouble/)
  assert.equal(stillBusy.calls(), 3)

  const stillDown = scripted(new TypeError('connection reset'))
  await assert.rejects(stillDown.run(), /Couldn't reach Gemini/)
  assert.equal(stillDown.calls(), 3)

  for (const status of [400, 403, 404, 429]) {
    const refused = scripted(() => jsonResponse({ error: { message: 'no' } }, status))
    await assert.rejects(refused.run(), ProcessError)
    assert.equal(refused.calls(), 1, `status ${status}`)
  }

  const slow = scripted(new DOMException('Signal timed out.', 'TimeoutError'))
  await assert.rejects(slow.run(), /took too long/)
  assert.equal(slow.calls(), 1)
})
