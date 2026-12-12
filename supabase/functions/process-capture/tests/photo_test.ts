import assert from 'node:assert/strict'
import type Anthropic from '@anthropic-ai/sdk'
import { CONTRACT, photoOutputSchema } from '../contract.ts'
import { ProcessError } from '../errors.ts'
import { buildGeminiRequest, createGeminiSorter } from '../gemini.ts'
import { checkPhotoPaths, imageType, loadPhotos, PHOTO_LIMITS, type SortImage, toBase64 } from '../photos.ts'
import { type Deps, processCapture, type SortRequest } from '../pipeline.ts'
import { buildSystemPrompt } from '../prompt.ts'
import { parseSorterOutput } from '../result.ts'
import { createClaudeSorter } from '../sorter.ts'
import type { SorterOutput } from '../types.ts'
import { CAPTURE_ID, CATEGORIES, capture, FakeStore, sequentialIds, sorterOutput, toWire, USER_ID } from './fakes.ts'

// Tiny stand-ins for real photos: the first bytes are what decides the type.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9])
const WEBP = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')
const NOT_AN_IMAGE = new TextEncoder().encode('<html>hello</html>')

const path = (n: number, user = USER_ID) => `${user}/${CAPTURE_ID}-${n}.jpg`

function photoCapture(paths: string[], extra = {}) {
  return capture({ source: 'photo', raw_text: null, image_paths: paths, ...extra })
}

function photoStore(paths: string[], files: Uint8Array[] = paths.map(() => JPEG), extra = {}) {
  const store = new FakeStore({ capture: photoCapture(paths, extra), categories: CATEGORIES })
  paths.forEach((p, i) => store.photos.set(p, files[i]))
  return store
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** A Gemini that answers with `output` and records what it was sent. */
function fakeGemini(output: SorterOutput) {
  const bodies: Record<string, unknown>[] = []
  const sort = createGeminiSorter({
    contract: CONTRACT,
    apiKey: 'k',
    retryDelaysMs: [],
    fetchImpl: (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)))
      return Promise.resolve(
        jsonResponse({
          modelVersion: 'gemini-3.8-flash',
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(toWire(output)) }] } }],
          usageMetadata: { promptTokenCount: 2100, candidatesTokenCount: 300, totalTokenCount: 2400 },
        }),
      )
    },
  })
  return { sort, bodies }
}

function deps(store: FakeStore, sort: Deps['sort'], log?: Deps['log']): Deps {
  return {
    store,
    sort,
    contract: CONTRACT,
    dailyLimit: 20,
    timeZone: 'Europe/London',
    newId: sequentialIds('p'),
    now: () => new Date('2026-12-09T08:16:00.000Z'),
    log,
  }
}

const PAGE = '[x] Call the plumber\nBuy bin bags\n  -> black ones\nDentist Fri'

function readOutput(extra: Partial<SorterOutput> = {}): SorterOutput {
  return sorterOutput({ transcript: PAGE, summary: 'Your list has a few errands.', ...extra })
}

const rejectsWith = async (promise: Promise<unknown>, code: string, status: number, message?: RegExp) => {
  await assert.rejects(promise, (e: unknown) => {
    assert.ok(e instanceof ProcessError, String(e))
    assert.equal(e.code, code)
    assert.equal(e.httpStatus, status)
    if (message) assert.match(e.message, message)
    return true
  })
}

Deno.test('a two-photo dump is sent to Gemini as inline images, in order, and the reading is saved', async () => {
  const paths = [path(1), path(2)]
  const store = photoStore(paths, [JPEG, PNG])
  const { sort, bodies } = fakeGemini(readOutput())
  const logs: Array<{ message: string; extra?: Record<string, unknown> }> = []

  const result = await processCapture(deps(store, sort, (message, extra) => logs.push({ message, extra })), CAPTURE_ID)

  assert.equal(result.status, 'done')
  assert.equal(result.items.length, 2)
  assert.deepEqual(store.photosLoaded, paths)
  // One sort for the whole dump, however many pages.
  assert.equal(store.sortsToday, 1)

  assert.equal(bodies.length, 1)
  const contents = bodies[0].contents as Array<{ parts: Array<Record<string, unknown>> }>
  const parts = contents[0].parts
  assert.equal(parts.length, 3)
  assert.deepEqual(parts[0], { inlineData: { mimeType: 'image/jpeg', data: toBase64(JPEG) } })
  assert.deepEqual(parts[1], { inlineData: { mimeType: 'image/png', data: toBase64(PNG) } })
  const text = parts[2].text as string
  assert.match(text, /<dump source="photo">/)
  assert.match(text, /2 photos, in page order/)
  assert.match(text, /First write out what the photos say in `transcript`/)
  // The answer's schema asks for the transcript first.
  const schema = (bodies[0].generationConfig as Record<string, unknown>).responseJsonSchema as {
    properties: Record<string, unknown>
    required: string[]
  }
  assert.equal(Object.keys(schema.properties)[0], 'transcript')
  assert.equal(schema.required[0], 'transcript')

  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'done')
  assert.equal(saved.transcript, PAGE)
  assert.equal(saved.summary, 'Your list has a few errands.')

  // Logs carry ids, the image count and token counts only: never the photos or the page.
  const logged = JSON.stringify(logs)
  assert.ok(!logged.includes(toBase64(JPEG)))
  assert.ok(!logged.includes('plumber'))
  assert.deepEqual(logs.find((l) => l.message === 'sorted')?.extra, {
    capture_id: CAPTURE_ID,
    model: 'gemini-3.8-flash',
    usage: { promptTokenCount: 2100, candidatesTokenCount: 300, totalTokenCount: 2400 },
    images: 2,
  })
})

Deno.test('words typed with the photos go along as context, and an old reading is not sorted instead', async () => {
  const store = photoStore([path(1)], [JPEG], {
    raw_text: 'this is the shopping list for Saturday',
    transcript: 'an earlier reading',
    status: 'failed',
  })
  const requests: SortRequest[] = []
  await processCapture(
    deps(store, (request) => {
      requests.push(request)
      return Promise.resolve({ output: readOutput(), model: 'm', usage: {} })
    }),
    CAPTURE_ID,
  )
  assert.equal(requests[0].images?.length, 1)
  assert.match(requests[0].user, /one photo, attached to this message/)
  assert.match(requests[0].user, /They also typed this with the photos:\nthis is the shopping list for Saturday/)
  assert.ok(!requests[0].user.includes('an earlier reading'))
  assert.equal(store.captures.get(CAPTURE_ID)!.transcript, PAGE)
})

Deno.test('a photo with no writing is done with no items and a plain summary', async () => {
  const store = photoStore([path(1)])
  const { sort } = fakeGemini(
    sorterOutput({ transcript: '', summary: "This photo doesn't seem to have any writing on it.", items: [] }),
  )
  const result = await processCapture(deps(store, sort), CAPTURE_ID)
  assert.equal(result.items.length, 0)
  assert.equal(result.summary, "This photo doesn't seem to have any writing on it.")
  const saved = store.captures.get(CAPTURE_ID)!
  assert.equal(saved.status, 'done')
  assert.equal(saved.transcript, null)
})

Deno.test('a photo path outside the owner\'s folder is refused before any sort is used', async () => {
  const other = '00000000-0000-4000-8000-0000000000ff'
  for (const bad of [path(1, other), `${USER_ID}/../${other}/x.jpg`, `${USER_ID}/sub/x.jpg`, 'x.jpg', `/${USER_ID}/x.jpg`]) {
    const store = photoStore([path(1), bad])
    let called = false
    await rejectsWith(
      processCapture(
        deps(store, () => {
          called = true
          throw new Error('should not sort')
        }),
        CAPTURE_ID,
      ),
      'bad_request',
      403,
      /outside your own folder/,
    )
    assert.equal(called, false, bad)
    assert.deepEqual(store.photosLoaded, [], 'nothing is downloaded')
    assert.equal(store.sortsToday, 0)
    assert.equal(store.captures.get(CAPTURE_ID)!.status, 'failed')
  }
})

Deno.test('a dump owned by someone else is never read, whatever its paths say', async () => {
  const other = '00000000-0000-4000-8000-0000000000ff'
  const store = photoStore([path(1, other)], [JPEG], { user_id: other })
  await rejectsWith(processCapture(deps(store, fakeGemini(readOutput()).sort), CAPTURE_ID), 'bad_request', 403)
  assert.deepEqual(store.photosLoaded, [])
})

Deno.test('an unreadable or missing photo fails the dump clearly without using a sort', async () => {
  const notImage = photoStore([path(1), path(2)], [JPEG, NOT_AN_IMAGE])
  await rejectsWith(
    processCapture(deps(notImage, fakeGemini(readOutput()).sort), CAPTURE_ID),
    'bad_request',
    422,
    /Photo 2 of this dump isn't a JPEG, PNG or WebP image/,
  )
  assert.equal(notImage.sortsToday, 0)
  assert.equal(notImage.captures.get(CAPTURE_ID)!.status, 'failed')

  const missing = photoStore([path(1)])
  missing.photos.clear()
  await rejectsWith(
    processCapture(deps(missing, fakeGemini(readOutput()).sort), CAPTURE_ID),
    'internal',
    502,
    /The photo of this dump couldn't be loaded/,
  )
  assert.equal(missing.sortsToday, 0)
  // Failed, so "Try again" reads it once the photo is there.
  assert.equal(missing.captures.get(CAPTURE_ID)!.status, 'failed')
})

Deno.test('photos too large to send together are turned away before the sort', async () => {
  const big = new Uint8Array(Math.ceil(PHOTO_LIMITS.totalBytes / 2) + 1)
  big.set(JPEG)
  const store = photoStore([path(1), path(2)], [big, big])
  await rejectsWith(
    processCapture(deps(store, fakeGemini(readOutput()).sort), CAPTURE_ID),
    'bad_request',
    422,
    /too large to read together/,
  )
  assert.equal(store.sortsToday, 0)
})

Deno.test('Gemini declining a photo leaves the dump failed with a readable error, and never calls Claude', async () => {
  const store = photoStore([path(1)])
  const sort = createGeminiSorter({
    contract: CONTRACT,
    apiKey: 'k',
    retryDelaysMs: [],
    fetchImpl: () => Promise.resolve(jsonResponse({ candidates: [{ finishReason: 'IMAGE_SAFETY' }] })),
  })
  await rejectsWith(processCapture(deps(store, sort), CAPTURE_ID), 'sorter_failed', 502, /IMAGE_SAFETY/)
  assert.equal(store.captures.get(CAPTURE_ID)!.status, 'failed')
})

Deno.test('Claude gets the same photos as image blocks before the text, with the transcript schema', async () => {
  const requests: Record<string, unknown>[] = []
  const output = readOutput()
  const client = {
    beta: {
      messages: {
        stream: (params: Record<string, unknown>) => {
          requests.push(params)
          return {
            finalMessage: () =>
              Promise.resolve({
                model: 'claude-opus-5-5',
                stop_reason: 'end_turn',
                content: [{ type: 'text', text: JSON.stringify(toWire(output)) }],
                usage: { input_tokens: 3000, output_tokens: 400 },
              }),
          }
        },
      },
    },
  } as unknown as Anthropic
  const sort = createClaudeSorter({ contract: CONTRACT, client })
  const images: SortImage[] = [
    { mimeType: 'image/jpeg', data: toBase64(JPEG), bytes: JPEG.length },
    { mimeType: 'image/webp', data: toBase64(WEBP), bytes: WEBP.length },
  ]
  const result = await sort({ system: 's', user: 'read these', images })
  assert.equal(result.output.transcript, PAGE)

  const messages = requests[0].messages as Array<{ content: unknown }>
  assert.deepEqual(messages[0].content, [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: toBase64(JPEG) } },
    { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: toBase64(WEBP) } },
    { type: 'text', text: 'read these' },
  ])
  const format = (requests[0].output_config as { format: { schema: unknown } }).format
  assert.deepEqual(format.schema, photoOutputSchema(CONTRACT))

  // Without photos, nothing changes: plain text and the usual schema.
  await sort({ system: 's', user: 'typed dump' })
  assert.equal((requests[1].messages as Array<{ content: unknown }>)[0].content, 'typed dump')
  assert.deepEqual((requests[1].output_config as { format: { schema: unknown } }).format.schema, CONTRACT.outputSchema)

  // A photo over Claude's per-image limit is refused before anything is sent.
  const huge = { ...images[0], bytes: PHOTO_LIMITS.claudeImageBytes + 1 }
  await assert.rejects(sort({ system: 's', user: 'u', images: [huge] }), /too large for Claude/)
  assert.equal(requests.length, 2)
})

Deno.test('text dumps are sent exactly as before', () => {
  const body = buildGeminiRequest({ system: 's', user: 'u' }, CONTRACT, 'gemini-3.8-flash')
  assert.deepEqual(body.contents, [{ role: 'user', parts: [{ text: 'u' }] }])
  assert.deepEqual((body.generationConfig as Record<string, unknown>).responseJsonSchema, CONTRACT.outputSchema)
  // The usual answer has no transcript.
  assert.equal('transcript' in parseSorterOutput(JSON.stringify(toWire(sorterOutput())), CONTRACT), false)
})

Deno.test('the system prompt carries the rules for reading handwritten pages', () => {
  const system = buildSystemPrompt(CONTRACT)
  assert.match(system, /## Photos of handwritten pages/)
  for (const rule of [/one task per line or bullet/, /strike-through or a crossed box/, /arrow or an indent/, /becomes `due_on`/, /"\[\?\]"/, /no writing/]) {
    assert.match(system, rule)
  }
})

Deno.test('photo checks: types from the bytes, paths in the owner\'s folder, at most four', () => {
  assert.equal(imageType(JPEG), 'image/jpeg')
  assert.equal(imageType(PNG), 'image/png')
  assert.equal(imageType(WEBP), 'image/webp')
  assert.equal(imageType(NOT_AN_IMAGE), null)
  assert.equal(imageType(new Uint8Array()), null)
  assert.equal(toBase64(new TextEncoder().encode('hello')), 'aGVsbG8=')

  checkPhotoPaths([path(1), path(4)], USER_ID)
  assert.throws(() => checkPhotoPaths([1, 2, 3, 4, 5].map((n) => path(n)), USER_ID), /up to 4/)
  assert.throws(() => checkPhotoPaths([`${USER_ID}-evil/x.jpg`], USER_ID), /outside your own folder/)
})

Deno.test('loadPhotos keeps page order and records each photo\'s size', async () => {
  const files = new Map([[path(1), PNG], [path(2), JPEG]])
  const images = await loadPhotos(photoCapture([path(1), path(2)]), USER_ID, (p) => Promise.resolve(files.get(p)!))
  assert.deepEqual(images.map((i) => [i.mimeType, i.bytes]), [['image/png', PNG.length], ['image/jpeg', JPEG.length]])
})
