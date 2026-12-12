import assert from 'node:assert/strict'
import { DIMENSIONS } from '../../_shared/embedding/embed.ts'
import {
  answered,
  arxivUrl,
  type Attempt,
  cosine,
  daysBefore,
  decodeEntities,
  dedupe,
  EMBED_BUDGET_MS,
  EMBED_CHARS,
  EMBED_MAX,
  paperText,
  type PickLog,
  type Fetch,
  invertedAbstract,
  keyWords,
  localDate,
  openAlexUrl,
  type Paper,
  type PaperPick,
  type PaperStore,
  parseArxiv,
  parseInterests,
  parseOpenAlex,
  type PastFeedback,
  pickToday,
  plain,
  prerank,
  refusalReason,
  retryable,
  retryDelay,
  RETRY_MAX_MS,
  RETRY_MS,
  score,
  searchPapers,
  USER_AGENT,
  webUrl,
  WIDE_WINDOW_DAYS,
  WINDOW_DAYS,
} from '../papers.ts'
import { readVector } from '../store.ts'

const TODAY = '2026-12-12'
// Midday in Amsterdam on the 12th.
const NOW = new Date('2026-12-12T12:00:00Z')

function work(n: number, extra: Record<string, unknown> = {}) {
  return {
    id: `https://openalex.org/W${n}`,
    doi: `https://doi.org/10.1000/paper.${n}`,
    display_name: `Paper ${n} about soil carbon`,
    publication_date: '2026-12-01',
    authorships: [{ author: { display_name: 'Ada Lovelace' } }, { author: { display_name: 'Alan Turing' } }],
    primary_location: { landing_page_url: `https://journal.example/${n}`, source: { display_name: 'Soil Letters' } },
    open_access: { is_oa: false, oa_url: null },
    abstract_inverted_index: { Soil: [0], holds: [1], carbon: [2] },
    ...extra,
  }
}

const ATOM = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <title>ArXiv Query</title>
  <entry>
    <id>http://arxiv.org/abs/2612.01234v2</id>
    <published>2026-12-10T18:00:00Z</published>
    <title>Deep  learning for
      soil &amp; carbon</title>
    <summary>  We study &lt;b&gt;soil&lt;/b&gt; carbon with
      neural networks.  </summary>
    <author><name>Grace Hopper</name></author>
    <author><name>Katherine Johnson</name><arxiv:affiliation>NASA</arxiv:affiliation></author>
    <link href="http://arxiv.org/abs/2612.01234v2" rel="alternate" type="text/html"/>
    <arxiv:primary_category xmlns:arxiv="http://arxiv.org/schemas/atom" term="cs.LG" scheme="http://arxiv.org/schemas/atom"/>
  </entry>
  <entry>
    <id>http://arxiv.org/abs/2612.09999v1</id>
    <published>2026-12-11T09:00:00Z</published>
    <title>Published already</title>
    <summary>An abstract.</summary>
    <author><name>Someone</name></author>
    <arxiv:journal_ref>Nature 600 (2026) 1-2</arxiv:journal_ref>
  </entry>
  <entry>
    <id>not an arxiv id</id>
    <title>Broken</title>
  </entry>
</feed>`

// --- Interests ---------------------------------------------------------------------------

Deno.test('interests become search terms: lines, semicolons and short comma lists', () => {
  assert.deepEqual(parseInterests('machine learning, soil carbon; ecology\n\n- Bayesian statistics'), [
    'machine learning',
    'soil carbon',
    'ecology',
    'Bayesian statistics',
  ])
  // A paper title with a comma stays whole.
  assert.deepEqual(parseInterests('Attention is all you need, a study of transformers in modern language models'), [
    'Attention is all you need, a study of transformers in modern language models',
  ])
})

Deno.test('interests drop ORCIDs, quotes, repeats and single letters, and stop at the limit', () => {
  assert.deepEqual(parseInterests('0000-0002-1825-0097\nhttps://orcid.org/0000-0002-1825-009X\n"graph theory"\nGraph Theory\nx'), [
    'graph theory',
  ])
  assert.deepEqual(parseInterests('a1\nb2\nc3\nd4\ne5\nf6'), ['a1', 'b2', 'c3', 'd4'])
  assert.deepEqual(parseInterests('   \n ; ,'), [])
})

// --- Dates -------------------------------------------------------------------------------

Deno.test("the pick's day is the owner's own calendar day", () => {
  const late = new Date('2026-12-12T23:30:00Z')
  assert.equal(localDate(late, 'Europe/Amsterdam'), '2026-12-13')
  assert.equal(localDate(late, 'America/New_York'), '2026-12-12')
  assert.equal(localDate(late, 'Not/AZone'), '2026-12-12')
  assert.equal(daysBefore('2026-03-01', 30), '2026-01-30')
})

// --- Cleaning ----------------------------------------------------------------------------

Deno.test('outside text becomes plain text, and only http(s) links are kept', () => {
  assert.equal(decodeEntities('a &amp; b &lt;i&gt; &#233; &#x2013; &bogus;'), 'a & b <i> é – &bogus;')
  assert.equal(plain('<i>Italic</i>  title\n<script>x</script>', 100), 'Italic title x')
  assert.equal(plain('&lt;img src=x onerror=alert(1)&gt;Hi', 100), 'Hi')
  assert.equal(plain('abcdefghij', 5), 'abcd…')
  assert.equal(plain(42, 10), '')
  assert.equal(webUrl('https://doi.org/10.1/x'), 'https://doi.org/10.1/x')
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x.org/a', '/relative', null, 7]) {
    assert.equal(webUrl(bad), null, String(bad))
  }
})

// --- OpenAlex ----------------------------------------------------------------------------

Deno.test('the OpenAlex request searches one interest in the date window, with no key in the link', () => {
  const url = new URL(openAlexUrl('soil carbon', '2026-11-12', TODAY))
  assert.equal(url.origin + url.pathname, 'https://api.openalex.org/works')
  assert.equal(url.searchParams.get('search'), 'soil carbon')
  assert.equal(url.searchParams.get('filter'), 'from_publication_date:2026-11-12,to_publication_date:2026-12-12,has_abstract:true')
  assert.equal(url.searchParams.has('mailto'), false)
  assert.equal(url.searchParams.has('api_key'), false)
})

Deno.test('OpenAlex abstracts are put back in word order', () => {
  assert.equal(invertedAbstract({ carbon: [2], Soil: [0], holds: [1, 3] }), 'Soil holds carbon holds')
  assert.equal(invertedAbstract(null), '')
  assert.equal(invertedAbstract({ x: [-1, 1.5, 'a'] }), '')
})

Deno.test('OpenAlex works become papers, preferring the open-access link, then the DOI', () => {
  const [closed, open, bare] = parseOpenAlex({
    results: [
      work(1),
      work(2, { open_access: { is_oa: true, oa_url: 'https://repo.example/2.pdf' } }),
      work(3, { doi: null, primary_location: null, open_access: { is_oa: true, oa_url: 'javascript:alert(1)' } }),
      work(4, { display_name: '  ' }),
      work(5, { id: null, doi: null, primary_location: null }),
    ],
  })
  assert.deepEqual(closed, {
    source: 'openalex',
    source_id: 'doi:10.1000/paper.1',
    title: 'Paper 1 about soil carbon',
    authors: ['Ada Lovelace', 'Alan Turing'],
    venue: 'Soil Letters',
    abstract: 'Soil holds carbon',
    url: 'https://doi.org/10.1000/paper.1',
    published_on: '2026-12-01',
    open_access: false,
  })
  assert.equal(open.url, 'https://repo.example/2.pdf')
  assert.equal(open.open_access, true)
  assert.equal(bare.source_id, 'openalex:W3')
  assert.equal(bare.url, 'https://openalex.org/W3')
  assert.equal(bare.venue, null)
  assert.deepEqual(parseOpenAlex({}), [])
  assert.deepEqual(parseOpenAlex(null), [])
})

// --- arXiv -------------------------------------------------------------------------------

Deno.test('an interest is searched by its key words: no short or common words, acronyms kept', () => {
  assert.deepEqual(keyWords('Agentic AI red teaming framework in the military domain'), ['agentic', 'AI', 'red', 'teaming'])
  assert.deepEqual(keyWords('Soil carbon'), ['soil', 'carbon'])
  assert.deepEqual(keyWords('red-teaming of LLMs, using RL'), ['red', 'teaming', 'llms', 'RL'])
  assert.deepEqual(keyWords('Carbon carbon CARBON'), ['carbon'])
  assert.deepEqual(keyWords('a of in'), [])
  assert.deepEqual(keyWords('one two three four five six seven', 3), ['one', 'two', 'three'])
})

Deno.test('the arXiv request asks for the newest papers on any interest, each by all its key words', () => {
  const url = new URL(arxivUrl(['soil carbon', 'graph "theory"', 'a of']) ?? '')
  assert.equal(url.origin + url.pathname, 'https://export.arxiv.org/api/query')
  assert.equal(url.searchParams.get('search_query'), '(all:soil AND all:carbon) OR (all:graph AND all:theory)')
  assert.equal(arxivUrl(['a of', 'in']), null)
  assert.equal(url.searchParams.get('sortBy'), 'submittedDate')
  assert.equal(url.searchParams.get('sortOrder'), 'descending')
})

Deno.test('arXiv entries become open-access papers with clean text and an https link', () => {
  const [first, second, ...rest] = parseArxiv(ATOM)
  assert.equal(rest.length, 0)
  assert.deepEqual(first, {
    source: 'arxiv',
    source_id: 'arxiv:2612.01234',
    title: 'Deep learning for soil & carbon',
    authors: ['Grace Hopper', 'Katherine Johnson'],
    venue: 'arXiv (cs.LG)',
    abstract: 'We study soil carbon with neural networks.',
    url: 'https://arxiv.org/abs/2612.01234',
    published_on: '2026-12-10',
    open_access: true,
  })
  assert.equal(second.venue, 'Nature 600 (2026) 1-2')
  assert.deepEqual(parseArxiv('not xml'), [])
})

// --- Searching ---------------------------------------------------------------------------

/** An answer: a body, an Error to throw, a status code, or a list of these for successive tries. */
type Reply = unknown
function fakeFetch(answers: { openalex?: Reply; arxiv?: Reply }) {
  const calls: string[] = []
  const headers: Record<string, string>[] = []
  const tries = new Map<string, number>()
  const reply = (key: string, a: unknown) => {
    const n = tries.get(key) ?? 0
    tries.set(key, n + 1)
    const answer = Array.isArray(a) ? a[Math.min(n, a.length - 1)] : a
    if (answer instanceof Error) return Promise.reject(answer)
    if (answer instanceof Response) return Promise.resolve(answer.clone())
    if (typeof answer === 'number') return Promise.resolve(new Response('nope', { status: answer }))
    return Promise.resolve(new Response(typeof answer === 'string' ? answer : JSON.stringify(answer ?? { results: [] })))
  }
  const fetcher: Fetch = (url, init) => {
    calls.push(url)
    headers.push({ ...(init?.headers as Record<string, string>) })
    assert.ok(init?.signal, 'every request has a timeout')
    return url.includes('openalex') ? reply(url, answers.openalex) : reply(url, answers.arxiv ?? '<feed></feed>')
  }
  return { fetcher, calls, headers }
}

const noSleep = () => Promise.resolve()
const refusal = (reason: string, status = 429) =>
  new Response(JSON.stringify({ error: 'Too Many Requests', reason }), { status, headers: { 'Retry-After': '2' } })

Deno.test('search asks OpenAlex once per interest and arXiv once, and merges without repeats', async () => {
  const { fetcher, calls, headers } = fakeFetch({ openalex: { results: [work(1), work(2)] }, arxiv: ATOM })
  const { papers, attempts } = await searchPapers(['soil carbon', 'ecology'], TODAY, fetcher)
  assert.equal(calls.filter((c) => c.includes('openalex')).length, 2)
  assert.equal(calls.filter((c) => c.includes('arxiv')).length, 1)
  assert.deepEqual(papers.map((p) => p.source_id), ['doi:10.1000/paper.1', 'doi:10.1000/paper.2', 'arxiv:2612.01234', 'arxiv:2612.09999'])
  assert.deepEqual(attempts, [
    { source: 'openalex', term: 0, outcome: 200, reason: null, tries: 1, found: 2 },
    { source: 'openalex', term: 1, outcome: 200, reason: null, tries: 1, found: 2 },
    { source: 'arxiv', term: null, outcome: 200, reason: null, tries: 1, found: 2 },
  ])
  for (const h of headers) assert.equal(h['User-Agent'], USER_AGENT)
  assert.equal(headers.some((h) => 'Authorization' in h), false, 'no key, no Authorization header')
})

Deno.test('the OpenAlex key goes in a header to OpenAlex only, never in a link or to arXiv', async () => {
  const { fetcher, calls, headers } = fakeFetch({ openalex: { results: [work(1)] }, arxiv: ATOM })
  await searchPapers(['soil carbon'], TODAY, fetcher, { apiKey: 'k3y' })
  calls.forEach((url, i) => {
    assert.equal(url.includes('k3y'), false)
    assert.equal(headers[i].Authorization, url.includes('openalex') ? 'Bearer k3y' : undefined)
  })
})

Deno.test('search never throws: a source that is down is an attempt saying why, and old papers are left out', async () => {
  const old = work(9, { publication_date: '2026-01-01' })
  const half = fakeFetch({ openalex: { results: [work(1), old] }, arxiv: new DOMException('slow', 'TimeoutError') })
  const result = await searchPapers(['soil'], TODAY, half.fetcher, { sleep: noSleep })
  assert.deepEqual(result.papers.map((p) => p.source_id), ['doi:10.1000/paper.1'])
  assert.deepEqual(result.attempts.map((a) => [a.source, a.outcome, a.found]), [['openalex', 200, 2], ['arxiv', 'TimeoutError', 0]])
  const down = fakeFetch({ openalex: 403, arxiv: new Error('offline') })
  const none = await searchPapers(['soil'], TODAY, down.fetcher, { sleep: noSleep })
  assert.deepEqual(none.papers, [])
  assert.deepEqual(none.attempts.map((a) => a.outcome), [403, 'error'])
  assert.equal(none.attempts.some(answered), false)
  const garbled = await searchPapers(['soil'], TODAY, fakeFetch({ openalex: 'not json' }).fetcher)
  assert.equal(garbled.attempts[0].outcome, 'unreadable')
})

Deno.test('a 429 or 5xx is tried once more after a pause; a spent daily budget is not', async () => {
  const waits: number[] = []
  const sleep = (ms: number) => (waits.push(ms), Promise.resolve())
  const flaky = fakeFetch({ openalex: [refusal('requests_per_second'), { results: [work(1)] }], arxiv: [503, ATOM] })
  const { papers, attempts } = await searchPapers(['soil'], TODAY, flaky.fetcher, { sleep })
  assert.equal(papers.length, 3)
  assert.deepEqual(attempts.map((a) => [a.outcome, a.tries]), [[200, 2], [200, 2]])
  assert.deepEqual(waits.sort(), [2000, RETRY_MS].sort())

  const spent = fakeFetch({ openalex: refusal('daily_budget'), arxiv: [500, 500, ATOM] })
  const result = await searchPapers(['soil'], TODAY, spent.fetcher, { sleep: noSleep })
  assert.deepEqual(result.attempts.map((a) => [a.source, a.outcome, a.reason, a.tries]), [
    ['openalex', 429, 'daily_budget', 1],
    ['arxiv', 500, null, 2],
  ])
  assert.equal(spent.calls.length, 3)
})

Deno.test('retry rules: what to retry, how long to wait, and which refusal reasons are kept', () => {
  assert.equal(retryable(429, null), true)
  assert.equal(retryable(429, 'requests_per_second'), true)
  assert.equal(retryable(429, 'daily_budget'), false)
  assert.equal(retryable(503, null), true)
  for (const s of [400, 401, 403, 404]) assert.equal(retryable(s, null), false)
  assert.equal(retryDelay(null), RETRY_MS)
  assert.equal(retryDelay('2'), 2000)
  assert.equal(retryDelay('0'), 0)
  assert.equal(retryDelay('120'), RETRY_MAX_MS)
  assert.equal(retryDelay('Wed, 21 Oct 2026 07:28:00 GMT'), RETRY_MS)
  assert.equal(retryDelay(''), RETRY_MS)
  assert.equal(refusalReason('{"reason":"daily_budget"}'), 'daily_budget')
  assert.equal(refusalReason('{"reason":"<script>"}'), null)
  assert.equal(refusalReason('{"reason":7}'), null)
  assert.equal(refusalReason('nope'), null)
})

Deno.test('the same paper from both sources, or with the same title, is kept once', () => {
  const p = (id: string, title: string): Paper => ({
    source: 'openalex', source_id: id, title, authors: [], venue: null, abstract: null, url: 'https://x.org', published_on: null, open_access: false,
  })
  assert.deepEqual(dedupe([p('a', 'Soil Carbon!'), p('a', 'Other'), p('b', 'soil carbon')]).map((x) => x.source_id), ['a'])
})

// --- Ranking -----------------------------------------------------------------------------

/** A unit vector pointing mostly along `axis`, a little along `side`. */
function unit(axis: number, side = -1, lean = 0): number[] {
  const v = Array.from({ length: DIMENSIONS }, () => 0)
  v[axis] = 1
  if (side >= 0) v[side] = lean
  const n = Math.hypot(...v)
  return v.map((x) => x / n)
}

Deno.test('cosine is 1 for the same direction and 0 for unrelated ones', () => {
  assert.ok(Math.abs(cosine(unit(0), unit(0)) - 1) < 1e-9)
  assert.equal(cosine(unit(0), unit(1)), 0)
  assert.equal(cosine([0, 0], [1, 1]), 0)
})

Deno.test('the score follows the nearest interest, then feedback, then open access', () => {
  const interests = [unit(0), unit(1)]
  const near = score({ open_access: false }, unit(1), interests, [])
  const far = score({ open_access: false }, unit(2), interests, [])
  assert.ok(near > far)
  assert.ok(score({ open_access: true }, unit(2), interests, []) > far)
  const liked: PastFeedback[] = [{ feedback: 'more', embedding: unit(3) }]
  const skipped: PastFeedback[] = [{ feedback: 'skipped', embedding: unit(3) }]
  assert.ok(score({ open_access: false }, unit(3), interests, liked) > score({ open_access: false }, unit(3), interests, []))
  assert.ok(score({ open_access: false }, unit(3), interests, skipped) < score({ open_access: false }, unit(3), interests, []))
})

Deno.test('the cheap first pass keeps the papers sharing the most words with the interests', () => {
  const p = (id: string, title: string, oa = false): Paper => ({
    source: 'arxiv', source_id: id, title, authors: [], venue: null, abstract: null, url: 'https://x.org', published_on: null, open_access: oa,
  })
  const ranked = prerank([p('a', 'Galaxies'), p('b', 'Soil carbon in forests'), p('c', 'Soil moisture'), p('d', 'Stars', true)], ['soil carbon'], 3)
  assert.deepEqual(ranked.map((x) => x.source_id), ['b', 'c', 'd'])
})

Deno.test('vectors from the database are read whether text or a list', () => {
  assert.deepEqual(readVector('[0.5,-1]'), [0.5, -1])
  assert.deepEqual(readVector([1, 2]), [1, 2])
  assert.equal(readVector('nope'), null)
  assert.equal(readVector(['a']), null)
  assert.equal(readVector(null), null)
})

// --- Today's pick ------------------------------------------------------------------------

class FakeStore implements PaperStore {
  picks: (PaperPick & { embedding: number[]; score: number })[] = []
  raced: PaperPick | null = null
  constructor(public interests: string | null, public past: PastFeedback[] = [], public seen: string[] = []) {}
  profile() {
    return Promise.resolve(this.interests === null ? null : { time_zone: 'Europe/Amsterdam', research_interests: this.interests })
  }
  pickFor(date: string) {
    return Promise.resolve(this.picks.find((p) => p.local_date === date) ?? null)
  }
  seenIds() {
    return Promise.resolve(new Set([...this.seen, ...this.picks.map((p) => p.source_id)]))
  }
  feedback() {
    return Promise.resolve(this.past)
  }
  insert(date: string, paper: Paper, embedding: number[], s: number) {
    if (this.raced) {
      this.picks.push({ ...this.raced, embedding, score: s })
      return Promise.resolve(null)
    }
    const pick = { ...paper, id: `pick-${this.picks.length}`, local_date: date, feedback: null, item_id: null, embedding, score: s }
    this.picks.push(pick)
    return Promise.resolve(pick)
  }
}

/** An embedder that points each text along an axis chosen by a word in it. */
function fakeEmbed(axes: Record<string, number>) {
  const texts: string[] = []
  const embed = (text: string) => {
    texts.push(text)
    const hit = Object.entries(axes).find(([word]) => text.toLowerCase().includes(word))
    return Promise.resolve(unit(hit ? hit[1] : 100))
  }
  return { embed, texts }
}

const RESULTS = {
  results: [
    work(1, { display_name: 'Galaxy formation', abstract_inverted_index: { Stars: [0] } }),
    work(2, { display_name: 'Soil carbon storage', abstract_inverted_index: { Soil: [0] } }),
    work(3, { display_name: 'Soil microbes', abstract_inverted_index: { Microbes: [0] } }),
  ],
}

Deno.test('with no interests (or no profile) nothing is searched', async () => {
  for (const interests of [null, '', '  \n ']) {
    const { fetcher, calls } = fakeFetch({})
    const result = await pickToday({ store: new FakeStore(interests), fetcher, embed: fakeEmbed({}).embed, now: NOW })
    assert.deepEqual(result, { status: 'no-interests' })
    assert.equal(calls.length, 0)
  }
})

Deno.test('the first call of the day picks the closest paper and stores it; later calls return it', async () => {
  const store = new FakeStore('soil carbon')
  const { fetcher, calls } = fakeFetch({ openalex: RESULTS })
  const { embed } = fakeEmbed({ 'soil carbon': 0, galaxy: 1, microbes: 2 })
  const result = await pickToday({ store, fetcher, embed, now: NOW })
  assert.equal(result.status, 'ok')
  assert.equal(result.status === 'ok' && result.pick.title, 'Soil carbon storage')
  assert.equal(store.picks.length, 1)
  assert.equal(store.picks[0].local_date, TODAY)
  assert.equal(store.picks[0].embedding.length, DIMENSIONS)

  const again = await pickToday({ store, fetcher, embed, now: NOW })
  assert.equal(again.status === 'ok' && again.pick.id, 'pick-0')
  assert.equal(calls.length, 2, 'the second call searched nothing')
})

Deno.test('"more like this" and skips steer the pick, and a paper is never picked twice', async () => {
  const axes = { 'soil carbon': 0, 'soil carbon storage': 0, galaxy: 1, microbes: 2 }
  // All three are equally far from the interest; the owner asked for more like the microbes one.
  const { embed } = fakeEmbed({ storage: 5, galaxy: 6, microbes: 7, 'soil carbon': 0 })
  const liked = new FakeStore('soil carbon', [{ feedback: 'more', embedding: unit(7) }, { feedback: 'skipped', embedding: unit(5) }])
  const result = await pickToday({ store: liked, fetcher: fakeFetch({ openalex: RESULTS }).fetcher, embed, now: NOW })
  assert.equal(result.status === 'ok' && result.pick.title, 'Soil microbes')

  const seen = new FakeStore('soil carbon', [], ['doi:10.1000/paper.2'])
  const next = await pickToday({ store: seen, fetcher: fakeFetch({ openalex: RESULTS }).fetcher, embed: fakeEmbed(axes).embed, now: NOW })
  assert.notEqual(next.status === 'ok' && next.pick.source_id, 'doi:10.1000/paper.2')
})

Deno.test('only a shortlist is embedded, to stay inside the CPU limit', async () => {
  const many = { results: Array.from({ length: 30 }, (_, i) => work(i + 1, { display_name: `Soil paper number ${i + 1}` })) }
  const { embed, texts } = fakeEmbed({})
  const logs: PickLog[] = []
  await pickToday({ store: new FakeStore('soil carbon'), fetcher: fakeFetch({ openalex: many }).fetcher, embed, now: NOW, log: (e) => logs.push(e) })
  assert.equal(texts.length, EMBED_MAX + 1)
  assert.deepEqual(logs.filter((e) => 'embedded' in e).map((e) => 'embedded' in e && [e.embedded, e.shortlist]), [[EMBED_MAX, EMBED_MAX]])
})

Deno.test('a paper is embedded by its title and the start of its abstract', () => {
  assert.equal(paperText({ title: 'T', abstract: 'a'.repeat(5000) }).length, EMBED_CHARS)
  assert.equal(paperText({ title: 'T', abstract: null }), 'T')
})

Deno.test('embedding stops when its time is spent, and the best paper embedded so far is picked', async () => {
  const many = { results: Array.from({ length: 30 }, (_, i) => work(i + 1, { display_name: `Soil paper number ${i + 1}` })) }
  const { embed, texts } = fakeEmbed({})
  // Each embedding "takes" 400 ms: the interest, then papers until more than the budget has gone.
  let now = 0
  const timed = (text: string) => ((now += 400), embed(text))
  const store = new FakeStore('soil carbon')
  const result = await pickToday({ store, fetcher: fakeFetch({ openalex: many }).fetcher, embed: timed, now: NOW, clock: () => now })
  assert.equal(result.status, 'ok')
  // The interest ends at 400 ms, a paper at 800, another at 1200: past the budget, so it stops.
  assert.equal(EMBED_BUDGET_MS, 1_000)
  assert.equal(texts.length, 3)
  // Even when the interests alone use the budget up, one paper is still embedded and picked.
  let slow = 0
  const slowEmbed = (text: string) => ((slow += EMBED_BUDGET_MS * 2), embed(text))
  const one = await pickToday({ store: new FakeStore('soil carbon'), fetcher: fakeFetch({ openalex: many }).fetcher, embed: slowEmbed, now: NOW, clock: () => slow })
  assert.equal(one.status, 'ok')
})

Deno.test('nothing new in a month looks back six months; still nothing gives none-found and stores nothing', async () => {
  const store = new FakeStore('soil carbon', [], ['doi:10.1000/paper.1', 'doi:10.1000/paper.2', 'doi:10.1000/paper.3'])
  const { fetcher, calls } = fakeFetch({ openalex: RESULTS })
  const logged: [number, Attempt[]][] = []
  const result = await pickToday({ store, fetcher, embed: fakeEmbed({}).embed, now: NOW, log: (e) => 'days' in e && logged.push([e.days, e.attempts]) })
  assert.deepEqual(result, { status: 'none-found' })
  assert.equal(store.picks.length, 0)
  assert.deepEqual(logged.map(([d]) => d), [WINDOW_DAYS, WIDE_WINDOW_DAYS])
  const from = (url: string) => new URL(url).searchParams.get('filter')?.split(',')[0]
  assert.deepEqual(calls.filter((c) => c.includes('openalex')).map(from), [
    'from_publication_date:2026-11-12',
    'from_publication_date:2026-06-15',
  ])
})

Deno.test('a paper from the last six months is picked when the last month has nothing new', async () => {
  const older = { results: [work(4, { display_name: 'Soil carbon in winter', publication_date: '2026-09-01' })] }
  const store = new FakeStore('soil carbon')
  const result = await pickToday({ store, fetcher: fakeFetch({ openalex: older }).fetcher, embed: fakeEmbed({}).embed, now: NOW })
  assert.equal(result.status === 'ok' && result.pick.title, 'Soil carbon in winter')
})

Deno.test('OpenAlex refusing while arXiv answers empty is unreachable, not none-found', async () => {
  const store = new FakeStore('soil carbon; ecology')
  const logged: [number, Attempt[]][] = []
  const fetcher = fakeFetch({ openalex: refusal('daily_budget'), arxiv: '<feed></feed>' }).fetcher
  const result = await pickToday({ store, fetcher, embed: fakeEmbed({}).embed, now: NOW, sleep: noSleep, log: (e) => 'days' in e && logged.push([e.days, e.attempts]) })
  assert.deepEqual(result, { status: 'unreachable' })
  assert.equal(store.picks.length, 0)
  // arXiv answered, so it looked six months back too; every line says why OpenAlex refused.
  assert.equal(logged.length, 2)
  assert.deepEqual(logged[0][1].map((a) => [a.source, a.term, a.outcome, a.reason]), [
    ['openalex', 0, 429, 'daily_budget'],
    ['openalex', 1, 429, 'daily_budget'],
    ['arxiv', null, 200, null],
  ])
  assert.equal(JSON.stringify(logged).includes('soil'), false, 'the logs never hold the interests')
})

Deno.test('every source down is unreachable after one search; arXiv alone still gives a pick', async () => {
  const down = fakeFetch({ openalex: new Error('x'), arxiv: 500 })
  const logged: number[] = []
  const result = await pickToday({ store: new FakeStore('soil carbon'), fetcher: down.fetcher, embed: fakeEmbed({}).embed, now: NOW, sleep: noSleep, log: (e) => 'days' in e && logged.push(e.days) })
  assert.deepEqual(result, { status: 'unreachable' })
  assert.deepEqual(logged, [WINDOW_DAYS])

  const arxivOnly = fakeFetch({ openalex: 401, arxiv: ATOM })
  const picked = await pickToday({ store: new FakeStore('soil carbon'), fetcher: arxivOnly.fetcher, embed: fakeEmbed({}).embed, now: NOW })
  assert.equal(picked.status === 'ok' && picked.pick.source, 'arxiv')
})

Deno.test('when another device stored a pick first, that one is returned', async () => {
  const store = new FakeStore('soil carbon')
  store.raced = { ...parseOpenAlex({ results: [work(7)] })[0], id: 'theirs', local_date: TODAY, feedback: null, item_id: null }
  const result = await pickToday({ store, fetcher: fakeFetch({ openalex: RESULTS }).fetcher, embed: fakeEmbed({}).embed, now: NOW })
  assert.equal(result.status === 'ok' && result.pick.id, 'theirs')
})
