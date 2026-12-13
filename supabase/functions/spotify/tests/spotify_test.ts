import assert from 'node:assert/strict'
import {
  aboutBook,
  authorizeUrl,
  challengeFor,
  donePage,
  keyWords,
  matchesTopic,
  MAX_BOOKS,
  pickAudiobook,
  pickEpisodes,
  pickShows,
  plainTitle,
  randomToken,
  readBooks,
  sameBook,
  spotifyReason,
  topicQueries,
  topicsFrom,
  TtlCache,
} from '../spotify.ts'

const book = (title: string, author: string | null = null) => ({ id: 'b1', title, author })
const urlOf = (path: string) => ({ spotify: `https://open.spotify.com/${path}` })

Deno.test('PKCE: verifier and challenge are base64url, and the challenge is SHA-256 of the verifier', async () => {
  const v = randomToken(48)
  assert.match(v, /^[\w-]{64}$/)
  assert.notEqual(v, randomToken(48))
  // The example from RFC 7636, appendix B.
  assert.equal(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')
})

Deno.test('the sign-in link asks for the code with PKCE and only the library scope', () => {
  const u = new URL(authorizeUrl('client123', 'https://x.supabase.co/functions/v1/spotify', 'st', 'ch'))
  assert.equal(u.origin + u.pathname, 'https://accounts.spotify.com/authorize')
  assert.equal(u.searchParams.get('client_id'), 'client123')
  assert.equal(u.searchParams.get('response_type'), 'code')
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(u.searchParams.get('code_challenge'), 'ch')
  assert.equal(u.searchParams.get('state'), 'st')
  assert.equal(u.searchParams.get('scope'), 'user-library-read')
  assert.equal(u.searchParams.get('redirect_uri'), 'https://x.supabase.co/functions/v1/spotify')
})

Deno.test('books from the app are checked and capped', () => {
  assert.deepEqual(readBooks(null), [])
  assert.deepEqual(readBooks({ books: 'x' }), [])
  const many = Array.from({ length: 10 }, (_, i) => ({ id: `id-${i}`, title: `Book ${i}`, author: 'A' }))
  assert.equal(readBooks({ books: many }).length, MAX_BOOKS)
  assert.deepEqual(readBooks({ books: [{ id: 'bad id!', title: 'x' }, { id: 'ok', title: '  ' }, { id: 'ok2', title: ' Dune ', author: ' ' }, 5] }), [
    { id: 'ok2', title: 'Dune', author: null },
  ])
})

Deno.test('topics come from the interests, short and without repeats or ORCID iDs', () => {
  assert.deepEqual(topicsFrom(''), [])
  assert.deepEqual(
    topicsFrom(
      '0000-0002-1825-0097\nhttps://orcid.org/0000-0002-1825-009X\n- Behavioural economics\n- behavioural economics, AI safety; x; Turkish history • stoicism • climate',
    ),
    ['Behavioural economics', 'AI safety', 'Turkish history', 'stoicism'],
  )
})

Deno.test('long interests are searched with fewer key words too', () => {
  assert.deepEqual(topicQueries('Behavioural economics of household energy use'), [
    'Behavioural economics of household energy use',
    'Behavioural economics household',
    'Behavioural economics',
  ])
  assert.deepEqual(topicQueries('stoicism'), ['stoicism'])
  assert.deepEqual(topicQueries('AI safety and policy'), ['AI safety and policy', 'AI safety'])
})

Deno.test('titles compare plainly and audiobooks must be the same book', () => {
  assert.equal(plainTitle('The Brothers Karamazov: A Novel'), 'brothers karamazov')
  assert.equal(plainTitle('Çalıkuşu'), 'calıkusu')
  assert.ok(sameBook(book('Thinking, Fast and Slow', 'Daniel Kahneman'), 'Thinking, Fast and Slow', ['Daniel Kahneman']))
  assert.ok(sameBook(book('Dune'), 'Dune (Unabridged)', ['Someone']))
  assert.ok(sameBook(book('Dune', 'Frank Herbert'), 'Dune', ['Frank Herbert', 'Simon Vance']))
  assert.ok(!sameBook(book('Dune', 'Frank Herbert'), 'Dune', ['Kevin Anderson']))
  assert.ok(!sameBook(book('Dune'), 'Dune Messiah', ['Frank Herbert']))
  assert.ok(!sameBook(book('Sapiens'), 'Summary of Homo Deus', []))
})

Deno.test('episodes count as about a book when they name it', () => {
  const b = book('The Righteous Mind', 'Jonathan Haidt')
  assert.ok(aboutBook(b, 'Jonathan Haidt on The Righteous Mind', ''))
  assert.ok(aboutBook(b, 'Episode 12', 'We read Haidt’s righteous mind this week.'))
  assert.ok(!aboutBook(b, 'Mindfulness for beginners', 'Be righteous.'))
})

Deno.test('search answers become audiobooks, episodes and shows', () => {
  const b = book('Atomic Habits', 'James Clear')
  const audio = {
    audiobooks: {
      items: [
        { name: 'Atomic Habits Summary', authors: [{ name: 'Quick Reads' }], external_urls: urlOf('audiobook/1'), images: [] },
        {
          name: 'Atomic Habits',
          authors: [{ name: 'James Clear' }],
          external_urls: urlOf('audiobook/2'),
          images: [
            { url: 'https://i.scdn.co/640', width: 640 },
            { url: 'https://i.scdn.co/64', width: 64 },
          ],
        },
      ],
    },
  }
  assert.deepEqual(pickAudiobook(b, audio), {
    name: 'Atomic Habits',
    by: 'James Clear',
    url: 'https://open.spotify.com/audiobook/2',
    image: 'https://i.scdn.co/64',
  })
  assert.equal(pickAudiobook(b, null), null)
  assert.equal(pickAudiobook(b, { audiobooks: { items: [{ name: 'Atomic Habits', authors: [{ name: 'James Clear' }], external_urls: { spotify: 'https://evil.example/x' } }] } }), null)

  const eps = {
    episodes: {
      items: [
        null,
        { name: 'James Clear: Atomic Habits', description: '', external_urls: urlOf('episode/1'), duration_ms: 3_600_000, release_date: '2024-01-02' },
        { name: 'Morning routines', description: 'Nothing about it.', external_urls: urlOf('episode/2') },
        { name: 'Book club', description: 'This week: Atomic Habits.', external_urls: urlOf('episode/3') },
        { name: 'Atomic Habits again', description: '', external_urls: urlOf('episode/4') },
      ],
    },
  }
  assert.deepEqual(
    pickEpisodes(b, eps).map((e) => [e.url, e.minutes, e.date]),
    [
      ['https://open.spotify.com/episode/1', 60, '2024-01-02'],
      ['https://open.spotify.com/episode/3', null, null],
    ],
  )

  const shows = {
    shows: {
      items: [
        { id: 's1', name: 'Followed Stoicism', external_urls: urlOf('show/s1') },
        { id: 's2', name: 'Daily Stoicism', description: 'stoicism ' + 'x'.repeat(400), external_urls: urlOf('show/s2') },
        { id: 's3', name: 'Modern Stoicism', external_urls: urlOf('show/s3') },
        { id: 's4', name: 'Fourth Stoicism', external_urls: urlOf('show/s4') },
      ],
    },
  }
  const picked = pickShows('stoicism', shows, new Set(['s1']))
  assert.deepEqual(picked.map((s) => s.id), ['s2', 's3'])
  assert.equal(picked[0].about?.length, 240)
  assert.equal(picked[0].topic, 'stoicism')
})

Deno.test('podcast picks must match the interest key words', () => {
  const interest = 'Military psychology and decision-making under stress'
  assert.deepEqual(keyWords(interest), ['Military', 'psychology', 'decision-making', 'stress'])

  const shows = {
    shows: {
      items: [
        {
          id: 'prod',
          name: 'Deep Focus Productivity',
          description: 'Work smarter under pressure and reduce stress every day.',
          external_urls: urlOf('show/prod'),
        },
        {
          id: 'partial',
          name: 'Paramilitary Chronicles',
          description: 'Stories about psychology.',
          external_urls: urlOf('show/partial'),
        },
        {
          id: 'mil',
          name: 'Combat Mind',
          description: 'Research in military psychology and high-stakes stress resilience.',
          external_urls: urlOf('show/mil'),
        },
      ],
    },
  }
  assert.equal(matchesTopic(interest, 'Deep Focus Productivity', 'Work smarter under pressure and reduce stress.'), false)
  assert.equal(matchesTopic(interest, 'Paramilitary Chronicles', 'Stories about psychology.'), false)
  assert.equal(matchesTopic(interest, 'Combat Mind', 'Research in military psychology and stress.'), true)
  // Hyphenated key word matches unhyphenated text, and accents fold.
  assert.equal(matchesTopic(interest, 'Military decision making', 'Handling stréss in the field.'), true)
  // Everyday words alone aren't enough: the interest's first key word must be there too.
  assert.equal(matchesTopic(interest, 'Productivity: Self-Improvement', 'Better decision making under stress.'), false)
  // Trailing "s" counts as a match.
  assert.equal(matchesTopic('habit', 'Daily Habits', 'Small routines that stick.'), true)
  // Single-word interest still works, and rejects unrelated shows.
  assert.deepEqual(
    pickShows(
      'stoicism',
      {
        shows: {
          items: [
            { id: 'no', name: 'Morning Productivity', description: 'Plan your week.', external_urls: urlOf('show/no') },
            { id: 'yes', name: 'The Practical Stoicism Podcast', description: 'Marcus Aurelius.', external_urls: urlOf('show/yes') },
          ],
        },
      },
      new Set(),
    ).map((s) => s.id),
    ['yes'],
  )
  // Only the military psychology show survives for the long interest.
  assert.deepEqual(pickShows(interest, shows, new Set()).map((s) => s.id), ['mil'])
  // When every show in a search answer is off-topic, pickShows returns empty so the caller tries the next query (or shows none).
  assert.deepEqual(
    pickShows(
      interest,
      { shows: { items: [{ id: 'prod', name: 'Deep Focus Productivity', description: 'Get more done.', external_urls: urlOf('show/prod') }] } },
      new Set(),
    ),
    [],
  )
})

Deno.test("a refused call keeps Spotify's own words, short", () => {
  assert.equal(spotifyReason({ error: { status: 403, message: 'Check settings on developer.spotify.com/dashboard,  the user may not be registered.' } }, 403), '403: Check settings on developer.spotify.com/dashboard, the user may not be registered.')
  assert.equal(spotifyReason(null, 429), '429')
  assert.equal(spotifyReason({ error: { message: 'x'.repeat(300) } }, 403).length, 165)
})

Deno.test('the sign-in ends on kuteos.com with the answer in the hash', () => {
  assert.equal(donePage(true), 'https://kuteos.com/spotify-done.html#ok')
  assert.equal(donePage(false, 'access_denied'), 'https://kuteos.com/spotify-done.html#error=access_denied')
  assert.equal(donePage(false, '<script>'), 'https://kuteos.com/spotify-done.html#error=script')
  assert.equal(donePage(false), 'https://kuteos.com/spotify-done.html#error=failed')
})

Deno.test('the cache forgets after its time and by user', () => {
  const c = new TtlCache<number>(1000, 2)
  c.set('u1:a', 1)
  c.set('u2:a', 2)
  assert.equal(c.get('u1:a'), 1)
  c.drop('u1:')
  assert.equal(c.get('u1:a'), undefined)
  c.set('u3:a', 3)
  c.set('u4:a', 4)
  assert.equal(c.get('u2:a'), undefined)
  assert.equal(c.get('u4:a'), 4)
})
