import assert from 'node:assert/strict'
import {
  buildGeminiRequest,
  buildWeekendPrompt,
  cleanCity,
  cleanInterests,
  comingWeekend,
  extractGroundingSources,
  findWeekendEvents,
  isAutoLookDue,
  isTrustedEventLink,
  parseGeminiEvents,
  type WeekendLook,
  WeekendError,
} from '../weekend.ts'

const WINDOW = {
  today: '2026-12-17',
  thursday: '2026-12-17',
  friday: '2026-12-18',
  sunday: '2026-12-20',
  from: '2026-12-18',
}

Deno.test('comingWeekend picks Fri–Sun in the profile time zone, dropping past days on Sat/Sun', () => {
  // Monday 14 Dec 2026 → coming Fri 18 – Sun 20 Dec
  assert.deepEqual(comingWeekend(new Date('2026-12-14T10:00:00Z'), 'Europe/Brussels'), {
    today: '2026-12-14',
    thursday: '2026-12-17',
    friday: '2026-12-18',
    sunday: '2026-12-20',
    from: '2026-12-18',
  })
  // Friday 18 Dec 2026 → same Fri 18 – Sun 20 Dec
  assert.equal(comingWeekend(new Date('2026-12-18T14:00:00Z'), 'UTC').from, '2026-12-18')
  // Saturday 19 Dec 2026 → ongoing weekend starting Fri 18, but `from` is Sat 19
  assert.deepEqual(comingWeekend(new Date('2026-12-19T12:00:00Z'), 'UTC'), {
    today: '2026-12-19',
    thursday: '2026-12-17',
    friday: '2026-12-18',
    sunday: '2026-12-20',
    from: '2026-12-19',
  })
  // Sunday 20 Dec 2026 → ongoing weekend, `from` is Sun 20
  assert.equal(comingWeekend(new Date('2026-12-20T09:00:00Z'), 'UTC').from, '2026-12-20')
  // Time zone boundary: Sunday 23:30 UTC is already Monday in Tokyo → next weekend (Fri 25 Dec)
  assert.equal(comingWeekend(new Date('2026-12-20T23:30:00Z'), 'Asia/Tokyo').friday, '2026-12-25')
  assert.equal(comingWeekend(new Date('2026-12-20T23:30:00Z'), 'UTC').friday, '2026-12-18')
})

Deno.test('isAutoLookDue refreshes on Thursday morning, city/interest changes, or first look only', () => {
  const look = (over: Partial<WeekendLook> = {}): WeekendLook => ({
    weekend_start: '2026-12-18',
    category: 'parties',
    city: 'Brussels',
    interests: ['techno', 'jazz'],
    looked_at: '2026-12-14T10:00:00Z',
    ...over,
  })
  const tz = 'Europe/Brussels' // UTC+1 in December

  // Never looks without a city
  assert.equal(isAutoLookDue(null, WINDOW, '  ', ['techno'], new Date('2026-12-17T08:00:00Z'), tz), false)
  // First look is due
  assert.equal(isAutoLookDue(null, WINDOW, 'Brussels', ['techno'], new Date('2026-12-14T12:00:00Z'), tz), true)
  // Monday look stays fresh on Wednesday
  const wed = comingWeekend(new Date('2026-12-16T12:00:00Z'), tz)
  assert.equal(isAutoLookDue(look(), wed, 'Brussels', ['jazz', 'Techno'], new Date('2026-12-16T12:00:00Z'), tz), false)
  // Still fresh on Thursday 05:30 local (04:30 UTC)
  assert.equal(isAutoLookDue(look(), WINDOW, 'Brussels', ['techno', 'jazz'], new Date('2026-12-17T04:30:00Z'), tz), false)
  // Fresh look due on Thursday 06:15 local (05:15 UTC)
  assert.equal(isAutoLookDue(look(), WINDOW, 'Brussels', ['techno', 'jazz'], new Date('2026-12-17T05:15:00Z'), tz), true)
  // Once looked Thursday 07:00 local (06:00 UTC), stays fresh on Friday & Saturday
  const thuLook = look({ looked_at: '2026-12-17T06:00:00Z' })
  const sat = comingWeekend(new Date('2026-12-19T10:00:00Z'), tz)
  assert.equal(isAutoLookDue(thuLook, sat, 'Brussels', ['techno', 'jazz'], new Date('2026-12-19T10:00:00Z'), tz), false)
  // Changing city or interests triggers a look
  assert.equal(isAutoLookDue(thuLook, sat, 'Antwerp', ['techno', 'jazz'], new Date('2026-12-19T10:00:00Z'), tz), true)
  assert.equal(isAutoLookDue(thuLook, sat, 'Brussels', ['techno', 'house'], new Date('2026-12-19T10:00:00Z'), tz), true)
})

Deno.test('city and interests are cleaned and capped', () => {
  assert.equal(cleanCity('  Brussels  \n '), 'Brussels')
  assert.deepEqual(cleanInterests([' Techno ', 'techno', '  ', 42, 'Jazz']), ['Techno', 'Jazz'])
})

Deno.test('buildGeminiRequest enables google_search grounding and sends only city, dates, and interests', () => {
  const req = buildGeminiRequest('Brussels', 'culture', ['contemporary art', 'theatre in English'], WINDOW, 'gemini-3.8-flash')
  assert.deepEqual(req.tools, [{ google_search: {} }])
  const cfg = req.generationConfig as Record<string, unknown>
  assert.equal(cfg.responseMimeType, 'application/json')
  assert.ok(cfg.responseJsonSchema)
  assert.deepEqual(cfg.thinkingConfig, { thinkingLevel: 'LOW' })
  const prompt = buildWeekendPrompt('Brussels', 'culture', ['contemporary art', 'theatre in English'], WINDOW)
  assert.match(prompt, /Brussels/)
  assert.match(prompt, /2026-12-18/)
  assert.match(prompt, /2026-12-20/)
  assert.match(prompt, /contemporary art, theatre in English/)
})

Deno.test('trusted link check accepts grounded sources, ticket sites, and venue domains, and drops everything else', () => {
  const grounded = extractGroundingSources({
    groundingMetadata: {
      groundingChunks: [
        { web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc', title: 'subbacultcha.be' } },
        { web: { uri: 'https://www.abconcerts.be/en/agenda/jazz-night', title: 'AB Concerts' } },
      ],
    },
  })
  assert.equal(isTrustedEventLink('https://subbacultcha.be/events/night', 'Some Club', grounded), true)
  assert.equal(isTrustedEventLink('https://abconcerts.be/en/agenda/other', 'Ancienne Belgique', grounded), true)
  assert.equal(isTrustedEventLink('https://ra.co/events/123456', 'Unknown Club', grounded), true)
  assert.equal(isTrustedEventLink('https://www.eventbrite.co.uk/e/123', 'Unknown Club', grounded), true)
  assert.equal(isTrustedEventLink('https://mimamuseum.eu/exhibitions/now', 'MIMA Museum', grounded), true)
  assert.equal(isTrustedEventLink('https://fuse.be/events/techno', 'Fuse', grounded), true)
  // Untrusted / hallucinated / non-https / local links are rejected
  assert.equal(isTrustedEventLink('http://ra.co/events/123', 'Fuse', grounded), false)
  assert.equal(isTrustedEventLink('javascript:alert(1)', 'Fuse', grounded), false)
  assert.equal(isTrustedEventLink('https://random-ungrounded-blog.example/post', 'Unknown Club', grounded), false)
  assert.equal(isTrustedEventLink('https://localhost/events/1', 'Localhost', grounded), false)
})

Deno.test('parseGeminiEvents filters out wrong dates, past days, ungrounded links, and duplicates', () => {
  const satWindow = { ...WINDOW, today: '2026-12-19', from: '2026-12-19' }
  const response = {
    candidates: [
      {
        content: {
          parts: [
            { text: 'internal reasoning', thought: true },
            {
              text: JSON.stringify({
                events: [
                  {
                    name: 'Friday Past Party',
                    venue: 'Fuse',
                    date: '2026-12-18', // past on Saturday
                    time: '23:00',
                    price: '€15',
                    link: 'https://fuse.be/events/friday',
                    why: 'Techno night.',
                  },
                  {
                    name: 'Sunday Matinee Jazz',
                    venue: 'Flagey',
                    date: '2026-12-20',
                    time: '15:00',
                    price: '€22',
                    link: 'https://flagey.be/en/activity/sunday-jazz',
                    why: 'Matches jazz.',
                  },
                  {
                    name: 'Saturday Club Night',
                    venue: 'C12',
                    date: '2026-12-19',
                    time: '23:30',
                    price: '€18',
                    link: 'https://ra.co/events/999',
                    why: 'Matches techno.',
                  },
                  {
                    name: 'Duplicate RA link',
                    venue: 'C12',
                    date: '2026-12-19',
                    time: '23:30',
                    price: '€18',
                    link: 'https://ra.co/events/999',
                    why: 'Duplicate.',
                  },
                  {
                    name: 'Hallucinated Domain Event',
                    venue: 'Mystery Loft',
                    date: '2026-12-19',
                    time: '20:00',
                    price: null,
                    link: 'https://completely-made-up-site.org/party',
                    why: 'Invented.',
                  },
                  {
                    name: 'Next Week Show',
                    venue: 'Bozar',
                    date: '2026-12-26',
                    time: '19:00',
                    price: null,
                    link: 'https://bozar.be/en/calendar/next-week',
                    why: 'Wrong weekend.',
                  },
                ],
              }),
            },
          ],
        },
        groundingMetadata: {
          groundingChunks: [{ web: { uri: 'https://flagey.be/en/activity/sunday-jazz', title: 'flagey.be' } }],
        },
      },
    ],
  }

  const events = parseGeminiEvents(response, satWindow)
  assert.deepEqual(
    events.map((e) => [e.name, e.starts_on, e.start_time, e.link]),
    [
      ['Saturday Club Night', '2026-12-19', '23:30', 'https://ra.co/events/999'],
      ['Sunday Matinee Jazz', '2026-12-20', '15:00', 'https://flagey.be/en/activity/sunday-jazz'],
    ],
  )
})

Deno.test('findWeekendEvents calls Gemini with x-goog-api-key and surfaces 429/500 cleanly', async () => {
  const calls: { url: string; init?: RequestInit }[] = []
  const okFetch = (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      events: [
                        {
                          name: 'Contemporary Retrospective',
                          venue: 'Bozar',
                          date: '2026-12-19',
                          time: null,
                          price: '€14',
                          link: 'https://bozar.be/en/calendar/retro',
                          why: 'Matches contemporary art.',
                        },
                      ],
                    }),
                  },
                ],
              },
              groundingMetadata: {
                groundingChunks: [{ web: { uri: 'https://bozar.be/en/calendar/retro', title: 'bozar.be' } }],
              },
            },
          ],
        }),
      ),
    )
  }

  const events = await findWeekendEvents('Brussels', 'culture', ['contemporary art'], WINDOW, {
    apiKey: 'secret-key',
    model: 'gemini-3.8-flash',
    fetch: okFetch,
  })
  assert.equal(events.length, 1)
  assert.equal(events[0].venue, 'Bozar')
  assert.equal(events[0].start_time, null)
  assert.match(calls[0].url, /\/models\/gemini-3\.8-flash:generateContent$/)
  assert.equal((calls[0].init?.headers as Record<string, string>)['x-goog-api-key'], 'secret-key')

  await assert.rejects(
    findWeekendEvents('Brussels', 'parties', [], WINDOW, {
      apiKey: 'k',
      fetch: () => Promise.resolve(new Response('busy', { status: 429 })),
    }),
    (err: unknown) => err instanceof WeekendError && err.status === 429,
  )
})
