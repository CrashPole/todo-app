import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import type { JobDetails, LinkPreview } from './types.ts'

const MAX_TEXT = 20_000
const MIN_ARTICLE = 200

type Json = Record<string, unknown>
export type PageContent = Pick<
  LinkPreview,
  'title' | 'description' | 'image' | 'site' | 'author' | 'publishedAt' | 'text' | 'job'
>

/** Reads a page's metadata, its readable text and, for a job posting, the job's details. */
export function parsePage(html: string, pageUrl: string): PageContent {
  const document = parseDocument(html)
  const meta = readMeta(document)
  const nodes = readJsonLd(document)
  const posting = nodes.find((node) => hasType(node, /^JobPosting$/))
  const article = nodes.find((node) => hasType(node, /(Article|BlogPosting)$/))
  const job = posting ? readJob(posting) : null

  const title = str(article?.headline) ?? meta('og:title', 'twitter:title') ?? clean(document.querySelector('title')?.textContent)
  return {
    title: job?.role ? [job.role, job.company].filter(Boolean).join(' at ') : title,
    description: meta('og:description', 'twitter:description', 'description') ?? str(article?.description),
    image: webUrl(meta('og:image', 'og:image:url', 'twitter:image') ?? imageOf(article?.image), pageUrl),
    site: meta('og:site_name') ?? nameOf(article?.publisher),
    // Some sites put a profile link in article:author, which isn't a name.
    author: nameOf(article?.author) ?? notUrl(meta('author')) ?? notUrl(meta('article:author')),
    publishedAt: str(article?.datePublished) ?? meta('article:published_time'),
    text: posting ? htmlToText(str(posting.description) ?? '') : readText(document), // last: it changes the document
    job,
  }
}

/** The little of the DOM used here; linkedom's own types need the browser library. */
interface PageElement {
  textContent: string | null
  getAttribute(name: string): string | null
  remove(): void
}
interface PageDocument {
  body: PageElement | null
  querySelector(selector: string): PageElement | null
  querySelectorAll(selector: string): Iterable<PageElement>
}

function parseDocument(html: string): PageDocument {
  const page = /<html[\s>]/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`
  return (parseHTML(page) as unknown as { document: PageDocument }).document
}

function readMeta(document: PageDocument) {
  const values = new Map<string, string>()
  for (const tag of document.querySelectorAll('meta')) {
    const key = (tag.getAttribute('property') ?? tag.getAttribute('name'))?.toLowerCase()
    const value = clean(tag.getAttribute('content'))
    if (key && value && !values.has(key)) values.set(key, value)
  }
  return (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = values.get(key)
      if (value) return value
    }
    return null
  }
}

function readJsonLd(document: PageDocument): Json[] {
  const nodes: Json[] = []
  const collect = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(collect)
    else if (isObject(value)) {
      nodes.push(value)
      collect(value['@graph'])
    }
  }
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      collect(JSON.parse(script.textContent ?? ''))
    } catch {
      // A broken block is common; the rest of the page still counts.
    }
  }
  return nodes
}

function readJob(posting: Json): JobDetails {
  const deadline = /^\d{4}-\d{2}-\d{2}/.exec(str(posting.validThrough) ?? '')
  return {
    role: str(posting.title),
    company: nameOf(posting.hiringOrganization),
    location: readLocation(posting),
    salary: readSalary(posting.baseSalary),
    deadline: deadline ? deadline[0] : null,
  }
}

function readLocation(posting: Json): string | null {
  const places = list(posting.jobLocation).map((place) => {
    if (!isObject(place)) return str(place)
    const address = place.address
    if (!isObject(address)) return str(address) ?? str(place.name)
    const parts = [str(address.addressLocality), str(address.addressRegion), nameOf(address.addressCountry)]
    return [...new Set(parts.filter(Boolean))].join(', ') || null
  })
  if (list(posting.jobLocationType).includes('TELECOMMUTE')) places.push('remote')
  return [...new Set(places.filter(Boolean))].join('; ') || null
}

function readSalary(salary: unknown): string | null {
  if (!isObject(salary)) return str(salary)
  const value = isObject(salary.value) ? salary.value : salary
  const range = [str(value.minValue), str(value.maxValue)].filter((part) => part !== null)
  const amount = range.length > 0 ? [...new Set(range)].join('–') : str(value.value)
  if (!amount) return null
  const unit = str(value.unitText) ?? str(salary.unitText)
  return [str(salary.currency), amount, unit && `per ${unit.toLowerCase()}`].filter(Boolean).join(' ')
}

function readText(document: PageDocument): string | null {
  try {
    // deno-lint-ignore no-explicit-any
    const article = new Readability(document as any).parse()
    const text = htmlToText(article?.content ?? '')
    return text && text.length >= MIN_ARTICLE ? text : null
  } catch {
    return null
  }
}

function htmlToText(html: string): string | null {
  const spaced = html.replace(/<\/(p|h[1-6]|li|ul|ol|blockquote|div|pre|tr)>|<br\s*\/?>/gi, '$&\n')
  const document = parseDocument(spaced)
  for (const element of document.querySelectorAll('script, style')) element.remove()
  const lines = (document.body?.textContent ?? '').split('\n').map((line) => line.replace(/\s+/g, ' ').trim())
  return lines.filter(Boolean).join('\n').slice(0, MAX_TEXT) || null
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]
}

function hasType(node: Json, pattern: RegExp): boolean {
  return list(node['@type']).some((type) => typeof type === 'string' && pattern.test(type))
}

function clean(value: string | null | undefined): string | null {
  return value?.replace(/\s+/g, ' ').trim() || null
}

function str(value: unknown): string | null {
  if (typeof value === 'number') return String(value)
  return typeof value === 'string' ? clean(value) : null
}

/** The name in a string, an object with a `name`, or a list of either. */
function nameOf(value: unknown): string | null {
  const names = list(value).map((entry) => (isObject(entry) ? str(entry.name) : notUrl(str(entry))))
  return names.filter(Boolean).join(', ') || null
}

function imageOf(value: unknown): string | null {
  const [first] = list(value)
  return isObject(first) ? str(first.url) : str(first)
}

function notUrl(value: string | null): string | null {
  return value && /^https?:/i.test(value) ? null : value
}

function webUrl(value: string | null, base: string): string | null {
  if (!value) return null
  try {
    const url = new URL(value, base)
    return /^https?:$/.test(url.protocol) ? url.href : null
  } catch {
    return null
  }
}
