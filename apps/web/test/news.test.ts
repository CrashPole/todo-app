import type { ItemRow } from '@kuteos/core'
import { describe, expect, it } from 'vitest'
import {
  activeNewsFilter,
  ageText,
  failingFeeds,
  FILTER_NEWS,
  FILTER_NEWSLETTERS,
  filterHeadlines,
  headlines,
  hostName,
  isNewsletterFeed,
  type NewsFeed,
  readFeeds,
  readNews,
  savedLinks,
  sourceName,
  SUGGESTED_FEEDS,
  suggestionName,
  webLink,
} from '../src/lib/news.ts'

const feed = (url: string, items: Partial<NewsFeed['items'][number]>[], extra: Partial<NewsFeed> = {}): NewsFeed => ({
  url,
  title: null,
  site: null,
  fetched_at: '2026-12-12T10:00:00Z',
  error: null,
  items: items.map((i, n) => ({ title: `T${n}`, url: `${url}#${n}`, published: null, summary: null, image: null, ...i })),
  ...extra,
})

describe('webLink', () => {
  it('keeps only http and https links', () => {
    expect(webLink('https://a.example.com/x')).toBe('https://a.example.com/x')
    expect(webLink('http://a.example.com')).toBe('http://a.example.com/')
    expect(webLink('javascript:alert(1)')).toBeNull()
    expect(webLink('data:text/html,hi')).toBeNull()
    expect(webLink('/relative')).toBeNull()
    expect(webLink(42)).toBeNull()
  })
})

describe('readNews', () => {
  it('reads the function answer and drops anything unsafe or malformed', () => {
    const feeds = readNews({
      feeds: [
        {
          url: 'https://a.example.com/rss',
          title: ' A ',
          site: 'javascript:x',
          fetched_at: '2026-12-12T10:00:00Z',
          error: null,
          items: [
            { title: 'Good', url: 'https://a.example.com/1', published: '2026-12-12T09:00:00Z', summary: 'S', image: 'https://a.example.com/thumb.jpg' },
            { title: 'Bad link', url: 'javascript:alert(1)' },
            { title: '', url: 'https://a.example.com/2' },
            { title: 'Bad date', url: 'https://a.example.com/3', published: 'soon', image: 'javascript:alert(1)' },
            null,
          ],
        },
        { url: 'file:///etc/passwd', items: [] },
        'nonsense',
      ],
    })!
    expect(feeds).toHaveLength(1)
    expect(feeds[0].title).toBe('A')
    expect(feeds[0].site).toBeNull()
    expect(feeds[0].items.map((i) => i.title)).toEqual(['Good', 'Bad date'])
    expect(feeds[0].items[0].image).toBe('https://a.example.com/thumb.jpg')
    expect(feeds[0].items[1].image).toBeNull()
    expect(feeds[0].items[1].published).toBeNull()
  })

  it('is null for anything that is not an answer', () => {
    expect(readNews(null)).toBeNull()
    expect(readNews({ error: 'x' })).toBeNull()
    expect(readNews({ feeds: [] })).toEqual([])
    expect(readFeeds('x')).toEqual([])
  })
})

describe('headlines', () => {
  const a = feed('https://a.example.com/rss', [
    { published: '2026-12-12T08:00:00Z' },
    { published: null },
    { url: 'https://shared.example.com/story', published: '2026-12-12T07:00:00Z' },
  ], { title: 'Alpha' })
  const b = feed('https://b.example.com/rss', [
    { published: '2026-12-12T09:00:00Z' },
    { url: 'https://shared.example.com/story', published: '2026-12-12T07:00:00Z' },
  ], { site: 'https://www.beta.example.com/' })
  const gone = feed('https://gone.example.com/rss', [{ published: '2026-12-12T11:00:00Z' }])

  it('merges followed feeds newest first, undated last, without repeats', () => {
    const list = headlines([a, b, gone], [a.url, b.url])
    expect(list.map((h) => h.url)).toEqual([
      `${b.url}#0`,
      `${a.url}#0`,
      'https://shared.example.com/story',
      `${a.url}#1`,
    ])
    expect(list[0].source).toBe('beta.example.com')
    expect(list[1].source).toBe('Alpha')
    expect(list[0].feed).toBe(b.url)
  })

  it('keeps the first few', () => {
    expect(headlines([a, b], [a.url, b.url], 2)).toHaveLength(2)
    expect(headlines([a, b], [])).toEqual([])
  })
})

describe('names and times', () => {
  it('names a feed by its title, else its host', () => {
    expect(sourceName({ title: 'X', site: null, url: 'https://x.example.com/' })).toBe('X')
    expect(sourceName({ title: null, site: null, url: 'https://www.x.example.com/rss' })).toBe('x.example.com')
    expect(hostName('nonsense')).toBe('nonsense')
    expect(suggestionName(SUGGESTED_FEEDS[0].url)).toBe(SUGGESTED_FEEDS[0].name)
    expect(suggestionName('https://other.example.com/')).toBeNull()
  })

  it('every suggestion is an https feed address', () => {
    for (const s of SUGGESTED_FEEDS) expect(webLink(s.url)).toMatch(/^https:\/\//)
  })

  it('says how old a headline is', () => {
    const now = new Date('2026-12-12T12:00:00Z')
    expect(ageText(null, now)).toBeNull()
    expect(ageText('soon', now)).toBeNull()
    expect(ageText('2026-12-12T11:59:40Z', now)).toBe('Just now')
    expect(ageText('2026-12-12T11:35:00Z', now)).toBe('25 min ago')
    expect(ageText('2026-12-12T09:00:00Z', now)).toBe('3 h ago')
    expect(ageText('2026-12-11T09:00:00Z', now)).toBe('Yesterday')
    expect(ageText('2026-12-01T09:00:00Z', now, 'UTC')).toBe('1 Dec')
  })
})

describe('reading list and failures', () => {
  it('knows which links are already on the reading list', () => {
    const items = [
      { kind: 'article', data: { url: 'https://a.example.com/1' } },
      { kind: 'quote', data: { url: 'https://a.example.com/2' } },
      { kind: 'article', data: { url: null } },
    ] as unknown as ItemRow[]
    expect([...savedLinks(items)]).toEqual(['https://a.example.com/1'])
  })

  it('lists feeds that could not be read, by name', () => {
    const broken = feed('https://feeds.bbci.co.uk/news/rss.xml', [], { error: 'Too slow' })
    const other = feed('https://c.example.com/rss', [], { error: 'Gone' })
    expect(failingFeeds([broken, other], [broken.url])).toEqual([{ name: 'BBC News', error: 'Too slow' }])
  })

  it('distinguishes Substack and newsletter feeds from regular news outlets', () => {
    expect(isNewsletterFeed(feed('https://example.substack.com/feed', []))).toBe(true)
    expect(isNewsletterFeed(feed('https://updates.beehiiv.com/rss', []))).toBe(true)
    expect(isNewsletterFeed(feed('https://buttondown.com/writer/rss', []))).toBe(true)
    expect(
      isNewsletterFeed(
        feed('https://newsletter.example.org/feed', [
          { url: 'https://newsletter.example.org/p/issue-42' },
          { url: 'https://newsletter.example.org/p/issue-41' },
          { url: 'https://newsletter.example.org/podcast/ep-1' },
        ]),
      ),
    ).toBe(true)
    expect(isNewsletterFeed(feed('https://feeds.bbci.co.uk/news/rss.xml', [{ url: 'https://www.bbc.co.uk/news/world-1' }]))).toBe(false)
  })

  it('filters News vs Newsletters and resets stale filters cleanly when feeds change', () => {
    const bbc = feed('https://feeds.bbci.co.uk/news/rss.xml', [{ url: 'https://www.bbc.co.uk/news/1', title: 'World' }])
    const acx = feed('https://astralcodexten.substack.com/feed', [{ url: 'https://astralcodexten.substack.com/p/post-1', title: 'Essay' }])
    const all = headlines([bbc, acx], [bbc.url, acx.url])
    const sources = [
      { url: bbc.url, newsletter: false },
      { url: acx.url, newsletter: true },
    ]
    const newsletterUrls = new Set([acx.url])

    expect(activeNewsFilter(FILTER_NEWS, sources)).toBe(FILTER_NEWS)
    expect(activeNewsFilter(FILTER_NEWSLETTERS, sources)).toBe(FILTER_NEWSLETTERS)
    expect(activeNewsFilter(acx.url, sources)).toBe(acx.url)
    expect(filterHeadlines(all, FILTER_NEWS, newsletterUrls).map((h) => h.title)).toEqual(['World'])
    expect(filterHeadlines(all, FILTER_NEWSLETTERS, newsletterUrls).map((h) => h.title)).toEqual(['Essay'])
    expect(filterHeadlines(all, acx.url, newsletterUrls).map((h) => h.title)).toEqual(['Essay'])
    expect(filterHeadlines(all, null, newsletterUrls)).toHaveLength(2)

    // When newsletters are unfollowed (only news remains), kind and deleted-feed filters fall back to All.
    const newsOnly = [{ url: bbc.url, newsletter: false }]
    expect(activeNewsFilter(FILTER_NEWSLETTERS, newsOnly)).toBeNull()
    expect(activeNewsFilter(FILTER_NEWS, newsOnly)).toBeNull()
    expect(activeNewsFilter(acx.url, newsOnly)).toBeNull()
  })
})
