// Shared parser for `profiles.research_interests` across papers, shelf-suggest, and spotify.
// Strips ORCID iDs, list markers and duplicates consistently so every recommender reads the same topics.

export const ORCID_RE = /^(https?:\/\/orcid\.org\/)?\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i

export interface ParseInterestsOptions {
  /** Maximum number of interests to keep. */
  max?: number
  /** Minimum character length of each interest. */
  minLen?: number
  /** Maximum character length of each interest (longer ones are clipped if `clip` is true, else dropped). */
  maxLen?: number
  /** When true, clip entries over `maxLen` instead of dropping them. */
  clip?: boolean
  /** When true, also split on inline bullets (`•`, `·`) and all commas regardless of word count. */
  splitList?: boolean
}

/**
 * Extracts clean, deduplicated interest phrases from the free-text `research_interests` setting.
 * ORCID iDs are always stripped so they are never sent as search terms.
 */
export function parseInterests(text: string, options: ParseInterestsOptions = {}): string[] {
  const { max = 4, minLen = 2, maxLen = 200, clip = true, splitList = false } = options
  const terms: string[] = []
  const seen = new Set<string>()
  const primarySplit = splitList ? /[\r\n,;•·]+/ : /[\r\n;]+/

  for (const raw of text.split(primarySplit)) {
    // A bullet may touch its text ("•stoicism"); a list number needs a space after it, so "1.5 °C warming" stays whole.
    const clean = raw.replace(/^\s*(?:[-*•]+\s*|\d+[.)]\s+)/, '').trim()
    if (!clean) continue
    let parts: string[] = [clean]
    if (!splitList) {
      const commaParts = clean.split(',').map((p) => p.trim()).filter(Boolean)
      const short = commaParts.length > 1 && commaParts.every((p) => p.split(/\s+/).length <= 4)
      if (short) parts = commaParts
    }
    for (const part of parts) {
      let term = part.replace(/["“”]/g, '').replace(/\s+/g, ' ').trim()
      if (ORCID_RE.test(term)) continue
      if (term.length > maxLen) {
        if (!clip) continue
        term = term.slice(0, maxLen)
      }
      if (term.length < minLen || ORCID_RE.test(term)) continue
      const key = term.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      terms.push(term)
      if (terms.length >= max) return terms
    }
  }
  return terms
}
