import contractJson from '../_shared/sorter-contract.json' with { type: 'json' }
import type { KindInfo, SorterContract } from './types.ts'

/** The sorter contract generated from packages/core (`npm run gen:schema`). */
export const CONTRACT = contractJson as unknown as SorterContract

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
