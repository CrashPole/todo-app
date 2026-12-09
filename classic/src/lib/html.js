// Use `esc()` for any user-entered or fetched text placed inside an HTML template string,
// so that characters like < and " show as text instead of becoming page code.
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ENTITIES[ch])
}

// Only let http(s) links through; anything else (e.g. "javascript:") becomes "#".
export function safeUrl(url) {
  try {
    const parsed = new URL(String(url ?? ''), location.href)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '#'
  } catch {
    return '#'
  }
}
