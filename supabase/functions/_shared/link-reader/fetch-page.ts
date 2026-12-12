import { isIpAddress, isPublicAddress } from './address.ts'
import { LinkError } from './types.ts'

export interface FetchOptions {
  fetch?: (url: string, init: RequestInit) => Promise<Response>
  /** Looks up every IP address of a host name. */
  resolve?: (host: string) => Promise<string[]>
  timeoutMs?: number
  maxBytes?: number
  maxRedirects?: number
  /** The Accept header; web pages by default. */
  accept?: string
  /** Content types that may be read; web pages by default. */
  types?: RegExp
}

export interface FetchedPage {
  finalUrl: string
  html: string
  /** The response's content type. */
  type: string
}

const DEFAULTS = {
  timeoutMs: 10_000,
  maxBytes: 2_000_000,
  maxRedirects: 4,
  accept: 'text/html,application/xhtml+xml',
  types: /^\s*(text\/html|application\/xhtml\+xml)/i,
}

/** Parses a link and refuses everything but ordinary public web addresses. */
export function parseLink(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new LinkError("That doesn't look like a web link.", 'bad_url')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new LinkError('Only http and https links can be read.', 'bad_url')
  }
  if (url.username || url.password || url.port) {
    throw new LinkError("Links with a password or a port number can't be read.", 'bad_url')
  }
  return url
}

async function resolveWithDeno(host: string): Promise<string[]> {
  const lookups = await Promise.allSettled([Deno.resolveDns(host, 'A'), Deno.resolveDns(host, 'AAAA')])
  return lookups.flatMap((lookup) => (lookup.status === 'fulfilled' ? lookup.value : []))
}

/**
 * Refuses hosts that lead to a private address. `fetch` looks the name up again itself, so a
 * host that changes its answer in between isn't caught; Deno offers no way to pin the address.
 */
async function checkHost(url: URL, resolve: (host: string) => Promise<string[]>): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const refused = () => new LinkError("That link points to a private address, so it wasn't opened.", 'private_address')
  if (isIpAddress(host)) {
    if (!isPublicAddress(host)) throw refused()
    return
  }
  if (!host.includes('.') || /\.(localhost|local|internal)$/i.test(host)) throw refused()
  const addresses = await resolve(host)
  if (addresses.length === 0) throw new LinkError("That site couldn't be found.", 'unreachable')
  if (!addresses.every(isPublicAddress)) throw refused()
}

/** Fetches a web page, re-checking every redirect. Pages over the size limit are cut off. */
export async function fetchPage(raw: string, options: FetchOptions = {}): Promise<FetchedPage> {
  const { timeoutMs, maxBytes, maxRedirects, accept, types } = { ...DEFAULTS, ...options }
  const doFetch = options.fetch ?? fetch
  const resolve = options.resolve ?? resolveWithDeno

  const abort = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new LinkError('The site took too long to answer.', 'timeout'))
      abort.abort()
    }, timeoutMs)
  })

  const load = async (): Promise<FetchedPage> => {
    let url = parseLink(raw)
    for (let hop = 0; hop <= maxRedirects; hop++) {
      await checkHost(url, resolve)
      abort.signal.throwIfAborted()
      const response = await doFetch(url.href, {
        redirect: 'manual',
        signal: abort.signal,
        headers: {
          Accept: accept,
          'Accept-Language': 'en',
          'User-Agent': 'Mozilla/5.0 (compatible; LinkPreview/1.0)',
        },
      })
      const location = response.headers.get('location')
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel()
        let next: string
        try {
          next = new URL(location, url).href
        } catch {
          throw new LinkError('The link redirects to a broken address.', 'bad_url')
        }
        url = parseLink(next)
        continue
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new LinkError(`The site answered with an error (${response.status}).`, 'http_error')
      }
      const type = response.headers.get('content-type') ?? ''
      if (!types.test(type)) {
        await response.body?.cancel()
        throw new LinkError("The link isn't a web page.", 'not_a_page')
      }
      return { finalUrl: url.href, html: decode(await readUpTo(response, maxBytes), type), type }
    }
    throw new LinkError('The link redirects too many times.', 'too_many_redirects')
  }

  try {
    return await Promise.race([load(), timedOut])
  } catch (error) {
    if (error instanceof LinkError) throw error
    throw new LinkError("The site couldn't be reached.", 'unreachable')
  } finally {
    clearTimeout(timer)
  }
}

async function readUpTo(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) return new Uint8Array()
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (size < maxBytes) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value.subarray(0, maxBytes - size))
    size += chunks[chunks.length - 1].length
  }
  if (size >= maxBytes) await reader.cancel()
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/**
 * Uses the charset from the header, else from an XML declaration or the page's own meta tag,
 * else UTF-8.
 */
function decode(bytes: Uint8Array, contentType: string): string {
  const pattern = /charset\s*=\s*["']?([\w-]+)/i
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const xml = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([\w-]+)/i.exec(start)?.[1]
  const charset = pattern.exec(contentType)?.[1] ?? xml ?? pattern.exec(start)?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}
