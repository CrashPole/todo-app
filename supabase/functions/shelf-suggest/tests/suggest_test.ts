import assert from 'node:assert/strict'
import {
  type Candidate,
  type Fetch,
  firstReal,
  geminiCandidates,
  geminiPrompt,
  interestTopics,
  itunesUrl,
  lookUpBook,
  lookUpPodcast,
  matchesSubjectBook,
  normalTitle,
  openLibraryUrl,
  readIdeas,
  sameCreator,
  suggest,
  type SuggestContext,
  templateCandidates,
  topicWords,
  validWeek,
} from '../suggest.ts'

const NOW = new Date('2026-12-12T15:00:00Z')
const WEEK = '2026-12-07'

const ctx = (over: Partial<SuggestContext> = {}): SuggestContext => ({
  shelf: [],
  quotes: [],
  interests: '',
  suggested: [],
  ...over,
})

const openLibrary = (docs: unknown[]) => JSON.stringify({ numFound: docs.length, docs })
const itunes = (results: unknown[]) => JSON.stringify({ resultCount: results.length, results })

const DUNE = { key: '/works/OL893415W', title: 'Dune', author_name: ['Frank Herbert'], cover_i: 11481354 }
const MESSIAH = { key: '/works/OL893502W', title: 'Dune Messiah', author_name: ['Frank Herbert'] }
const DAILY = {
  collectionName: 'The Daily',
  artistName: 'The New York Times',
  collectionViewUrl: 'https://podcasts.apple.com/us/podcast/the-daily/id1200361736',
  artworkUrl600: 'https://is1-ssl.mzstatic.com/image/600x600bb.jpg',
}

/** A fetch that answers per host from a list of rules, and records every call. Nothing goes out. */
function fakeFetch(rules: { match: RegExp; reply: string | number | Error }[]) {
  const calls: { url: string; init?: RequestInit }[] = []
  const fetcher: Fetch = (url, init) => {
    calls.push({ url, init })
    const rule = rules.find((r) => r.match.test(url))
    if (!rule) return Promise.reject(new Error(`unexpected fetch ${url}`))
    if (rule.reply instanceof Error) return Promise.reject(rule.reply)
    if (typeof rule.reply === 'number') return Promise.resolve(new Response('nope', { status: rule.reply }))
    return Promise.resolve(new Response(rule.reply))
  }
  return { fetcher, calls }
}

Deno.test('weeks must be a real Monday near today', () => {
  assert.equal(validWeek('2026-12-07', NOW), true)
  assert.equal(validWeek('2026-12-14', NOW), true)
  assert.equal(validWeek('2026-12-08', NOW), false, 'a Tuesday')
  assert.equal(validWeek('2026-11-23', NOW), false, 'too long ago')
  assert.equal(validWeek('2026-02-30', NOW), false)
  assert.equal(validWeek('7 Dec', NOW), false)
  assert.equal(validWeek(null, NOW), false)
})

Deno.test('titles compare without case, accents, subtitles or a leading article', () => {
  assert.equal(normalTitle('The Obstacle Is the Way: The Timeless Art'), 'obstacle is the way')
  assert.equal(normalTitle('Café   Society'), 'cafe society')
  assert.equal(normalTitle('Dune (Dune Chronicles #1)'), 'dune')
  assert.equal(normalTitle('Thinking, Fast & Slow'), 'thinking fast and slow')
  assert.ok(sameCreator('Frank Herbert', ['Herbert, Frank']))
  assert.ok(sameCreator(null, ['Anyone']))
  assert.ok(!sameCreator('Ursula K. Le Guin', ['Frank Herbert']))
})

Deno.test('templates: books the owner quotes, then more by finished authors, quoted authors, interests', () => {
  const list = templateCandidates(
    ctx({
      shelf: [
        { title: 'Dune', author: 'Frank Herbert', format: 'book', status: 'done' },
        { title: 'Hardcore History', author: 'Dan Carlin', format: 'podcast', status: 'done' },
        { title: 'Not yet', author: 'Someone', format: 'book', status: 'want' },
      ],
      quotes: [
        { text: 'a', author: 'Seneca', source: 'Letters from a Stoic' },
        { text: 'b', author: 'Seneca', source: 'Letters from a Stoic' },
        { text: 'c', author: 'Marcus Aurelius', source: null },
      ],
      interests: 'sleep science; urban design',
    }),
    WEEK,
  )
  assert.deepEqual(list[0], {
    format: 'book', title: 'Letters from a Stoic', creator: 'Seneca', reason: "You've saved 2 quotes from it.",
  })
  const finished = list.slice(1, 3)
  assert.ok(finished.some((c) => c.creator === 'Frank Herbert' && c.title === null && /You finished Dune/.test(c.reason)))
  assert.ok(finished.some((c) => c.format === 'podcast' && /another show from Dan Carlin/.test(c.reason)))
  assert.ok(!list.some((c) => c.creator === 'Someone'), 'only finished reads count')
  assert.equal(list[3].reason, "You've saved 2 quotes by Seneca.")
  assert.equal(list[4].reason, 'You saved a quote by Marcus Aurelius.')
  assert.deepEqual(list.slice(5).map((c) => c.topic).sort(), ['sleep science', 'urban design'])
  assert.equal(templateCandidates(ctx(), WEEK).length, 0)
})

Deno.test('the prompt carries the shelf, quotes and interests without ORCID iDs, and asks for real titles only', () => {
  assert.deepEqual(
    interestTopics('0000-0002-1825-0097\nhttps://orcid.org/0000-0002-1825-009X\nstoicism, sleep science'),
    ['stoicism', 'sleep science'],
  )
  const prompt = geminiPrompt(
    ctx({
      shelf: [{ title: 'Dune', author: 'Frank Herbert', format: 'book', status: 'done' }],
      quotes: [{ text: 'The obstacle is the way.', author: 'Marcus Aurelius', source: 'Meditations' }],
      interests: '0000-0002-1825-0097\nstoicism',
      suggested: ['Hyperion'],
    }),
  )
  assert.match(prompt, /- \[done\] book: Dune by Frank Herbert/)
  assert.match(prompt, /"The obstacle is the way\." \(Marcus Aurelius, Meditations\)/)
  assert.match(prompt, /Interests: stoicism/)
  assert.doesNotMatch(prompt, /0000-0002-1825-0097/)
  assert.match(prompt, /Suggested before: Hyperion/)
  assert.match(prompt, /Never invent a title/)
})

Deno.test("Gemini's ideas are read safely; trouble gives none", async () => {
  assert.deepEqual(readIdeas({ ideas: [{ format: 'film', title: 'X', creator: 'Y', reason: 'Z' }, { format: 'book', title: ' ', reason: 'r' }] }), [])
  assert.deepEqual(readIdeas(null), [])
  const answer = (text: string) =>
    JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text }] } }] })
  const ok = fakeFetch([{
    match: /generativelanguage/,
    reply: answer(JSON.stringify({ ideas: [{ format: 'book', title: 'Dune', creator: 'Frank Herbert', reason: 'You like Le Guin.' }] })),
  }])
  const ideas = await geminiCandidates(ctx(), { apiKey: 'test-key', fetch: ok.fetcher })
  assert.deepEqual(ideas, [{ format: 'book', title: 'Dune', creator: 'Frank Herbert', reason: 'You like Le Guin.' }])
  assert.equal((ok.calls[0].init?.headers as Record<string, string>)['x-goog-api-key'], 'test-key')
  assert.ok(ok.calls[0].init?.signal, 'has a timeout')
  for (const reply of [500, new Error('offline'), answer('not json')]) {
    const bad = fakeFetch([{ match: /generativelanguage/, reply }])
    assert.deepEqual(await geminiCandidates(ctx(), { apiKey: 'k', fetch: bad.fetcher }), [])
  }
})

Deno.test('directory searches ask for the right thing', () => {
  const book = new URL(openLibraryUrl({ format: 'book', title: 'Dune', creator: 'Frank Herbert', reason: '' }))
  assert.equal(book.host, 'openlibrary.org')
  assert.equal(book.searchParams.get('title'), 'Dune')
  assert.equal(book.searchParams.get('author'), 'Frank Herbert')
  const byAuthor = new URL(openLibraryUrl({ format: 'book', title: null, creator: 'Seneca', reason: '' }))
  assert.equal(byAuthor.searchParams.get('sort'), 'editions')
  const topic = new URL(openLibraryUrl({ format: 'book', title: null, creator: null, topic: 'sleep', reason: '' }))
  assert.equal(topic.searchParams.get('q'), 'sleep')
  assert.equal(topic.searchParams.get('language'), 'eng')
  assert.match(topic.searchParams.get('fields') ?? '', /subject.*language.*edition_count.*ratings_count/)
  const pod = new URL(itunesUrl({ format: 'podcast', title: 'The Daily', creator: null, reason: '' }))
  assert.equal(pod.host, 'itunes.apple.com')
  assert.equal(pod.searchParams.get('media'), 'podcast')
  assert.equal(pod.searchParams.get('term'), 'The Daily')
  const host = new URL(itunesUrl({ format: 'podcast', title: null, creator: 'Dan Carlin', reason: '' }))
  assert.equal(host.searchParams.get('attribute'), 'artistTerm')
})

Deno.test('a book is only returned when Open Library has that title by that author', async () => {
  const c: Candidate = { format: 'book', title: 'Dune', creator: 'Frank Herbert', reason: 'Because.' }
  const { fetcher, calls } = fakeFetch([{ match: /openlibrary/, reply: openLibrary([MESSIAH, DUNE]) }])
  assert.deepEqual(await lookUpBook(c, new Set(), fetcher), {
    format: 'book',
    title: 'Dune',
    creator: 'Frank Herbert',
    reason: 'Because.',
    source: 'openlibrary',
    url: 'https://openlibrary.org/works/OL893415W',
    cover_url: 'https://covers.openlibrary.org/b/id/11481354-M.jpg',
  })
  assert.match((calls[0].init?.headers as Record<string, string>)['User-Agent'], /Kuteos/)
  const wrongAuthor = fakeFetch([{ match: /openlibrary/, reply: openLibrary([{ ...DUNE, author_name: ['Someone Else'] }]) }])
  assert.equal(await lookUpBook(c, new Set(), wrongAuthor.fetcher), null)
  const odd = fakeFetch([{ match: /openlibrary/, reply: openLibrary([{ ...DUNE, key: '/books/evil' }]) }])
  assert.equal(await lookUpBook(c, new Set(), odd.fetcher), null)
  const empty = fakeFetch([{ match: /openlibrary/, reply: openLibrary([]) }])
  assert.equal(await lookUpBook(c, new Set(), empty.fetcher), null)
})

Deno.test('more by an author skips what the owner already has', async () => {
  const c: Candidate = { format: 'book', title: null, creator: 'Frank Herbert', reason: 'More Herbert.' }
  const { fetcher } = fakeFetch([{ match: /openlibrary/, reply: openLibrary([DUNE, MESSIAH]) }])
  const pick = await lookUpBook(c, new Set(['dune']), fetcher)
  assert.equal(pick?.title, 'Dune Messiah')
  assert.equal(pick?.cover_url, null)
})

Deno.test('a podcast is only returned when Apple Podcasts lists it, with an https link', async () => {
  const c: Candidate = { format: 'podcast', title: 'The Daily', creator: null, reason: 'News.' }
  const { fetcher } = fakeFetch([{ match: /itunes\.apple\.com/, reply: itunes([DAILY]) }])
  const pick = await lookUpPodcast(c, new Set(), fetcher)
  assert.equal(pick?.source, 'itunes')
  assert.equal(pick?.url, DAILY.collectionViewUrl)
  assert.equal(pick?.creator, 'The New York Times')
  const insecure = fakeFetch([{ match: /itunes/, reply: itunes([{ ...DAILY, collectionViewUrl: 'http://x' }]) }])
  assert.equal(await lookUpPodcast(c, new Set(), insecure.fetcher), null)
  const other = fakeFetch([{ match: /itunes/, reply: itunes([{ ...DAILY, collectionName: 'The Daily Show' }]) }])
  assert.equal(await lookUpPodcast(c, new Set(), other.fetcher), null)
})

Deno.test('firstReal skips known titles, failures and timeouts, and stops after its lookups', async () => {
  const ideas: Candidate[] = [
    { format: 'book', title: 'Dune', creator: 'Frank Herbert', reason: 'on the shelf already' },
    { format: 'podcast', title: 'Down', creator: null, reason: 'directory down' },
    { format: 'book', title: 'Made Up Book', creator: 'Nobody', reason: 'invented' },
    { format: 'book', title: 'Dune Messiah', creator: 'Frank Herbert', reason: 'real' },
  ]
  const { fetcher, calls } = fakeFetch([
    { match: /itunes/, reply: new Error('timed out') },
    { match: /title=Made/, reply: openLibrary([]) },
    { match: /title=Dune\+Messiah/, reply: openLibrary([MESSIAH]) },
  ])
  const shelf = ctx({ shelf: [{ title: 'Dune', author: 'Frank Herbert', format: 'book', status: 'done' }] })
  const pick = await firstReal(ideas, shelf, fetcher)
  assert.equal(pick?.title, 'Dune Messiah')
  assert.equal(pick?.reason, 'real')
  assert.equal(calls.length, 3, 'the shelf title is never looked up')
  const capped = fakeFetch([{ match: /openlibrary/, reply: openLibrary([]) }])
  assert.equal(await firstReal(ideas.slice(2), ctx(), capped.fetcher, { maxLookups: 1 }), null)
  assert.equal(capped.calls.length, 1)
})

Deno.test('suggest: the AI first, templates when its ideas are not real, nothing when nothing is found', async () => {
  const ai = async (): Promise<Candidate[]> => [{ format: 'book', title: 'Invented', creator: 'Nobody', reason: 'x' }]
  const { fetcher } = fakeFetch([
    { match: /title=Invented/, reply: openLibrary([]) },
    { match: /author=Frank/, reply: openLibrary([DUNE, MESSIAH]) },
  ])
  const shelf = ctx({ shelf: [{ title: 'Dune', author: 'Frank Herbert', format: 'book', status: 'done' }] })
  const fallback = await suggest(shelf, WEEK, fetcher, ai)
  assert.equal(fallback.by, 'template')
  assert.equal(fallback.pick?.title, 'Dune Messiah')
  assert.match(fallback.pick!.reason, /You finished Dune; this is another by Frank Herbert/)

  const real = fakeFetch([{ match: /openlibrary/, reply: openLibrary([MESSIAH]) }])
  const byAi = await suggest(shelf, WEEK, real.fetcher, async () => [
    { format: 'audiobook', title: 'Dune Messiah', creator: 'Frank Herbert', reason: 'You finished Dune.' },
  ])
  assert.equal(byAi.by, 'ai')
  assert.equal(byAi.pick?.format, 'audiobook')

  const none = await suggest(ctx(), WEEK, fakeFetch([]).fetcher)
  assert.deepEqual(none, { pick: null, by: null })
})

Deno.test('subject search rejects junk, non-English, single-edition unrated, and weak matches', async () => {
  const interest = 'Artificial intelligence in military and defence'
  assert.deepEqual(topicWords(interest), ['artificial', 'intelligence', 'military', 'defence'])

  const junk = {
    key: '/works/OL999991W',
    title: 'Treaty Occupationay Toxicology',
    author_name: ['Anonymous'],
    language: ['eng'],
    edition_count: 1,
    ratings_count: 0,
    subject: ['Toxicology'],
  }
  const nonEnglish = {
    key: '/works/OL999992W',
    title: 'Künstliche Intelligenz im Militär',
    author_name: ['Author A'],
    language: ['ger'],
    edition_count: 5,
    subject: ['Artificial intelligence', 'Military'],
  }
  const singleUnrated = {
    key: '/works/OL999993W',
    title: 'Artificial Intelligence in Military Operations',
    author_name: ['Author B'],
    language: ['eng'],
    edition_count: 1,
    ratings_count: 0,
    subject: ['Artificial intelligence', 'Military'],
  }
  const oneWordMatch = {
    key: '/works/OL999994W',
    title: 'Military History of Rome',
    author_name: ['Author C'],
    language: ['eng'],
    edition_count: 12,
    ratings_count: 4,
    subject: ['Military history', 'Rome'],
  }
  const goodMultiEdition = {
    key: '/works/OL200100W',
    title: 'Army of None: Autonomous Weapons and the Future of War',
    author_name: ['Paul Scharre'],
    language: ['eng'],
    edition_count: 6,
    ratings_count: 0,
    subject: ['Artificial intelligence', 'Military art and science', 'Autonomous weapons'],
  }
  const goodRated = {
    key: '/works/OL200101W',
    title: 'Autonomous Systems: Artificial Intelligence in Military Doctrine',
    author_name: ['Jane Doe'],
    language: ['eng'],
    edition_count: 1,
    ratings_count: 3,
    subject: ['Defence'],
  }

  assert.equal(matchesSubjectBook(interest, junk), false)
  assert.equal(matchesSubjectBook(interest, nonEnglish), false)
  assert.equal(matchesSubjectBook(interest, singleUnrated), false)
  assert.equal(matchesSubjectBook(interest, oneWordMatch), false)
  assert.equal(matchesSubjectBook(interest, goodMultiEdition), true)
  assert.equal(matchesSubjectBook(interest, goodRated), true)
  assert.equal(
    matchesSubjectBook('sleep', {
      key: '/works/OL200102W',
      title: 'Why We Sleep',
      language: ['eng'],
      edition_count: 10,
      subject: ['Sleep'],
    }),
    true,
  )

  const candidate: Candidate = {
    format: 'book',
    title: null,
    creator: null,
    topic: interest,
    reason: `On ${interest}, one of your interests.`,
  }

  // Skips the misspelt junk record, non-English, single-edition unrated, and single-word matches to pick the real book.
  const mixed = fakeFetch([
    { match: /openlibrary/, reply: openLibrary([junk, nonEnglish, singleUnrated, oneWordMatch, goodMultiEdition]) },
  ])
  const pick = await lookUpBook(candidate, new Set(), mixed.fetcher)
  assert.equal(pick?.title, goodMultiEdition.title)
  assert.equal(pick?.creator, 'Paul Scharre')

  // Says nothing rather than suggest the junk record when nothing good matches.
  const onlyJunk = fakeFetch([{ match: /openlibrary/, reply: openLibrary([junk, nonEnglish, singleUnrated, oneWordMatch]) }])
  assert.equal(await lookUpBook(candidate, new Set(), onlyJunk.fetcher), null)

  // suggest() prefers AI title+author picks over subject search, and returns null when both fail.
  const interestCtx = ctx({ interests: interest })
  const aiPreferred = fakeFetch([
    { match: /title=Army\+of\+None/, reply: openLibrary([goodMultiEdition]) },
  ])
  const fromAi = await suggest(interestCtx, WEEK, aiPreferred.fetcher, async () => [
    { format: 'book', title: 'Army of None', creator: 'Paul Scharre', reason: 'Matches your defence AI interest.' },
  ])
  assert.equal(fromAi.by, 'ai')
  assert.equal(fromAi.pick?.title, goodMultiEdition.title)
  assert.equal(aiPreferred.calls.length, 1, 'does not run a subject search when the AI book is found')

  // AI picks with both title and author are tried ahead of title-only picks.
  assert.deepEqual(
    readIdeas({
      ideas: [
        { format: 'book', title: 'No Author Book', creator: '', reason: 'First.' },
        { format: 'book', title: 'Army of None', creator: 'Paul Scharre', reason: 'Second.' },
      ],
    }).map((i) => i.title),
    ['Army of None', 'No Author Book'],
  )

  // When the AI fails and Open Library only returns junk for the interest, suggest() says nothing.
  const fallbackJunk = fakeFetch([
    { match: /title=Invented/, reply: openLibrary([]) },
    { match: /q=Artificial/, reply: openLibrary([junk, singleUnrated]) },
  ])
  const nothing = await suggest(interestCtx, WEEK, fallbackJunk.fetcher, async () => [
    { format: 'book', title: 'Invented Title', creator: 'Nobody', reason: 'x' },
  ])
  assert.deepEqual(nothing, { pick: null, by: null })
})
