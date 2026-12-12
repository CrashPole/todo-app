// Reads RSS 2.0, RSS 1.0 (RDF) and Atom feeds into plain headlines.
//
// Feeds are untrusted. The small XML reader below never expands entities from a DOCTYPE and
// never runs anything; every title and summary comes out as plain text (tags stripped, entities
// decoded), and only http and https links are kept. The app shows them as text, not HTML.

export interface Headline {
  title: string
  url: string
  /** ISO time, or null when the feed gives none it can be read from. */
  published: string | null
  /** A short plain-text summary, or null. */
  summary: string | null
  /** An http(s) thumbnail URL from the feed (or article metadata), or null. */
  image: string | null
}

export interface ParsedFeed {
  title: string | null
  /** The publisher's own site. */
  site: string | null
  items: Headline[]
}

export const MAX_ITEMS = 30
export const MAX_TITLE = 300
export const MAX_SUMMARY = 300
export const MAX_URL = 2000

// ---------- A small, forgiving XML reader ----------

export interface XmlNode {
  /** Lower-cased, with any prefix, e.g. "item", "atom:link", "dc:date". */
  name: string
  attrs: Record<string, string>
  children: (XmlNode | string)[]
}

const MAX_NODES = 50_000
const MAX_DEPTH = 64

/**
 * Reads XML into a tree. Never throws: broken or cut-off input gives whatever came before the
 * break. Comments, processing instructions and DOCTYPEs (with any entities they declare) are
 * skipped; CDATA is kept as text.
 */
export function parseXml(src: string): XmlNode {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] }
  const stack: XmlNode[] = [root]
  let nodes = 0
  let i = 0
  const skipTo = (marker: string, from: number) => {
    const end = src.indexOf(marker, from)
    return end === -1 ? src.length : end + marker.length
  }
  while (i < src.length) {
    const top = stack[stack.length - 1]
    const lt = src.indexOf('<', i)
    if (lt === -1) {
      top.children.push(decodeEntities(src.slice(i)))
      break
    }
    if (lt > i) top.children.push(decodeEntities(src.slice(i, lt)))
    if (src.startsWith('<!--', lt)) {
      i = skipTo('-->', lt + 4)
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9)
      top.children.push(src.slice(lt + 9, end === -1 ? src.length : end))
      i = end === -1 ? src.length : end + 3
    } else if (src.startsWith('<?', lt)) {
      i = skipTo('?>', lt + 2)
    } else if (src.startsWith('<!', lt)) {
      const close = src.indexOf('>', lt)
      const bracket = src.indexOf('[', lt)
      i = bracket !== -1 && (close === -1 || bracket < close) ? skipTo(']>', bracket) : close === -1 ? src.length : close + 1
    } else {
      const end = tagEnd(src, lt + 1)
      const inner = src.slice(lt + 1, end)
      i = end + 1
      const close = /^\/\s*([A-Za-z_][\w.:-]*)\s*$/.exec(inner)
      if (close) {
        const name = close[1].toLowerCase()
        const at = stack.map((n) => n.name).lastIndexOf(name)
        if (at > 0) stack.length = at
        continue
      }
      const open = /^([A-Za-z_][\w.:-]*)([\s\S]*?)(\/?)\s*$/.exec(inner)
      if (!open) {
        top.children.push('<')
        i = lt + 1
        continue
      }
      if (++nodes > MAX_NODES) break
      const node: XmlNode = { name: open[1].toLowerCase(), attrs: readAttrs(open[2]), children: [] }
      top.children.push(node)
      if (!open[3] && stack.length < MAX_DEPTH) stack.push(node)
    }
  }
  return root
}

/** Where a tag that starts at `from` ends (its `>`), skipping quoted attribute values. */
function tagEnd(src: string, from: number): number {
  let quote = ''
  for (let i = from; i < src.length; i++) {
    const c = src[i]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '>') {
      return i
    }
  }
  return src.length
}

function readAttrs(text: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/g
  for (const m of text.matchAll(pattern)) {
    const name = m[1].toLowerCase()
    if (!(name in attrs)) attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '')
  }
  return attrs
}

// The XML five, plus the HTML names feeds use most (escaped HTML in titles and summaries).
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '\u2013', mdash: '\u2014', hellip: '\u2026', lsquo: '\u2018', rsquo: '\u2019',
  ldquo: '\u201c', rdquo: '\u201d', laquo: '\u00ab', raquo: '\u00bb', bull: '\u2022',
  middot: '\u00b7', copy: '\u00a9', reg: '\u00ae', trade: '\u2122', euro: '\u20ac',
  pound: '\u00a3', eacute: '\u00e9', egrave: '\u00e8', euml: '\u00eb', iuml: '\u00ef',
  ouml: '\u00f6', uuml: '\u00fc', auml: '\u00e4', aacute: '\u00e1', oacute: '\u00f3',
  ccedil: '\u00e7', szlig: '\u00df',
}

/** Decodes character references once. Unknown names are left as they are. */
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (whole, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? NAMED[ref] ?? whole
    const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    const ok = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
    return ok ? String.fromCodePoint(code) : '\ufffd'
  })
}

/** All the text inside a node, in order. */
export function textOf(node: XmlNode | undefined): string {
  if (!node) return ''
  return node.children.map((c) => (typeof c === 'string' ? c : textOf(c))).join('')
}

/**
 * Plain text from a feed field that may hold escaped HTML: tags (and the insides of script and
 * style) removed, entities decoded, whitespace and control characters folded, cut to `max`.
 */
export function plainText(raw: string, max: number): string {
  let text = raw
  if (/<[A-Za-z!/]/.test(text)) {
    text = text
      .replace(/<(script|style)\b[\s\S]*?(<\/\1\s*>|$)/gi, ' ')
      .replace(/<!--[\s\S]*?(-->|$)/g, ' ')
      .replace(/<\/?[A-Za-z][^>]*(>|$)/g, ' ')
  }
  text = decodeEntities(text)
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}\u2026`
}

/** An http(s) link, made absolute against `base`, or null for anything else. */
export function safeLink(raw: string | null | undefined, base: string): string | null {
  const text = (raw ?? '').trim()
  if (!text) return null
  try {
    const url = new URL(text, base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (url.username || url.password) return null
    return url.href.length <= MAX_URL ? url.href : null
  } catch {
    return null
  }
}

/** An ISO time from an RSS (RFC 822) or Atom (RFC 3339) date, or null. */
export function readDate(raw: string): string | null {
  const text = raw.trim()
  if (!text) return null
  let t = Date.parse(text)
  // Zones like "CET" or "AEST" that Date.parse doesn't know: read the time as UTC.
  if (Number.isNaN(t)) t = Date.parse(text.replace(/\s+[A-Z]{2,5}$/, ' GMT'))
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

// ---------- Feeds ----------

const local = (name: string) => name.slice(name.indexOf(':') + 1)
const elements = (node: XmlNode) => node.children.filter((c): c is XmlNode => typeof c !== 'string')
const kids = (node: XmlNode, name: string) => elements(node).filter((c) => c.name === name)
const kid = (node: XmlNode, ...names: string[]) => {
  for (const name of names) {
    const found = elements(node).find((c) => c.name === name)
    if (found) return found
  }
  return undefined
}
const localKids = (node: XmlNode, name: string) => elements(node).filter((c) => local(c.name) === name)
const localKid = (node: XmlNode, ...names: string[]) => {
  for (const name of names) {
    const found = elements(node).find((c) => local(c.name) === name)
    if (found) return found
  }
  return undefined
}

const optional = (text: string) => text || null

/** The headlines in a feed, or null when the text isn't an RSS or Atom feed. */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed | null {
  const root = elements(parseXml(xml))[0]
  if (!root) return null
  const kind = local(root.name)
  if (kind === 'rss' || kind === 'rdf') {
    const channel = kid(root, 'channel') ?? root
    const items = kind === 'rss' ? kids(channel, 'item') : [...kids(root, 'item'), ...kids(channel, 'item')]
    return finish({
      title: optional(plainText(textOf(kid(channel, 'title')), MAX_TITLE)),
      site: safeLink(textOf(kid(channel, 'link')), feedUrl),
      items: items.map((item) => rssItem(item, feedUrl)),
    })
  }
  if (kind === 'feed') {
    return finish({
      title: optional(plainText(textOf(localKid(root, 'title')), MAX_TITLE)),
      site: atomLink(root, feedUrl),
      items: localKids(root, 'entry').map((entry) => atomEntry(entry, feedUrl)),
    })
  }
  return null
}

function finish(feed: { title: string | null; site: string | null; items: (Headline | null)[] }): ParsedFeed {
  const seen = new Set<string>()
  const items: Headline[] = []
  for (const item of feed.items) {
    if (!item || seen.has(item.url)) continue
    seen.add(item.url)
    items.push(item)
    if (items.length === MAX_ITEMS) break
  }
  return { title: feed.title, site: feed.site, items }
}

const IMAGE_EXT = /\.(?:jpe?g|png|webp|gif|avif)(?:[?#]|$)/i
const TRACKER_IMG = /(?:feedburner\.com\/~|doubleclick\.net|pixel\.|1x1|spacer\.gif|blank\.gif|clear\.gif|\/tracker)/i

function isImageType(type: string | undefined, url: string): boolean {
  if (type) return /^image\//i.test(type) && !/^image\/svg/i.test(type)
  return IMAGE_EXT.test(url)
}

function pickBestMedia(nodes: XmlNode[], base: string): string | null {
  let bestUrl: string | null = null
  let bestWidth = -1
  for (const n of nodes) {
    const rawUrl = n.attrs.url || n.attrs.href
    if (!rawUrl) continue
    if (n.name === 'media:content') {
      const medium = (n.attrs.medium ?? '').toLowerCase()
      if (medium && medium !== 'image') continue
      if (!medium && !isImageType(n.attrs.type, rawUrl)) continue
    }
    const url = safeLink(rawUrl, base)
    if (!url || TRACKER_IMG.test(url)) continue
    const w = Number.parseInt(n.attrs.width ?? '', 10)
    const width = Number.isFinite(w) ? w : 0
    if (bestUrl === null || width > bestWidth) {
      bestUrl = url
      bestWidth = width
    }
  }
  return bestUrl
}

function firstHtmlImage(rawHtmlFields: readonly string[], base: string): string | null {
  for (const raw of rawHtmlFields) {
    if (!raw) continue
    const decoded = raw.includes('&lt;') ? decodeEntities(raw) : raw
    for (const m of decoded.matchAll(/<img\b([^>]*)>/gi)) {
      const attrs = readAttrs(m[1])
      const w = Number.parseInt(attrs.width ?? '', 10)
      const h = Number.parseInt(attrs.height ?? '', 10)
      if ((Number.isFinite(w) && w <= 2) || (Number.isFinite(h) && h <= 2)) continue
      const candidate = attrs.src || attrs['data-src'] || ''
      if (!candidate || /\.svg(?:[?#]|$)/i.test(candidate) || TRACKER_IMG.test(candidate)) continue
      const url = safeLink(candidate, base)
      if (url) return url
    }
  }
  return null
}

/** Extracts a safe thumbnail URL from RSS/Atom media elements, enclosures, or embedded <img>. */
export function extractImage(node: XmlNode, base: string, rawHtmlFields: readonly string[]): string | null {
  const groups = kids(node, 'media:group')
  const media = [...kids(node, 'media:content'), ...groups.flatMap((g) => kids(g, 'media:content'))]
  const thumbs = [
    ...kids(node, 'media:thumbnail'),
    ...groups.flatMap((g) => kids(g, 'media:thumbnail')),
    ...media.flatMap((m) => kids(m, 'media:thumbnail')),
  ]
  const fromThumb = pickBestMedia(thumbs, base)
  if (fromThumb) return fromThumb

  const fromMedia = pickBestMedia(media, base)
  if (fromMedia) return fromMedia

  for (const enc of kids(node, 'enclosure')) {
    const rawUrl = enc.attrs.url
    if (rawUrl && isImageType(enc.attrs.type, rawUrl)) {
      const url = safeLink(rawUrl, base)
      if (url && !TRACKER_IMG.test(url)) return url
    }
  }

  for (const link of localKids(node, 'link')) {
    const rel = (link.attrs.rel ?? '').toLowerCase()
    const rawUrl = link.attrs.href
    if (rel === 'enclosure' && rawUrl && isImageType(link.attrs.type, rawUrl)) {
      const url = safeLink(rawUrl, base)
      if (url && !TRACKER_IMG.test(url)) return url
    }
  }

  const itunes = kid(node, 'itunes:image')
  if (itunes?.attrs.href) {
    const url = safeLink(itunes.attrs.href, base)
    if (url) return url
  }

  const imageNode = kid(node, 'image')
  if (imageNode) {
    const url = safeLink(imageNode.attrs.url || textOf(kid(imageNode, 'url')) || textOf(imageNode), base)
    if (url) return url
  }

  return firstHtmlImage(rawHtmlFields, base)
}

/** Extracts og:image or twitter:image from an article's HTML <head>, or null. */
export function extractMetaImage(html: string, pageUrl: string): string | null {
  const head = html.slice(0, 48_000)
  for (const m of head.matchAll(/<meta\b([^>]*)>/gi)) {
    const attrs = readAttrs(m[1])
    const key = (attrs.property || attrs.name || '').toLowerCase()
    if (
      key === 'og:image' ||
      key === 'og:image:url' ||
      key === 'og:image:secure_url' ||
      key === 'twitter:image' ||
      key === 'twitter:image:src'
    ) {
      const url = safeLink(attrs.content, pageUrl)
      if (url && !TRACKER_IMG.test(url)) return url
    }
  }
  return null
}

function rssItem(item: XmlNode, base: string): Headline | null {
  const title = plainText(textOf(kid(item, 'title')), MAX_TITLE)
  const guid = kid(item, 'guid')
  const permalink = guid && guid.attrs.ispermalink !== 'false' ? safeLink(textOf(guid), base) : null
  const atom = kids(item, 'atom:link').find((l) => !l.attrs.rel || l.attrs.rel === 'alternate')
  const url = safeLink(textOf(kid(item, 'link')), base) ?? permalink ?? safeLink(atom?.attrs.href, base)
  if (!title || !url) return null
  const date = textOf(kid(item, 'pubdate', 'dc:date', 'atom:updated', 'atom:published'))
  const descRaw = textOf(kid(item, 'description'))
  const encodedRaw = textOf(kid(item, 'content:encoded'))
  const summary = plainText(descRaw || encodedRaw, MAX_SUMMARY)
  const image = extractImage(item, url, [descRaw, encodedRaw])
  return { title, url, published: readDate(date), summary: optional(summary), image }
}

/** An Atom element's page link: rel="alternate" (or no rel), HTML first. */
function atomLink(node: XmlNode, base: string): string | null {
  const links = localKids(node, 'link').filter((l) => l.attrs.href && (!l.attrs.rel || l.attrs.rel === 'alternate'))
  const best = links.find((l) => !l.attrs.type || /html/i.test(l.attrs.type)) ?? links[0]
  return safeLink(best?.attrs.href, base)
}

function atomEntry(entry: XmlNode, base: string): Headline | null {
  const title = plainText(textOf(localKid(entry, 'title')), MAX_TITLE)
  const url = atomLink(entry, base)
  if (!title || !url) return null
  const date = textOf(localKid(entry, 'published', 'updated', 'issued', 'modified'))
  const summaryRaw = textOf(localKid(entry, 'summary'))
  const contentRaw = textOf(localKid(entry, 'content'))
  const summary = plainText(summaryRaw || contentRaw, MAX_SUMMARY)
  const image = extractImage(entry, url, [contentRaw, summaryRaw])
  return { title, url, published: readDate(date), summary: optional(summary), image }
}

/**
 * The feed a web page points to with <link rel="alternate" type="application/rss+xml"> (or
 * Atom), for when someone enters a publisher's home page instead of its feed.
 */
export function discoverFeed(html: string, pageUrl: string): string | null {
  for (const m of html.matchAll(/<link\b([^>]*)>/gi)) {
    const attrs = readAttrs(m[1])
    const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
    if (rel.includes('alternate') && /^application\/(rss|atom)\+xml/i.test(attrs.type ?? '')) {
      const url = safeLink(attrs.href, pageUrl)
      if (url) return url
    }
  }
  return null
}

/** True when a body looks like an HTML page rather than XML. */
export function looksLikeHtml(text: string, type: string): boolean {
  return /text\/html/i.test(type) || /^\s*(<!doctype html|<html[\s>])/i.test(text.slice(0, 1000))
}
