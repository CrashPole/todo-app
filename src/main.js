import { esc } from './lib/html.js'
import './style.css'
import { supabase } from './lib/supabase.js'
import { uid } from './lib/ids.js'
import { LOGO_SVG } from './lib/logo.js'
import {
  normalizeState,
  hashState,
  loadLocalState,
  saveLocalState,
  loadRemoteState,
  saveRemoteState,
} from './state.js'
import { renderAuth } from './views/auth.js'
import { renderTodoBoard } from './views/todo.js'
import { renderLists } from './views/lists.js'
import { renderNotes } from './views/notes.js'
import { renderCalendar } from './views/calendar.js'
import { renderArchive } from './views/archive.js'
import { renderNews } from './views/news.js'
import { renderHome } from './views/home.js'
import { renderSettings } from './views/settings.js'
import { renderSharedGroceryList } from './views/grocery.js'
import { renderSharedGuestList } from './views/guests.js'
import { createBulkImport } from './bulk-import.js'

// ── Theme ──

const THEME_KEY = 'kuteos_theme'
const getTheme = () => localStorage.getItem(THEME_KEY) || 'default'
function setTheme(theme) {
  localStorage.setItem(THEME_KEY, theme)
  if (theme === 'default') delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = theme
}

// ── App-wide state ──

let state = null // the user's data (tasks, notes, lists…)
let user = null // the signed-in Supabase user
let currentView = 'home'
let searchQuery = ''
let saveTimer = null
let syncStatus = 'synced'
let viewCleanups = []
let currentViewEl = null // the element of the page currently shown
let realtimeChannel = null
let lastSavedHash = null
let lastSavedAt = 0 // when this device last saved, to ignore its own realtime echo
let retryPendingSave = null // set when a save failed; retried when back online or on hide

const appRoot = document.getElementById('app')

const BUILTIN_NAV = [
  { id: 'home', label: 'Home', icon: '🏠' },
  { id: 'todo', label: 'To-Do', icon: '📋' },
  { id: 'lists', label: 'Lists', icon: '📝' },
  { id: 'journal', label: 'Notes', icon: '🗒️' },
  { id: 'calendar', label: 'Calendar', icon: '📅' },
  { id: 'archive', label: 'Archive', icon: '🗂️' },
  { id: 'news', label: 'News', icon: '📰' },
]

// ── Plugins: user-supplied .js modules that add a page. Stored per user in localStorage. ──

const loadedPlugins = new Map() // navId → { label, icon, render, rawId }
const pluginStorageKey = () => 'kuteos_plugins_' + (user?.id || 'anon')
const storedPlugins = () => JSON.parse(localStorage.getItem(pluginStorageKey()) || '[]')

function allNavItems() {
  return [...BUILTIN_NAV, ...[...loadedPlugins.entries()].map(([id, p]) => ({ id, label: p.label, icon: p.icon }))]
}

async function importFromSource(code) {
  const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))
  try {
    return await import(/* @vite-ignore */ url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function registerPlugin(code) {
  const mod = await importFromSource(code)
  const render = mod.render || mod.default?.render
  const rawId = mod.id || mod.default?.id
  const label = mod.label || mod.default?.label || rawId
  const icon = mod.icon || mod.default?.icon || '🔌'
  if (!render || !rawId) throw Error('Plugin must export `id` and `render`')
  loadedPlugins.set('plugin_' + rawId, { label, icon, render, rawId })
  return { navId: 'plugin_' + rawId, label, icon, rawId }
}

async function loadStoredPlugins() {
  loadedPlugins.clear()
  for (const plugin of storedPlugins()) {
    try {
      await registerPlugin(plugin.code)
    } catch (e) {
      console.warn('Plugin load failed:', plugin.id, e)
    }
  }
}

async function installPlugin(code) {
  const info = await registerPlugin(code)
  const plugins = storedPlugins()
  const entry = { id: info.rawId, label: info.label, icon: info.icon, code }
  const i = plugins.findIndex((p) => p.id === info.rawId)
  if (i >= 0) plugins[i] = entry
  else plugins.push(entry)
  localStorage.setItem(pluginStorageKey(), JSON.stringify(plugins))
  return info
}

function removePlugin(rawId) {
  const navId = 'plugin_' + rawId
  loadedPlugins.delete(navId)
  localStorage.setItem(pluginStorageKey(), JSON.stringify(storedPlugins().filter((p) => p.id !== rawId)))
  if (state && state.navOrder) state.navOrder = state.navOrder.filter((id) => id !== navId)
  if (currentView === navId) currentView = 'home'
  renderShell()
}

// ── Start-up and auth ──

async function startApp() {
  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (session?.user) await onSignedIn(session.user)
  else renderAuth()

  // The sign-in form doesn't load the app itself: Supabase reports SIGNED_IN here.
  supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_IN' && session?.user) {
      // Supabase also sends SIGNED_IN whenever the tab becomes visible again.
      // For the user who is already signed in, keep the current page and data.
      if (user?.id === session.user.id && state) {
        user = session.user
        return
      }
      await onSignedIn(session.user)
    } else if (event === 'SIGNED_OUT' || event === 'TOKEN_REFRESH_FAILED') {
      unsubscribeRealtime()
      user = null
      state = null
      renderAuth()
    }
  })

  window.addEventListener('online', () => {
    if (retryPendingSave && user) {
      retryPendingSave()
      retryPendingSave = null
    }
  })

  // Last-chance save when the tab is hidden or closed.
  function flushPendingSave() {
    if (!retryPendingSave || !user || !state) return
    clearTimeout(saveTimer)
    saveRemoteState(user.id, JSON.parse(JSON.stringify(state)))
    retryPendingSave = null
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPendingSave()
  })
  window.addEventListener('beforeunload', flushPendingSave)
}

async function onSignedIn(signedInUser) {
  user = signedInUser
  currentView = 'home'
  await loadStoredPlugins()
  const remote = await loadRemoteState(signedInUser.id)
  const local = loadLocalState()
  if (remote) {
    state = remote
    lastSavedHash = hashState(state)
  } else {
    state = local
  }
  state.archive ||= []
  saveLocalState(state)
  renderShell()
  subscribeRealtime(signedInUser.id)
}

// Another device saved: take its state unless it's the echo of our own save.
function subscribeRealtime(userId) {
  unsubscribeRealtime()
  realtimeChannel = supabase
    .channel('todos-sync-' + userId)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'todos', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (!payload.new?.state) return
        const updatedAt = payload.new?.updated_at ? new Date(payload.new.updated_at).getTime() : 0
        if (updatedAt <= lastSavedAt) return
        state = normalizeState(payload.new.state)
        saveLocalState(state)
        lastSavedHash = hashState(state)
        setSyncStatus('synced')
        renderView()
      },
    )
    .subscribe()
}

function unsubscribeRealtime() {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel)
    realtimeChannel = null
  }
}

// ── Saving: every view calls this after changing `state` ──

// Pages marked `_updatesItself` redraw their own parts after a change; redrawing the
// whole page for them would lose what you're doing (the open note, the Lists tab, focus).
function refreshAfterChange() {
  if (!currentViewEl?._updatesItself) renderView()
}

function commit() {
  saveLocalState(state)
  const hash = hashState(state)
  if (hash === lastSavedHash) {
    refreshAfterChange()
    return
  }
  setSyncStatus('syncing')
  clearTimeout(saveTimer)
  // Saving doesn't change the data, so nothing is redrawn when it finishes.
  saveTimer = setTimeout(async () => {
    if (!user) return
    const snapshot = JSON.parse(JSON.stringify(state))
    const result = await saveRemoteState(user.id, snapshot)
    if (result.ok) {
      lastSavedHash = hash
      lastSavedAt = Date.now()
      retryPendingSave = null
      setSyncStatus('synced')
    } else if (result.authError) {
      await supabase.auth.signOut()
    } else {
      setSyncStatus('error')
      retryPendingSave = () => commit()
    }
  }, 600)
  refreshAfterChange()
}

let syncPillTimer = null
function setSyncStatus(status) {
  syncStatus = status
  const pill = document.getElementById('sync-pill')
  if (!pill) return
  clearTimeout(syncPillTimer)
  pill.className = 'sync-pill ' + status
  pill.textContent = { synced: 'Saved ✓', syncing: 'Saving…', error: 'Sync error' }[status] || ''
  pill.classList.add('visible')
  if (status === 'synced') syncPillTimer = setTimeout(() => pill.classList.remove('visible'), 2500)
}

// ── App shell: sidebar, top bar, mobile bars ──

function renderShell() {
  appRoot.innerHTML = ''
  const layout = document.createElement('div')
  layout.className = 'app-layout'

  const sidebar = document.createElement('aside')
  sidebar.className = 'sidebar'
  const openSettings = () => {
    currentView = 'settings'
    renderSidebarNav()
    sidebar.classList.remove('open')
    renderView()
  }
  const brand = document.createElement('button')
  brand.className = 'sidebar-brand sidebar-brand-btn'
  brand.title = 'Settings'
  brand.innerHTML = `${LOGO_SVG(26, 'display:block;flex-shrink:0')}<span class="brand-text">Kuteos</span>`
  brand.onclick = openSettings
  sidebar.appendChild(brand)

  const sidebarNav = document.createElement('nav')
  sidebarNav.className = 'sidebar-nav'
  let draggingNavId = null

  function visibleNavItems() {
    const items = allNavItems()
    const hidden = state.hiddenNav || []
    const order = state.navOrder || items.map((i) => i.id)
    return items
      .sort((a, b) => {
        const ia = order.indexOf(a.id)
        const ib = order.indexOf(b.id)
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
      })
      .filter((item) => !hidden.includes(item.id))
  }

  function renderSidebarNav() {
    sidebarNav.innerHTML = ''
    visibleNavItems().forEach((item) => {
      const btn = document.createElement('button')
      btn.className = 'nav-item' + (item.id === currentView ? ' active' : '')
      btn.dataset.view = item.id
      btn.draggable = true
      btn.innerHTML = `<span class="nav-drag-handle" title="Drag to reorder">⠿</span><span class="nav-icon">${esc(item.icon)}</span><span class="nav-label">${esc(item.label)}</span>`
      btn.onclick = () => {
        currentView = item.id
        sidebarNav.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'))
        btn.classList.add('active')
        sidebar.classList.remove('open')
        renderView()
      }
      btn.addEventListener('dragstart', (e) => {
        draggingNavId = item.id
        e.dataTransfer.effectAllowed = 'move'
        setTimeout(() => btn.classList.add('dragging'), 0)
      })
      btn.addEventListener('dragend', () => {
        btn.classList.remove('dragging')
        sidebarNav.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('drag-over'))
      })
      btn.addEventListener('dragover', (e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        sidebarNav.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('drag-over'))
        if (draggingNavId !== item.id) btn.classList.add('drag-over')
      })
      btn.addEventListener('dragleave', () => btn.classList.remove('drag-over'))
      btn.addEventListener('drop', (e) => {
        e.preventDefault()
        if (!draggingNavId || draggingNavId === item.id) return
        const order = visibleNavItems().map((i) => i.id)
        const from = order.indexOf(draggingNavId)
        const to = order.indexOf(item.id)
        order.splice(from, 1)
        order.splice(to, 0, draggingNavId)
        state.navOrder = order
        commit()
        renderSidebarNav()
      })
      sidebarNav.appendChild(btn)
    })
  }
  renderSidebarNav()
  sidebar.appendChild(sidebarNav)

  const footer = document.createElement('div')
  footer.className = 'sidebar-footer'
  const syncPill = document.createElement('div')
  syncPill.id = 'sync-pill'
  syncPill.className = 'sync-pill ' + syncStatus
  const signOutBtn = document.createElement('button')
  signOutBtn.className = 'nav-item'
  signOutBtn.style.color = '#b4b2a9'
  signOutBtn.innerHTML = '<span class="nav-icon">↩</span><span class="nav-label">Sign out</span>'
  signOutBtn.onclick = () => supabase.auth.signOut()
  const settingsBtn = document.createElement('button')
  settingsBtn.className = 'nav-item'
  settingsBtn.style.color = 'var(--text-3)'
  settingsBtn.innerHTML = '<span class="nav-icon">⚙️</span><span class="nav-label">Settings</span>'
  settingsBtn.onclick = openSettings
  footer.append(syncPill, settingsBtn, signOutBtn)
  sidebar.appendChild(footer)

  // Mobile top bar
  const mobileBar = document.createElement('div')
  mobileBar.className = 'mobile-bar'
  const mobileBrand = document.createElement('button')
  mobileBrand.className = 'mobile-brand-btn'
  mobileBrand.title = 'Settings'
  mobileBrand.innerHTML = `${LOGO_SVG(24, 'display:block')}<span style="font-size:16px;font-weight:600;color:var(--text-1)">Kuteos</span>`
  mobileBrand.onclick = () => {
    currentView = 'settings'
    renderSidebarNav()
    renderView()
  }
  mobileBar.appendChild(mobileBrand)
  const hamburger = document.createElement('button')
  hamburger.className = 'hamburger'
  hamburger.textContent = '☰'
  hamburger.onclick = () => sidebar.classList.toggle('open')
  mobileBar.appendChild(hamburger)

  // Main area with top bar
  const main = document.createElement('div')
  main.className = 'main-area'
  const topbar = document.createElement('div')
  topbar.className = 'topbar'
  const topbarTitle = document.createElement('div')
  topbarTitle.className = 'topbar-title'
  topbarTitle.id = 'topbar-title'
  topbarTitle.textContent = BUILTIN_NAV.find((n) => n.id === currentView)?.label || 'Home'
  const topbarActions = document.createElement('div')
  topbarActions.className = 'topbar-actions'

  const searchBar = document.createElement('div')
  searchBar.className = 'search-bar'
  searchBar.innerHTML = '<span style="font-size:13px;color:#b4b2a9">⌕</span>'
  const searchInput = document.createElement('input')
  searchInput.placeholder = 'Search…'
  searchInput.value = searchQuery
  searchInput.oninput = (e) => {
    searchQuery = e.target.value
    renderView()
  }
  searchBar.appendChild(searchInput)
  topbarActions.appendChild(searchBar)

  const focusBtn = document.createElement('button')
  focusBtn.className = 'icon-btn'
  focusBtn.title = 'Focus mode'
  focusBtn.textContent = '🎯'
  focusBtn.onclick = openFocusMode
  topbarActions.appendChild(focusBtn)

  // "···" menu (To-Do page only): bulk import, clear all
  const overflowWrap = document.createElement('div')
  overflowWrap.className = 'overflow-menu-wrap'
  overflowWrap.id = 'overflow-wrap'
  const overflowBtn = document.createElement('button')
  overflowBtn.className = 'icon-btn'
  overflowBtn.title = 'More actions'
  overflowBtn.style.fontSize = '18px'
  overflowBtn.textContent = '···'
  const overflowMenu = document.createElement('div')
  overflowMenu.className = 'overflow-dropdown'
  overflowMenu.id = 'overflow-drop'
  const bulkItem = document.createElement('button')
  bulkItem.className = 'overflow-item'
  bulkItem.innerHTML = '<span style="font-size:14px">⬆</span> Bulk import'
  const separator = document.createElement('div')
  separator.className = 'overflow-sep'
  const clearItem = document.createElement('button')
  clearItem.className = 'overflow-item danger'
  const CLEAR_LABEL = '<span style="font-size:14px">🗑</span> Clear all to-dos'
  clearItem.innerHTML = CLEAR_LABEL
  let clearConfirmTimer = null
  // First click asks for confirmation; a second click within 3.5 s clears everything.
  clearItem.onclick = () => {
    if (clearItem.dataset.confirming) {
      clearTimeout(clearConfirmTimer)
      Object.values(state.data).forEach((groups) => Object.keys(groups).forEach((g) => (groups[g] = [])))
      state.checked = {}
      state.week = []
      commit()
      clearItem.innerHTML = CLEAR_LABEL
      delete clearItem.dataset.confirming
      overflowMenu.classList.remove('open')
    } else {
      clearItem.dataset.confirming = '1'
      clearItem.innerHTML = '<span style="font-size:14px">⚠️</span> Confirm — clear all?'
      clearConfirmTimer = setTimeout(() => {
        clearItem.innerHTML = CLEAR_LABEL
        delete clearItem.dataset.confirming
      }, 3500)
    }
  }
  overflowMenu.append(bulkItem, separator, clearItem)
  overflowWrap.append(overflowBtn, overflowMenu)
  topbarActions.appendChild(overflowWrap)
  overflowBtn.onclick = (e) => {
    e.stopPropagation()
    overflowMenu.classList.toggle('open')
  }
  document.addEventListener('click', () => overflowMenu.classList.remove('open'))
  overflowMenu.addEventListener('click', (e) => e.stopPropagation())
  topbar.append(topbarTitle, topbarActions)

  const viewContent = document.createElement('div')
  viewContent.id = 'view-content'

  const fab = document.createElement('button')
  fab.className = 'fab'
  fab.title = 'Add'
  fab.textContent = '+'
  fab.id = 'main-fab'
  const addTaskModal = createAddTaskModal()
  fab.onclick = () => openAddTaskModal(addTaskModal)

  // Mobile bottom navigation
  const bottomNav = document.createElement('nav')
  bottomNav.className = 'bottom-nav'
  bottomNav.id = 'bottom-nav'
  const bottomItems = document.createElement('div')
  bottomItems.className = 'bottom-nav-items'
  function renderBottomNav() {
    bottomItems.innerHTML = ''
    visibleNavItems().forEach((item) => {
      const btn = document.createElement('button')
      btn.className = 'bottom-nav-btn' + (item.id === currentView ? ' active' : '')
      btn.dataset.view = item.id
      btn.innerHTML = `<span class="bottom-nav-icon">${esc(item.icon)}</span><span>${esc(item.label)}</span>`
      btn.onclick = () => {
        currentView = item.id
        sidebar.classList.remove('open')
        renderView()
        bottomItems
          .querySelectorAll('.bottom-nav-btn')
          .forEach((b) => b.classList.toggle('active', b.dataset.view === item.id))
        sidebarNav
          .querySelectorAll('.nav-item')
          .forEach((b) => b.classList.toggle('active', b.dataset.view === item.id))
      }
      bottomItems.appendChild(btn)
    })
  }
  renderBottomNav()
  bottomNav.appendChild(bottomItems)

  main.append(mobileBar, topbar, viewContent)
  layout.append(sidebar, main, fab, addTaskModal, bottomNav)
  appRoot.appendChild(layout)

  // Tap outside closes the mobile sidebar.
  document.addEventListener(
    'click',
    (e) => {
      if (sidebar.classList.contains('open') && !sidebar.contains(e.target) && e.target !== hamburger) {
        sidebar.classList.remove('open')
      }
    },
    { once: false },
  )

  let bulkImport = null
  function createBulk() {
    if (bulkImport) bulkImport.destroy()
    bulkImport = createBulkImport(state, () => commit())
    viewCleanups.push(() => {
      if (bulkImport) {
        bulkImport.destroy()
        bulkImport = null
      }
    })
  }
  createBulk()
  bulkItem.onclick = () => {
    overflowMenu.classList.remove('open')
    if (bulkImport) bulkImport.destroy()
    bulkImport = createBulkImport(state, () => commit())
    bulkImport.open()
  }

  // Little flash when a task is ticked.
  appRoot.addEventListener('change', (e) => {
    if (e.target.type !== 'checkbox' || !e.target.checked) return
    const row = e.target.closest('.task, .home-task-row, .week-item')
    if (!row) return
    row.classList.remove('check-flash')
    void row.offsetWidth
    row.classList.add('check-flash')
    row.addEventListener('animationend', () => row.classList.remove('check-flash'), { once: true })
  })

  renderView()
}

function runViewCleanups() {
  viewCleanups.forEach((fn) => {
    try {
      fn()
    } catch {}
  })
  viewCleanups = []
}

// Renders the current page into #view-content.
function renderView() {
  const container = document.getElementById('view-content')
  if (!container) return
  runViewCleanups()
  container.innerHTML = ''
  currentViewEl = null

  const title = document.getElementById('topbar-title')
  if (title) {
    title.textContent =
      currentView === 'settings' ? 'Settings' : allNavItems().find((n) => n.id === currentView)?.label || ''
  }
  const fab = document.getElementById('main-fab')
  if (fab) fab.style.display = currentView === 'todo' ? 'flex' : 'none'
  const overflow = document.getElementById('overflow-wrap')
  if (overflow) overflow.style.display = currentView === 'todo' ? '' : 'none'
  document
    .querySelectorAll('.bottom-nav-btn')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === currentView))

  let view
  if (currentView === 'todo') view = renderTodoBoard(state, commit, searchQuery)
  else if (currentView === 'lists') view = renderLists(state, commit, user)
  else if (currentView === 'journal') view = renderNotes(state, commit)
  else if (currentView === 'calendar') view = renderCalendar(state, commit)
  else if (currentView === 'archive') view = renderArchive(state, commit)
  else if (currentView === 'news') view = renderNews(state, commit)
  else if (currentView === 'home') view = renderHome(() => state, commit, user)
  else if (currentView === 'settings') {
    view = renderSettings(
      state,
      commit,
      user,
      { getTheme, setTheme, redraw: renderShell },
      {
        installPlugin: async (code) => {
          const info = await installPlugin(code)
          renderShell()
          return info
        },
        removePlugin,
        getInstalledPlugins: storedPlugins,
        getAllNavItems: allNavItems,
      },
    )
  } else {
    const plugin = loadedPlugins.get(currentView)
    if (plugin) {
      try {
        plugin.render(container, state, commit)
      } catch (e) {
        const msg = document.createElement('div')
        msg.style.cssText = 'padding:2rem;color:var(--text-3);font-size:14px'
        msg.textContent = `Plugin error: ${e.message}`
        container.appendChild(msg)
      }
      return
    }
  }
  if (!view) return
  currentViewEl = view
  container.appendChild(view)
  if (view._cleanup) viewCleanups.push(view._cleanup)
}

// ── Focus mode: full-screen "This week" checklist ──

function openFocusMode() {
  document.getElementById('focus-overlay')?.remove()
  const overlay = document.createElement('div')
  overlay.id = 'focus-overlay'
  overlay.className = 'focus-overlay'
  const label = document.createElement('div')
  label.className = 'focus-label'
  label.textContent = 'This Week'
  const progress = document.createElement('div')
  progress.className = 'focus-progress'
  const progressSub = document.createElement('div')
  progressSub.className = 'focus-progress-sub'
  overlay.append(label, progress, progressSub)

  const list = document.createElement('div')
  list.className = 'focus-tasks'
  const keyOf = (text) => text.replace(/[^a-z0-9]/gi, '_')

  function render() {
    list.innerHTML = ''
    const total = state.week.length
    const done = state.week.filter((t) => state.checked[keyOf(t)]).length
    progress.textContent = `${done} / ${total}`
    progressSub.textContent =
      total === 0 ? 'Add tasks to your week from the board' : done === total && total > 0 ? '🎉 All done!' : `${total - done} remaining`
    if (!state.week.length) {
      const empty = document.createElement('div')
      empty.style.cssText = 'color:rgba(255,255,255,0.3);font-size:14px;text-align:center;padding:2rem 0'
      empty.textContent = 'No tasks in your week yet.'
      list.appendChild(empty)
      return
    }
    state.week.forEach((text) => {
      const key = keyOf(text)
      const row = document.createElement('div')
      row.className = 'focus-task' + (state.checked[key] ? ' done' : '')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = !!state.checked[key]
      checkbox.onchange = () => {
        state.checked[key] = checkbox.checked
        commit()
        render()
      }
      const span = document.createElement('span')
      span.textContent = text
      row.append(checkbox, span)
      list.appendChild(row)
    })
  }
  render()
  overlay.appendChild(list)

  const exit = document.createElement('button')
  exit.className = 'focus-exit'
  exit.textContent = 'Exit focus mode'
  exit.onclick = () => overlay.remove()
  overlay.appendChild(exit)
  appRoot.appendChild(overlay)
}

// ── "+" button on the To-Do page: add a task to a chosen category ──

const CATEGORY_LABELS = { work: 'Work', personal: 'Personal', home: 'Home', health: 'Health & Wellbeing' }

function createAddTaskModal() {
  const modal = document.createElement('div')
  modal.className = 'modal-backdrop'
  modal.innerHTML = `
    <div class="modal">
      <h3>Add Task</h3>
      <div class="modal-field"><label for="modalCat">Category</label><select id="modalCat"></select></div>
      <div class="modal-field"><label for="modalSub">Subcategory</label><select id="modalSub"></select></div>
      <div class="modal-field"><label for="modalTask">Task</label><input type="text" id="modalTask" placeholder="What needs to be done?"></div>
      <div class="modal-actions">
        <button class="btn-cancel" id="modalCancel">Cancel</button>
        <button class="btn-add-task" id="modalAdd">Add Task</button>
      </div>
    </div>
  `
  modal.querySelector('#modalCancel').onclick = () => closeAddTaskModal(modal)
  modal.querySelector('#modalAdd').onclick = () => submitAddTaskModal(modal)
  modal.querySelector('#modalCat').onchange = () => fillSubcategories(modal)
  modal.querySelector('#modalTask').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitAddTaskModal(modal)
    if (e.key === 'Escape') closeAddTaskModal(modal)
  })
  modal.addEventListener('click', (e) => e.target === modal && closeAddTaskModal(modal))
  return modal
}

function openAddTaskModal(modal) {
  const catSelect = modal.querySelector('#modalCat')
  catSelect.innerHTML = ''
  Object.keys(state.data).forEach((sec) => {
    const opt = document.createElement('option')
    opt.value = sec
    opt.textContent = CATEGORY_LABELS[sec] || sec
    catSelect.appendChild(opt)
  })
  fillSubcategories(modal)
  modal.querySelector('#modalTask').value = ''
  modal.classList.add('open')
  setTimeout(() => modal.querySelector('#modalTask').focus(), 60)
}

function fillSubcategories(modal) {
  const sec = modal.querySelector('#modalCat').value
  const subSelect = modal.querySelector('#modalSub')
  subSelect.innerHTML = ''
  Object.keys(state.data[sec] || {}).forEach((grp) => {
    const opt = document.createElement('option')
    opt.value = grp
    opt.textContent = grp
    subSelect.appendChild(opt)
  })
}

function closeAddTaskModal(modal) {
  modal.classList.remove('open')
}

function submitAddTaskModal(modal) {
  const t = modal.querySelector('#modalTask').value.trim()
  if (!t) {
    modal.querySelector('#modalTask').focus()
    return
  }
  state.data[modal.querySelector('#modalCat').value][modal.querySelector('#modalSub').value].push({ t, id: uid() })
  commit()
  closeAddTaskModal(modal)
}

// ── Entry point: shared-list links get their own page, everything else gets the app ──

const params = new URLSearchParams(location.search)
if (params.get('grocery')) renderSharedGroceryList()
else if (params.get('guests')) renderSharedGuestList()
else startApp()

setTheme(getTheme())
