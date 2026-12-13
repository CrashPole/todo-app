import assert from 'node:assert/strict'
import { bestMatch, fetchPage, nameWords, pageLinks, resolveGrounding, verifyEventLinks, type Fetch } from '../links.ts'

type Reply = { status: number; html?: string; location?: string } | 'dns' | 'timeout'

/** A fake web: each URL answers with a status, a page, a redirect, or a network failure. */
function web(pages: Record<string, Reply>): { fetch: Fetch; asked: string[] } {
  const asked: string[] = []
  const fetch: Fetch = (url) => {
    asked.push(url)
    const reply = pages[url] ?? { status: 404 }
    if (reply === 'dns') return Promise.reject(new TypeError('dns error: failed to lookup address'))
    if (reply === 'timeout') return Promise.reject(new DOMException('Signal timed out.', 'TimeoutError'))
    const headers = reply.location ? { location: reply.location } : undefined
    return Promise.resolve(new Response(reply.html ?? null, { status: reply.status, headers }))
  }
  return { fetch, asked }
}

const page = (title: string, body = '') => `<html><head><title>${title}</title></head><body>${body}</body></html>`

const FERRARI = '75 Years of Ferrari in Belgium – A Love Story'
const MADE_UP = 'https://www.autoworld.be/en/exhibitions/75-years-of-ferrari-in-belgium-a-love-story'
const REAL = 'https://www.autoworld.be/en/agenda/75-years-of-ferrari-in-belgium-a-love-story'
const REDIRECT = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC123'

Deno.test('fetchPage tells ok, broken and unknown pages apart', async () => {
  const { fetch } = web({
    'https://ok.example/events/a': { status: 200, html: page('Jazz night | Ok') },
    'https://ok.example/events/missing': { status: 404 },
    'https://ok.example/events/gone': { status: 410 },
    'https://ok.example/events/soft': { status: 200, html: page('Page not found! • Autoworld') },
    'https://ok.example/events/nl': { status: 200, html: page('Pagina niet gevonden') },
    'https://ok.example/events/moved': { status: 301, location: '/events/a' },
    'https://ok.example/events/home': { status: 302, location: 'https://ok.example/en/' },
    'https://ok.example/en/': { status: 200, html: page('Welcome') },
    'https://ok.example/events/insecure': { status: 302, location: 'http://ok.example/events/a' },
    'https://walled.example/x/y': { status: 403 },
    'https://flagey.example/x/y': { status: 412 },
    'https://busy.example/x/y': { status: 503 },
    'https://nowhere.example/x/y': 'dns',
    'https://slow.example/x/y': 'timeout',
  })
  const state = async (url: string) => (await fetchPage(url, fetch)).state
  assert.equal(await state('https://ok.example/events/a'), 'ok')
  assert.equal(await state('https://ok.example/events/missing'), 'broken')
  assert.equal(await state('https://ok.example/events/gone'), 'broken')
  assert.equal(await state('https://ok.example/events/soft'), 'broken')
  assert.equal(await state('https://ok.example/events/nl'), 'broken')
  assert.equal(await state('https://ok.example/events/moved'), 'ok')
  // A deep link bounced to a language front page was not found.
  assert.equal(await state('https://ok.example/events/home'), 'broken')
  // Redirects must stay on https.
  assert.equal(await state('https://ok.example/events/insecure'), 'unknown')
  // Bot walls, server trouble and slow sites keep their link.
  assert.equal(await state('https://walled.example/x/y'), 'unknown')
  assert.equal(await state('https://flagey.example/x/y'), 'unknown')
  assert.equal(await state('https://busy.example/x/y'), 'unknown')
  assert.equal(await state('https://slow.example/x/y'), 'unknown')
  assert.equal(await state('https://nowhere.example/x/y'), 'broken')
})

Deno.test('resolveGrounding follows Google redirect links to the real pages', async () => {
  const { fetch } = web({
    [REDIRECT]: { status: 302, location: REAL },
    'https://vertexaisearch.cloud.google.com/grounding-api-redirect/none': { status: 200 },
  })
  const urls = await resolveGrounding(
    [REDIRECT, 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/none', 'https://bozar.be/en/calendar/x', 'http://plain.example/'],
    fetch,
  )
  assert.deepEqual(urls, [REAL, 'https://bozar.be/en/calendar/x'])
})

Deno.test('bestMatch picks the address that shares most of the event name', () => {
  assert.deepEqual(nameWords(FERRARI), ['75', 'years', 'ferrari', 'belgium', 'love', 'story'])
  const candidates = [
    'https://www.autoworld.be/en/agenda/porsche-weekend',
    REAL,
    'https://www.autoworld.be/en/agenda/ferrari',
    'https://other.example/75-years-of-ferrari-in-belgium-a-love-story',
  ]
  assert.equal(bestMatch(FERRARI, candidates, 'autoworld.be'), REAL)
  // Too few shared words is no match.
  assert.equal(bestMatch(FERRARI, ['https://www.autoworld.be/en/agenda/ferrari'], 'autoworld.be'), null)
  // Elsewhere only with the host left open.
  assert.equal(bestMatch(FERRARI, [candidates[3]], 'autoworld.be'), null)
  assert.equal(bestMatch(FERRARI, [candidates[3]], null, 3), candidates[3])
})

Deno.test('pageLinks reads absolute https links from a page', () => {
  const html = '<a href="/en/agenda/a-b">x</a><a class="c" href=\'https://x.example/p#top\'>y</a><a href="http://old.example/">z</a><a href="mailto:a@b.c">m</a>'
  assert.deepEqual(pageLinks(html, 'https://site.example/en/'), ['https://site.example/en/agenda/a-b', 'https://x.example/p'])
})

Deno.test('verifyEventLinks repairs a made-up path from the page Google found', async () => {
  const { fetch, asked } = web({
    [MADE_UP]: { status: 404 },
    [REDIRECT]: { status: 302, location: REAL },
    [REAL]: { status: 200, html: page('75 Years of Ferrari in Belgium | Autoworld') },
    'https://bozar.be/en/calendar/ok': { status: 200, html: page('Bozar') },
  })
  const checked = await verifyEventLinks(
    [
      { name: FERRARI, link: MADE_UP },
      { name: 'Retrospective', link: 'https://bozar.be/en/calendar/ok' },
    ],
    [REDIRECT],
    fetch,
  )
  assert.deepEqual(
    checked.map((c) => [c.link, c.changed]),
    [
      [REAL, true],
      ['https://bozar.be/en/calendar/ok', false],
    ],
  )
  // Google's redirect is only followed once, and only because a link was broken.
  assert.equal(asked.filter((u) => u === REDIRECT).length, 1)
})

Deno.test('verifyEventLinks falls back to the site, then drops the event', async () => {
  const { fetch, asked } = web({
    'https://www.abconcerts.be/en/agenda/braindance-celebrates-5-years': { status: 404 },
    'https://www.abconcerts.be/': {
      status: 200,
      html: page('AB', '<a href="/en/agenda/braindance-celebrates-5-years-of-partying/a10KQ1">Braindance</a>'),
    },
    'https://www.abconcerts.be/en/agenda/braindance-celebrates-5-years-of-partying/a10KQ1': { status: 200, html: page('Braindance') },
    'https://wiels.org/en/exhibitions/ali-cherri': { status: 404 },
    'https://wiels.org/': { status: 200, html: page('Wiels', '<a href="/en/visit">Visit</a>') },
    'https://gone.example/events/x': { status: 404 },
    'https://gone.example/': 'dns',
    'https://walled.example/events/x': { status: 403 },
  })
  const checked = await verifyEventLinks(
    [
      { name: 'Braindance celebrates 5 years of partying', link: 'https://www.abconcerts.be/en/agenda/braindance-celebrates-5-years' },
      { name: 'Ali Cherri', link: 'https://wiels.org/en/exhibitions/ali-cherri' },
      { name: 'Made up', link: 'https://gone.example/events/x' },
      { name: 'Walled', link: 'https://walled.example/events/x' },
    ],
    [],
    fetch,
  )
  assert.deepEqual(
    checked.map((c) => c.link),
    [
      'https://www.abconcerts.be/en/agenda/braindance-celebrates-5-years-of-partying/a10KQ1',
      'https://wiels.org/',
      null,
      'https://walled.example/events/x',
    ],
  )
  // No grounding links means nothing is resolved.
  assert.ok(!asked.some((u) => u.includes('vertexaisearch')))
})

Deno.test('verifyEventLinks keeps the link when a check runs out of time', async () => {
  const fetch: Fetch = () => new Promise(() => {})
  const checked = await verifyEventLinks([{ name: 'Slow', link: 'https://slow.example/a/b' }], [], fetch, { budgetMs: 20 })
  assert.deepEqual(checked.map((c) => [c.link, c.changed]), [['https://slow.example/a/b', false]])
})
