/** What could be learned about a link. Any field the page didn't give is null. */
export interface LinkPreview {
  /** The link exactly as it was given. */
  url: string
  /** Where it ended up after redirects. */
  finalUrl: string
  /**
   * `read`: the page's text came through. `preview`: only a title, description or job fields.
   * `unavailable`: nothing but the link (see `reason`).
   */
  status: 'read' | 'preview' | 'unavailable'
  /** Why the page couldn't be read, in words the user can see. */
  reason: string | null
  title: string | null
  description: string | null
  image: string | null
  site: string | null
  author: string | null
  /** As the page writes it, usually an ISO date. */
  publishedAt: string | null
  /** Readable text, paragraphs separated by newlines. */
  text: string | null
  /** Set when the page describes a job posting. */
  job: JobDetails | null
}

export interface JobDetails {
  role: string | null
  company: string | null
  location: string | null
  salary: string | null
  /** Application deadline, YYYY-MM-DD. */
  deadline: string | null
}

/** A link that could not, or must not, be read. The message is safe to show the user. */
export class LinkError extends Error {
  constructor(
    message: string,
    readonly code: 'bad_url' | 'private_address' | 'unreachable' | 'timeout' | 'too_many_redirects' | 'http_error' | 'not_a_page',
  ) {
    super(message)
    this.name = 'LinkError'
  }
}
