export const DEFAULT_DAILY_LIMIT = 20

/** Reads SORTER_DAILY_LIMIT. Anything but a whole number falls back to the default; 0 stops all sorting. */
export function dailyLimit(value: string | undefined): number {
  const text = value?.trim() ?? ''
  return /^\d{1,6}$/.test(text) ? Number(text) : DEFAULT_DAILY_LIMIT
}
