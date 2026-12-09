import { supabase } from './lib/supabase.js'
import { uid } from './lib/ids.js'

const STORAGE_KEY = 'todo_app_v3'

export const DEFAULT_NAV_ORDER = ['home', 'todo', 'lists', 'journal', 'calendar', 'archive', 'news']

const SAMPLE_TASKS = {
  work: {
    'Quick wins': ['Reply to unanswered emails', 'Schedule team catch-up'].map((t) => ({ t, id: uid() })),
    'Admin & HR': [{ t: 'Review and sign pending documents', id: uid() }],
    'Projects & deliverables': [{ t: 'Prepare weekly status update', id: uid(), recurring: 'weekly' }],
    'Learning & longer horizon': [{ t: 'Complete online course module', id: uid() }],
  },
  personal: {
    'Quick wins': [{ t: 'Reply to a pending message', id: uid() }],
    Admin: [{ t: 'Renew an expiring document', id: uid() }],
    'Someday / maybe': [{ t: 'Research a future trip destination', id: uid(), someday: true }],
  },
  home: {
    'Quick wins': [{ t: "Order a household item you've been putting off", id: uid() }],
  },
  health: {
    'Quick wins': [{ t: 'Book a routine check-up', id: uid() }],
    Planning: [
      { t: 'Build a weekly workout plan', id: uid() },
      { t: 'Set up a morning routine', id: uid() },
    ],
  },
}

const SAMPLE_WEEK = ['Review your top priority for the week']

const DEFAULT_NEWS_SOURCES = [
  { url: 'http://rss.cnn.com/rss/edition.rss', name: 'CNN' },
  { url: 'https://feeds.bbci.co.uk/news/rss.xml', name: 'BBC News' },
  { url: 'https://feeds.apnews.com/rss/apf-topnews', name: 'AP News' },
]

const clone = (value) => JSON.parse(JSON.stringify(value))

export function createDefaultState() {
  return {
    data: clone(SAMPLE_TASKS),
    checked: {},
    week: [...SAMPLE_WEEK],
    archive: [],
    lastWeeklyReset: null,
    books: [],
    guests: [],
    guestShareToken: null,
    guestEventName: '',
    groceryLists: [],
    journal: [],
    navOrder: [...DEFAULT_NAV_ORDER],
    hiddenNav: [],
    newsSources: DEFAULT_NEWS_SOURCES.map((s) => ({ ...s })),
  }
}

const asArray = (v, fallback = []) => (Array.isArray(v) ? v : fallback)
const asObject = (v, fallback = {}) => (v && typeof v === 'object' && !Array.isArray(v) ? v : fallback)
const asString = (v, fallback = '') => (typeof v === 'string' ? v : fallback)

// Repairs and migrates a stored state object so the rest of the app can rely on its shape.
export function normalizeState(state) {
  if (!asObject(state.data, null)) state.data = clone(SAMPLE_TASKS)
  state.checked = asObject(state.checked)
  state.week = asArray(state.week)
  state.archive = asArray(state.archive)
  state.books = asArray(state.books)
  state.guests = asArray(state.guests)
  state.groceryLists = asArray(state.groceryLists)
  state.journal = asArray(state.journal)
  state.journalArchive = asArray(state.journalArchive)
  state.newsSources = asArray(state.newsSources)
  if (!state.newsSources.length) state.newsSources = DEFAULT_NEWS_SOURCES.map((s) => ({ ...s }))
  state.guestShareToken = state.guestShareToken ?? null
  state.guestEventName = asString(state.guestEventName)

  if (!state.navOrder || !Array.isArray(state.navOrder) || !state.navOrder.length) {
    state.navOrder = [...DEFAULT_NAV_ORDER]
  }
  if (!state.navOrder.includes('home')) state.navOrder.unshift('home')
  // Books and Guests used to be top-level pages; they now live under "Lists".
  if (!state.navOrder.includes('lists')) {
    const booksAt = state.navOrder.indexOf('books')
    const guestsAt = state.navOrder.indexOf('guests')
    const at = booksAt === -1 ? (guestsAt === -1 ? 2 : guestsAt) : booksAt
    state.navOrder.splice(at, 0, 'lists')
  }
  state.navOrder = state.navOrder.filter((id) => id !== 'books' && id !== 'guests')
  state.hiddenNav = asArray(state.hiddenNav)

  // Older tasks had no id and were tracked in `checked` by a key derived from their text.
  Object.values(state.data).forEach((section) => {
    if (!asObject(section, null)) return
    Object.values(section).forEach((tasks) => {
      if (!Array.isArray(tasks)) return
      tasks.forEach((task) => {
        if (!task || typeof task !== 'object' || task.id) return
        task.id = uid()
        const legacyKey = (task.t || '').replace(/[^a-z0-9]/gi, '_')
        if (state.checked[legacyKey] !== undefined && state.checked[task.id] === undefined) {
          state.checked[task.id] = state.checked[legacyKey]
        }
        delete state.checked[legacyKey]
      })
    })
  })
  return state
}

// Key used in `state.checked`: the task id, or for "This week" entries
// (plain strings) a key derived from the text.
export function taskKey(task) {
  if (task && typeof task === 'object' && task.id) return task.id
  return (typeof task === 'string' ? task : task?.t || '').replace(/[^a-z0-9]/gi, '_')
}

// Cheap djb2 hash of the state, used to skip saves when nothing changed.
export function hashState(state) {
  const json = JSON.stringify(state)
  let hash = 5381
  for (let i = 0; i < json.length; i++) hash = ((hash << 5) + hash + json.charCodeAt(i)) | 0
  return hash
}

export function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return normalizeState(JSON.parse(raw))
  } catch (e) {
    console.warn('Failed to load local state, starting fresh:', e)
  }
  return createDefaultState()
}

export function saveLocalState(state) {
  if (state.archive && state.archive.length > 200) state.archive = state.archive.slice(state.archive.length - 200)
  if (state.journal && state.journal.length > 500) state.journal = state.journal.slice(state.journal.length - 500)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch (e) {
    console.warn('localStorage write failed:', e)
  }
}

// ── Supabase: the whole app state is one JSON row per user in `todos` ──

export async function loadRemoteState(userId) {
  const { data, error } = await supabase.from('todos').select('state').eq('user_id', userId).single()
  return error || !data ? null : normalizeState(data.state)
}

export async function saveRemoteState(userId, state, attempt = 1) {
  const { error } = await supabase
    .from('todos')
    .upsert({ user_id: userId, state, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (!error) return { ok: true }
  if (error.status === 401 || /jwt/i.test(error.message || '')) return { ok: false, authError: true }
  if (attempt < 4) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** (attempt - 1), 8000)))
    return saveRemoteState(userId, state, attempt + 1)
  }
  console.error('Supabase save failed after retries:', error)
  return { ok: false }
}

// ── Shared grocery lists and guest lists ──
// Each request carries the list's link token in an `x-share-token` header. The database
// rules (supabase/policies/share-links.sql) only show or change the row with that token,
// so nobody can list or edit shared lists they don't have the link for.

const SHARE_TOKEN_HEADER = 'x-share-token'

export async function saveGroceryShare(token, name, items) {
  return supabase
    .from('grocery_shares')
    .upsert({ token, name, items, updated_at: new Date().toISOString() }, { onConflict: 'token' })
    .setHeader(SHARE_TOKEN_HEADER, token)
}

export async function loadGroceryShare(token) {
  const { data, error } = await supabase
    .from('grocery_shares')
    .select('name, items')
    .eq('token', token)
    .setHeader(SHARE_TOKEN_HEADER, token)
    .single()
  return error || !data ? null : data
}

export async function saveGuestShare(token, ownerId, eventName, guests) {
  return supabase
    .from('guest_shares')
    .upsert(
      { token, owner_id: ownerId, event_name: eventName, guests, updated_at: new Date().toISOString() },
      { onConflict: 'token' },
    )
    .setHeader(SHARE_TOKEN_HEADER, token)
}

export async function loadGuestShare(token) {
  const { data, error } = await supabase
    .from('guest_shares')
    .select('event_name, guests')
    .eq('token', token)
    .setHeader(SHARE_TOKEN_HEADER, token)
    .single()
  return error || !data ? null : data
}
