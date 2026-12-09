import { fetchPage, type FetchOptions } from './fetch-page.ts'
import { parsePage } from './parse-page.ts'
import { LinkError, type LinkPreview } from './types.ts'

const WALLED = /(^|\.)(instagram|facebook|fb)\.(com|watch)$/
const LOGIN_PATH = /^\/(accounts\/login|login|checkpoint)/
const LOGIN_TITLE = /^(instagram|facebook|log ?in\b.*|login\b.*|error)$/i

/**
 * Reads what it can about a link. Always answers: a page that can't be read comes back as
 * `unavailable` with the link kept.
 */
export async function readLink(raw: string, options: FetchOptions = {}): Promise<LinkPreview> {
  const given = raw.trim()
  const bare = (finalUrl: string, reason: string): LinkPreview => ({
    url: given,
    finalUrl,
    status: 'unavailable',
    reason,
    title: null,
    description: null,
    image: null,
    site: siteName(finalUrl),
    author: null,
    publishedAt: null,
    text: null,
    job: null,
  })

  try {
    const { finalUrl, html } = await fetchPage(given, options)
    const url = new URL(finalUrl)
    const walled = WALLED.test(url.hostname)
    const loginWall = "The site asks readers to sign in, so only the link was kept."
    if (walled && LOGIN_PATH.test(url.pathname)) return bare(given, loginWall)

    const page = parsePage(html, finalUrl)
    if (walled) {
      // What these pages call text is menus and sign-in prompts.
      page.text = null
      if (!page.title || LOGIN_TITLE.test(page.title)) return bare(given, loginWall)
    }
    if (!page.title && !page.description && !page.text) return bare(finalUrl, 'The page had nothing readable on it.')
    return {
      url: given,
      finalUrl,
      status: page.text ? 'read' : 'preview',
      reason: null,
      ...page,
      site: page.site ?? siteName(finalUrl),
    }
  } catch (error) {
    if (error instanceof LinkError) return bare(given, error.message)
    return bare(given, "The page couldn't be read.")
  }
}

function siteName(url: string): string | null {
  try {
    const host = new URL(url).hostname.replace(/^(www|m)\./, '')
    if (/(^|\.)instagram\.com$/.test(host)) return 'Instagram'
    if (/(^|\.)(facebook\.com|fb\.com|fb\.watch)$/.test(host)) return 'Facebook'
    return host || null
  } catch {
    return null
  }
}
