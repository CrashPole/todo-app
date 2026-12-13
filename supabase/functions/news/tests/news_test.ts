import assert from 'node:assert/strict'
import type { FetchOptions } from '../../_shared/link-reader/fetch-page.ts'
import { decodeEntities, discoverFeed, parseFeed, parseXml, plainText, readDate, safeLink, textOf } from '../feed.ts'
import { type CachedFeed, ERROR_RETRY_MS, feedUrls, freshFeeds, isStale, MAX_FEEDS, readFeed, STALE_MS } from '../news.ts'

const FEED = 'https://news.example.com/feed.xml'

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<!-- a comment <item> that isn't one -->
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Example News</title>
    <link>https://news.example.com/</link>
    <atom:link href="https://news.example.com/feed.xml" rel="self" type="application/rss+xml"/>
    <item>
      <title><![CDATA[Tom & Jerry <b>win</b>]]></title>
      <link>https://news.example.com/a?x=1&amp;y=2</link>
      <description>&lt;p&gt;The &lt;em&gt;cat&lt;/em&gt; &amp;amp; the mouse.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</description>
      <pubDate>Sat, 12 Dec 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Relative link</title>
      <link>/b</link>
      <dc:date>2026-12-12T09:30:00+01:00</dc:date>
    </item>
    <item>
      <title>Only a guid</title>
      <guid>https://news.example.com/c</guid>
    </item>
    <item>
      <title>Not a permalink</title>
      <guid isPermaLink="false">https://news.example.com/d</guid>
    </item>
    <item>
      <title>Script link</title>
      <link>javascript:alert(1)</link>
    </item>
    <item>
      <title>   </title>
      <link>https://news.example.com/e</link>
    </item>
    <item>
      <title>Twice</title>
      <link>https://news.example.com/a?x=1&amp;y=2</link>
    </item>
  </channel>
</rss>`

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title type="html">Atom &amp;lt;Blog&amp;gt;</title>
  <link rel="self" href="https://blog.example.org/atom.xml"/>
  <link rel="alternate" type="text/html" href="https://blog.example.org/"/>
  <entry>
    <title type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">Hello <b>world</b></div></title>
    <link rel="edit" href="https://blog.example.org/edit/1"/>
    <link rel="alternate" type="text/html" href="posts/1"/>
    <updated>2026-12-11T08:00:00Z</updated>
    <published>2026-12-10T08:00:00Z</published>
    <summary>First post.</summary>
  </entry>
  <entry>
    <title>No link</title>
  </entry>
  <entry>
    <title>Data link</title>
    <link href="data:text/html,hi"/>
  </entry>
</feed>`

const RDF = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/">
  <channel rdf:about="https://rdf.example.net/"><title>RDF site</title><link>https://rdf.example.net/</link></channel>
  <item rdf:about="https://rdf.example.net/1"><title>One</title><link>https://rdf.example.net/1</link></item>
</rdf:RDF>`

Deno.test('RSS 2.0 headlines come out as plain text with safe, absolute links', () => {
  const feed = parseFeed(RSS, FEED)!
  assert.equal(feed.title, 'Example News')
  assert.equal(feed.site, 'https://news.example.com/')
  assert.deepEqual(feed.items.map((i) => i.title), ['Tom & Jerry win', 'Relative link', 'Only a guid'])
  const [first, second, third] = feed.items
  assert.equal(first.url, 'https://news.example.com/a?x=1&y=2')
  assert.equal(first.summary, 'The cat & the mouse.')
  assert.equal(first.published, '2026-12-12T10:00:00.000Z')
  assert.equal(second.url, 'https://news.example.com/b')
  assert.equal(second.published, '2026-12-12T08:30:00.000Z')
  assert.equal(second.summary, null)
  assert.equal(third.url, 'https://news.example.com/c')
  assert.equal(third.published, null)
})

Deno.test('Atom entries use their alternate link, published date and text-only titles', () => {
  const feed = parseFeed(ATOM, 'https://blog.example.org/atom.xml')!
  assert.equal(feed.title, 'Atom <Blog>')
  assert.equal(feed.site, 'https://blog.example.org/')
  assert.equal(feed.items.length, 1)
  assert.deepEqual(feed.items[0], {
    title: 'Hello world',
    url: 'https://blog.example.org/posts/1',
    published: '2026-12-10T08:00:00.000Z',
    summary: 'First post.',
    image: null,
  })
})

Deno.test('extracts thumbnails from media:thumbnail, media:content, enclosure, and HTML img', () => {
  const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>Visual News</title>
    <item>
      <title>Guardian sizes</title>
      <link>https://news.example.com/1</link>
      <media:content width="140" url="https://img.example.com/small.jpg" medium="image"/>
      <media:content width="460" url="https://img.example.com/large.jpg" medium="image"/>
    </item>
    <item>
      <title>BBC thumb</title>
      <link>https://news.example.com/2</link>
      <media:thumbnail url="https://img.example.com/bbc.jpg" width="240"/>
    </item>
    <item>
      <title>NOS enclosure</title>
      <link>https://news.example.com/3</link>
      <enclosure url="https://img.example.com/nos.jpg" type="image/jpeg"/>
    </item>
    <item>
      <title>HTML image skipping pixel</title>
      <link>https://news.example.com/4</link>
      <description>&lt;img src="https://img.example.com/p.gif" width="1" height="1"/&gt;&lt;img src="/photo.webp"/&gt;</description>
    </item>
  </channel>
</rss>`
  const feed = parseFeed(xml, FEED)!
  assert.deepEqual(
    feed.items.map((i) => i.image),
    [
      'https://img.example.com/large.jpg',
      'https://img.example.com/bbc.jpg',
      'https://img.example.com/nos.jpg',
      'https://news.example.com/photo.webp',
    ],
  )
})

Deno.test('RSS 1.0 (RDF) feeds are read too', () => {
  const feed = parseFeed(RDF, 'https://rdf.example.net/index.rdf')!
  assert.equal(feed.title, 'RDF site')
  assert.deepEqual(feed.items.map((i) => i.url), ['https://rdf.example.net/1'])
})

Deno.test('anything that is not a feed gives null', () => {
  assert.equal(parseFeed('<html><body>Hi</body></html>', FEED), null)
  assert.equal(parseFeed('{"items": []}', FEED), null)
  assert.equal(parseFeed('', FEED), null)
})

Deno.test('DOCTYPE entities are never expanded', () => {
  const xml = `<?xml version="1.0"?>
<!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd"><!ENTITY big "aaaaaaaaaa">]>
<rss><channel><title>&xxe;&big;</title>
<item><title>Safe &xxe;</title><link>https://news.example.com/x</link></item></channel></rss>`
  const feed = parseFeed(xml, FEED)!
  assert.equal(feed.title, '&xxe;&big;')
  assert.equal(feed.items[0].title, 'Safe &xxe;')
})

Deno.test('a feed cut off in the middle still gives its complete items', () => {
  const cut = RSS.slice(0, RSS.indexOf('<title>Only a guid'))
  const feed = parseFeed(cut, FEED)!
  assert.deepEqual(feed.items.map((i) => i.title), ['Tom & Jerry win', 'Relative link'])
})

Deno.test('long feeds keep 30 items, long titles are cut', () => {
  const items = Array.from({ length: 50 }, (_, i) => `<item><title>${'word '.repeat(i === 0 ? 100 : 1)}${i}</title><link>https://n.example.com/${i}</link></item>`)
  const feed = parseFeed(`<rss><channel>${items.join('')}</channel></rss>`, FEED)!
  assert.equal(feed.items.length, 30)
  assert.ok(feed.items[0].title.length <= 300)
  assert.ok(feed.items[0].title.endsWith('\u2026'))
})

Deno.test('the XML reader handles attributes, quotes, CDATA and stray markup', () => {
  const root = parseXml(`<a x="1 > 2" y='q"' z=bare><b/>t&lt;x&gt;<![CDATA[<c>]]> < d</a>`)
  const a = root.children[0] as ReturnType<typeof parseXml>
  assert.deepEqual(a.attrs, { x: '1 > 2', y: 'q"', z: 'bare' })
  assert.equal(textOf(a), 't<x><c> < d')
})

Deno.test('entities decode once, and bad code points become a replacement character', () => {
  assert.equal(decodeEntities('&amp;amp; &#65;&#x42; &rsquo; &nope; &#0; &#xD800;'), '&amp; AB \u2019 &nope; \ufffd \ufffd')
})

Deno.test('plain text drops tags, scripts, styles and control characters', () => {
  assert.equal(plainText('<style>p{}</style><p onclick="x()">Hi&nbsp;<img src=x onerror=alert(1)>there</p>\u0007', 100), 'Hi there')
  assert.equal(plainText('I <3 cats', 100), 'I <3 cats')
  assert.equal(plainText('\u202eevil', 100), 'evil')
})

Deno.test('only http and https links are kept', () => {
  assert.equal(safeLink('javascript:alert(1)', FEED), null)
  assert.equal(safeLink(' JaVaScRiPt:alert(1)', FEED), null)
  assert.equal(safeLink('data:text/html,x', FEED), null)
  assert.equal(safeLink('mailto:a@example.com', FEED), null)
  assert.equal(safeLink('https://user:pw@example.com/', FEED), null)
  assert.equal(safeLink('//cdn.example.com/x', FEED), 'https://cdn.example.com/x')
  assert.equal(safeLink('', FEED), null)
  assert.equal(safeLink(`https://example.com/${'x'.repeat(2100)}`, FEED), null)
})

Deno.test('dates in RSS and Atom formats are read, nonsense is null', () => {
  assert.equal(readDate('Sat, 12 Dec 2026 10:00:00 +0100'), '2026-12-12T09:00:00.000Z')
  assert.equal(readDate('2026-12-12T10:00:00Z'), '2026-12-12T10:00:00.000Z')
  assert.equal(readDate('Sat, 12 Dec 2026 10:00:00 CET'), '2026-12-12T10:00:00.000Z')
  assert.equal(readDate('soon'), null)
  assert.equal(readDate(''), null)
})

Deno.test("a publisher's home page leads to the feed it names", () => {
  const html = `<html><head><link rel="stylesheet" href="/s.css"><link rel="alternate" type="application/rss+xml" href="/rss"></head></html>`
  assert.equal(discoverFeed(html, 'https://news.example.com/'), 'https://news.example.com/rss')
  assert.equal(discoverFeed('<link rel="alternate" type="application/rss+xml" href="javascript:x">', FEED), null)
  assert.equal(discoverFeed('<html></html>', FEED), null)
})

Deno.test('profile lists are cleaned: http(s) only, no repeats, at most MAX_FEEDS', () => {
  const many = Array.from({ length: MAX_FEEDS + 10 }, (_, i) => `https://f${i}.example.com/rss`)
  assert.equal(feedUrls(many).length, MAX_FEEDS)
  assert.deepEqual(feedUrls([FEED, FEED, 'ftp://x.example.com/', 42, 'https://', null]), [FEED])
  assert.deepEqual(feedUrls({}), [])
})

// ---------- Fetching, with a pretend internet ----------

type Reply = () => Response
const body = (text: string, type = 'application/rss+xml; charset=utf-8'): Reply => () =>
  new Response(text, { headers: { 'content-type': type } })

function web(replies: Record<string, Reply>, dns: Record<string, string[]> = {}) {
  const visited: string[] = []
  const options: FetchOptions = {
    resolve: (host) => Promise.resolve(dns[host] ?? ['93.184.216.34']),
    fetch: (url) => {
      visited.push(url)
      return Promise.resolve(replies[url]?.() ?? new Response('', { status: 404 }))
    },
  }
  return { options, visited }
}

const message = (pattern: RegExp) => (error: unknown) => pattern.test((error as Error).message)

Deno.test('a feed is fetched and parsed', async () => {
  const { options } = web({ [FEED]: body(RSS) })
  const feed = await readFeed(FEED, options)
  assert.equal(feed.items.length, 3)
})

Deno.test('private, local and odd addresses are refused before anything is fetched', async () => {
  const { options, visited } = web({}, { 'inside.example.com': ['10.0.0.8'] })
  for (const url of [
    'http://localhost/feed', 'http://127.0.0.1/rss', 'http://[::1]/rss', 'http://169.254.169.254/latest/meta-data/',
    'http://router.local/rss', 'https://inside.example.com/rss',
  ]) {
    await assert.rejects(readFeed(url, options), message(/private network/), url)
  }
  for (const url of ['file:///etc/passwd', 'ftp://example.com/rss', 'http://example.com:8080/rss']) {
    await assert.rejects(readFeed(url, options), message(/http and https/), url)
  }
  assert.deepEqual(visited, [])
})

Deno.test('a redirect to a private address is not followed', async () => {
  const { options, visited } = web({
    [FEED]: () => new Response(null, { status: 301, headers: { location: 'http://192.168.1.1/rss' } }),
  })
  await assert.rejects(readFeed(FEED, options), message(/private network/))
  assert.deepEqual(visited, [FEED])
})

Deno.test('big responses are cut off at the size cap, slow ones time out', async () => {
  const items = Array.from({ length: 40 }, (_, i) => `<item><title>T${i}</title><link>https://n.example.com/${i}</link></item>`)
  const { options } = web({ [FEED]: body(`<rss><channel>${items.join('')}</channel></rss>`) })
  const feed = await readFeed(FEED, { ...options, maxBytes: 500 })
  assert.ok(feed.items.length > 0 && feed.items.length < 10)

  await assert.rejects(readFeed(FEED, { ...options, timeoutMs: 20, fetch: () => new Promise(() => {}) }), message(/too long/))
})

Deno.test('a home page is followed to its feed; pages without one and images say so', async () => {
  const home = 'https://news.example.com/'
  const { options, visited } = web({
    [home]: body('<!doctype html><html><head><link rel="alternate" type="application/atom+xml" href="/atom"></head></html>', 'text/html'),
    'https://news.example.com/atom': body(ATOM, 'application/atom+xml'),
    'https://plain.example.com/': body('<!doctype html><html><body>No feed</body></html>', 'text/html'),
    'https://img.example.com/x.png': body('PNG', 'image/png'),
    'https://json.example.com/': body('{"a":1}', 'application/json'),
  })
  const feed = await readFeed(home, options)
  assert.equal(feed.items[0].title, 'Hello world')
  assert.deepEqual(visited, [home, 'https://news.example.com/atom'])
  await assert.rejects(readFeed('https://plain.example.com/', options), message(/no RSS or Atom feed/))
  await assert.rejects(readFeed('https://img.example.com/x.png', options), message(/isn't an RSS or Atom feed/))
  await assert.rejects(readFeed('https://json.example.com/', options), message(/isn't an RSS or Atom feed/))
  await assert.rejects(readFeed('https://gone.example.com/', options), message(/error \(404\)/))
})

Deno.test('the charset in the XML declaration is used', async () => {
  const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><rss><channel><item><title>Caf'
  const bytes = new Uint8Array([...new TextEncoder().encode(xml), 0xe9, ...new TextEncoder().encode('</title><link>https://n.example.com/1</link></item></channel></rss>')])
  const { options } = web({ [FEED]: () => new Response(bytes, { headers: { 'content-type': 'application/xml' } }) })
  assert.equal((await readFeed(FEED, options)).items[0].title, 'Caf\u00e9')
})

// ---------- The cache ----------

const NOW = new Date('2026-12-12T12:00:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

function memoryStore(rows: CachedFeed[] = []) {
  const table = new Map(rows.map((r) => [r.url, r]))
  const saved: CachedFeed[][] = []
  return {
    table,
    saved,
    store: {
      load: (urls: string[]) => Promise.resolve(urls.flatMap((u) => (table.has(u) ? [table.get(u)!] : []))),
      save: (list: CachedFeed[]) => {
        saved.push(list)
        for (const r of list) table.set(r.url, r)
        return Promise.resolve()
      },
    },
  }
}

const row = (url: string, fetched: string, error: string | null = null): CachedFeed => ({
  url,
  title: 'Old',
  site: null,
  items: [{ title: 'Old headline', url: `${url}#old`, published: null, summary: null, image: null }],
  fetched_at: fetched,
  error,
})

Deno.test('copies are read again after a few hours, sooner after an error', () => {
  assert.equal(isStale(undefined, NOW), true)
  assert.equal(isStale(row(FEED, ago(STALE_MS - 1)), NOW), false)
  assert.equal(isStale(row(FEED, ago(STALE_MS)), NOW), true)
  assert.equal(isStale(row(FEED, ago(ERROR_RETRY_MS - 1), 'x'), NOW), false)
  assert.equal(isStale(row(FEED, ago(ERROR_RETRY_MS), 'x'), NOW), true)
  assert.equal(isStale(row(FEED, 'nonsense'), NOW), true)
})

Deno.test('fresh copies are served from the cache without fetching; stale and missing ones are read and saved', async () => {
  const fresh = 'https://fresh.example.com/rss'
  const old = 'https://old.example.com/rss'
  const { options, visited } = web({ [old]: body(RSS), [FEED]: body(ATOM, 'application/atom+xml') })
  const { store, saved } = memoryStore([row(fresh, ago(60_000)), row(old, ago(STALE_MS + 1))])
  const feeds = await freshFeeds([FEED, fresh, old], store, options, NOW)
  assert.deepEqual(feeds.map((f) => f.url), [FEED, fresh, old])
  assert.deepEqual(visited.sort(), [FEED, old].sort())
  assert.equal(feeds[1].title, 'Old')
  assert.equal(feeds[2].title, 'Example News')
  assert.equal(feeds[2].fetched_at, NOW.toISOString())
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].map((r) => r.url).sort(), [FEED, old].sort())
})

Deno.test('a failing feed keeps its last headlines and says what went wrong', async () => {
  const { options } = web({})
  const { store, table } = memoryStore([row(FEED, ago(STALE_MS + 1))])
  const [feed] = await freshFeeds([FEED], store, options, NOW)
  assert.equal(feed.error, 'The feed answered with an error (404).')
  assert.equal(feed.items[0].title, 'Old headline')
  assert.equal(table.get(FEED)!.fetched_at, NOW.toISOString())
})

Deno.test('nothing is fetched for an empty or unusable list, and a failed save still returns headlines', async () => {
  const { options, visited } = web({ [FEED]: body(RSS) })
  assert.deepEqual(await freshFeeds([], memoryStore().store, options, NOW), [])
  assert.deepEqual(await freshFeeds(['javascript:alert(1)'], memoryStore().store, options, NOW), [])
  assert.deepEqual(visited, [])
  const broken = { load: () => Promise.resolve([]), save: () => Promise.reject(new Error('db down')) }
  const [feed] = await freshFeeds([FEED], broken, options, NOW)
  assert.equal(feed.items.length, 3)
})
