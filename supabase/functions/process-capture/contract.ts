import contractJson from '../_shared/sorter-contract.json' with { type: 'json' }
import type { KindInfo, SorterContract } from './types.ts'

/** The sorter contract generated from packages/core (`npm run gen:schema`). */
export const CONTRACT = contractJson as unknown as SorterContract

/**
 * The answer's schema for a photo dump: the usual one with `transcript` added first, so the
 * model writes out the page before it sorts it (both providers keep the schema's key order).
 */
export function photoOutputSchema(contract: SorterContract): Record<string, unknown> {
  const schema = contract.outputSchema as {
    properties?: Record<string, unknown>
    required?: string[]
  }
  return {
    ...contract.outputSchema,
    properties: {
      transcript: {
        type: 'string',
        description:
          'What the photographed pages say, line by line, written out before sorting. "[?]" for a word that cannot be read; "" when there is no writing.',
      },
      ...(schema.properties ?? {}),
    },
    required: ['transcript', ...(schema.required ?? [])],
  }
}

export function kindInfo(contract: SorterContract, kindId: string): KindInfo | undefined {
  return contract.kinds.find((k) => k.id === kindId)
}

/** Statuses that mean "finished" for some kind and never "open" for another. */
export function doneStatuses(contract: SorterContract): string[] {
  const open = new Set(contract.kinds.flatMap((k) => k.statuses.filter((s) => !k.doneStatuses.includes(s))))
  return [...new Set(contract.kinds.flatMap((k) => k.doneStatuses))].filter((s) => !open.has(s))
}

/** Lower-cases and collapses whitespace, matching the `lower(btrim(name))` unique index. */
export function normaliseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}
