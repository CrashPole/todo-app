// Asks the server to embed items that have no embedding yet, batch by batch.

export interface EmbedResult {
  embedded: number
  remaining: number
}

/** More than this waits for the next time the app opens. */
export const MAX_BATCHES = 20

/** Calls `batch` until nothing is left, nothing more gets done, or it fails (null). */
export async function embedAll(batch: () => Promise<EmbedResult | null>): Promise<void> {
  for (let i = 0; i < MAX_BATCHES; i++) {
    const result = await batch()
    if (!result || result.embedded === 0 || result.remaining === 0) return
  }
}
