import { describe, expect, it } from 'vitest'
import { embedAll, MAX_BATCHES } from '../src/lib/embed.ts'

describe('embedding items', () => {
  const run = async (answers: ({ embedded: number; remaining: number } | null)[]) => {
    let calls = 0
    await embedAll(async () => answers[Math.min(calls++, answers.length - 1)])
    return calls
  }

  it('goes on until nothing is left', async () => {
    expect(await run([{ embedded: 10, remaining: 12 }, { embedded: 10, remaining: 2 }, { embedded: 2, remaining: 0 }])).toBe(3)
    expect(await run([{ embedded: 0, remaining: 0 }])).toBe(1)
  })

  it('stops on a failure, when stuck, or after many batches', async () => {
    expect(await run([null])).toBe(1)
    expect(await run([{ embedded: 0, remaining: 5 }])).toBe(1)
    expect(await run([{ embedded: 10, remaining: 999 }])).toBe(MAX_BATCHES)
  })
})
