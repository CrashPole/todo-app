/**
 * An error whose message is safe and useful to show the user. It is stored in
 * `captures.error` and returned by the function. Anything else is wrapped in one.
 */
export class ProcessError extends Error {
  constructor(
    message: string,
    /** HTTP status the function answers with. */
    readonly httpStatus = 500,
    /** Stable code the app can branch on. */
    readonly code:
      | 'bad_request'
      | 'unauthorized'
      | 'not_found'
      | 'busy'
      | 'daily_limit'
      | 'not_supported'
      | 'sorter_failed'
      | 'save_failed'
      | 'internal' = 'internal',
  ) {
    super(message)
    this.name = 'ProcessError'
  }
}

export function toProcessError(error: unknown): ProcessError {
  if (error instanceof ProcessError) return error
  const detail = error instanceof Error ? error.message : String(error)
  return new ProcessError(`Something went wrong while sorting this dump: ${detail}`, 500, 'internal')
}

/** The sorter ran out of room for its answer: the dump made too many items for one sort. */
export function tooLongToSortError(): ProcessError {
  return new ProcessError(
    'This dump is too long to sort in one go. Your dump is saved: split the list into a few smaller dumps and sort each one.',
    502,
    'sorter_failed',
  )
}
