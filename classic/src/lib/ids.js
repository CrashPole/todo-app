export function uid() {
  return crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)
}
