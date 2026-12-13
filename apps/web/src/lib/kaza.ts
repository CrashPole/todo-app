// Kaza takibi: how many missed prayers are still to be made up, per prayer. The counts live
// in the kaza_counts table (one private row per user, see the migration) and are changed by
// adding to them, so taps on two devices both count. This holds the arithmetic and wording.

export const KAZA_KEYS = ['sabah', 'ogle', 'ikindi', 'aksam', 'yatsi'] as const
export type KazaKey = (typeof KAZA_KEYS)[number]
export type KazaCounts = Record<KazaKey, number>

export const KAZA_NAMES: Record<KazaKey, string> = {
  sabah: 'Sabah',
  ogle: 'Öğle',
  ikindi: 'İkindi',
  aksam: 'Akşam',
  yatsi: 'Yatsı',
}

export const KAZA_MAX = 100_000
export const NO_KAZA: KazaCounts = { sabah: 0, ogle: 0, ikindi: 0, aksam: 0, yatsi: 0 }

const clamp = (n: number) => Math.max(0, Math.min(KAZA_MAX, Math.round(n)))

/** A stored row (or anything) as counts; missing or odd values are 0. */
export function readCounts(row: unknown): KazaCounts {
  const r = (row ?? {}) as Record<string, unknown>
  const out = { ...NO_KAZA }
  for (const k of KAZA_KEYS) {
    const v = r[k]
    out[k] = typeof v === 'number' && Number.isFinite(v) ? clamp(v) : 0
  }
  return out
}

export function total(c: KazaCounts): number {
  return KAZA_KEYS.reduce((sum, k) => sum + c[k], 0)
}

/** Counts after a change, kept within 0 and the maximum, as the database does. */
export function applyDelta(c: KazaCounts, d: Partial<KazaCounts>): KazaCounts {
  const out = { ...c }
  for (const k of KAZA_KEYS) out[k] = clamp(c[k] + (d[k] ?? 0))
  return out
}

/** Two changes made into one. */
export function addDeltas(a: Partial<KazaCounts>, b: Partial<KazaCounts>): Partial<KazaCounts> {
  const out: Partial<KazaCounts> = {}
  for (const k of KAZA_KEYS) {
    const n = (a[k] ?? 0) + (b[k] ?? 0)
    if (n) out[k] = n
  }
  return out
}

/** The change that takes the counts by `by` each ("Tümünü 1 Artır" / "Azalt"). */
export function allBy(by: number): KazaCounts {
  return { sabah: by, ogle: by, ikindi: by, aksam: by, yatsi: by }
}

/** The change that sets one count to a typed number; null when it isn't one. */
export function deltaTo(c: KazaCounts, key: KazaKey, typed: string): Partial<KazaCounts> | null {
  const t = typed.trim().replace(/\./g, '')
  if (!/^\d{1,6}$/.test(t)) return null
  const d = clamp(Number(t)) - c[key]
  return d ? { [key]: d } : {}
}

/** The arguments of the kaza_add database function. */
export function rpcArgs(d: Partial<KazaCounts>): Record<string, number> {
  return Object.fromEntries(KAZA_KEYS.map((k) => [`d_${k}`, Math.max(-KAZA_MAX, Math.min(KAZA_MAX, Math.round(d[k] ?? 0)))]))
}

/** "13 Ara 2026 15:20" */
export function updatedText(at: string | number | Date): string {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const day = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d)
  return `${day} ${time}`
}
