import { esc } from '../lib/html.js'
const THEMES = [
  { id: 'default', label: 'Default', desc: 'Clean, warm neutrals', accent: '#7F77DD', bg: '#f5f4f0', surface: '#ffffff', sidebar: '#ffffff', font: 'system-ui, sans-serif' },
  { id: 'cozy', label: 'Cozy', desc: 'Warm earth tones, serif', accent: '#c17b3a', bg: '#fdf6ec', surface: '#fffcf5', sidebar: '#2d1f12', font: 'Georgia, serif' },
  { id: 'pro', label: 'Pro', desc: 'Dark sidebar, sharp edges', accent: '#2563eb', bg: '#eef1f5', surface: '#ffffff', sidebar: '#0f172a', font: 'system-ui, sans-serif' },
  { id: 'funky', label: 'Funky', desc: 'Bold magenta, super-rounded', accent: '#e0149e', bg: '#f7f0ff', surface: '#ffffff', sidebar: '#280042', font: 'system-ui, sans-serif' },
]

function section(title) {
  const el = document.createElement('div')
  el.className = 'settings-section'
  const heading = document.createElement('div')
  heading.className = 'settings-section-title'
  heading.textContent = title
  const body = document.createElement('div')
  body.className = 'settings-section-body'
  el.append(heading, body)
  return { el, body }
}

// Settings: account, theme, sidebar order/visibility and plugins.
export function renderSettings(state, onChange, user, { getTheme, setTheme, redraw }, plugins = {}) {
  const { installPlugin, removePlugin, getInstalledPlugins, getAllNavItems } = plugins
  const wrap = document.createElement('div')
  wrap.className = 'settings-wrap'

  // ── Account ──
  const account = section('Account')
  const email = user?.email || ''
  const handle = email.split('@')[0] || ''
  const initial = handle ? handle[0].toUpperCase() : '?'
  const card = document.createElement('div')
  card.className = 'settings-account-card'
  card.innerHTML = `
    <div class="settings-avatar">${esc(initial)}</div>
    <div class="settings-account-info">
      <div class="settings-account-email">${esc(email)}</div>
      <div class="settings-account-label">Signed in</div>
    </div>
  `
  account.body.appendChild(card)

  // ── Appearance ──
  const appearance = section('Appearance')
  const themeGrid = document.createElement('div')
  themeGrid.className = 'settings-theme-grid'
  THEMES.forEach((theme) => {
    const btn = document.createElement('button')
    btn.className = 'settings-theme-card' + (getTheme() === theme.id ? ' active' : '')
    btn.dataset.t = theme.id
    btn.innerHTML = `
      <div class="settings-theme-preview" style="background:${theme.bg}">
        <div class="settings-theme-sidebar" style="background:${theme.sidebar}">
          <div class="settings-theme-sidebar-dot" style="background:${theme.accent};opacity:.9"></div>
          <div class="settings-theme-sidebar-line" style="background:${theme.accent};opacity:.3"></div>
          <div class="settings-theme-sidebar-line" style="background:${theme.accent};opacity:.15"></div>
          <div class="settings-theme-sidebar-line" style="background:${theme.accent};opacity:.15"></div>
        </div>
        <div class="settings-theme-content" style="background:${theme.bg}">
          <div class="settings-theme-card-block" style="background:${theme.surface}">
            <div class="settings-theme-card-line" style="background:${theme.accent};opacity:.8"></div>
            <div class="settings-theme-card-line" style="background:${theme.accent};opacity:.3"></div>
          </div>
          <div class="settings-theme-fab" style="background:${theme.accent}"></div>
        </div>
      </div>
      <div class="settings-theme-meta">
        <span class="settings-theme-name" style="font-family:${theme.font}">${theme.label}</span>
        <span class="settings-theme-desc">${theme.desc}</span>
      </div>
      <div class="settings-theme-check">✓</div>
    `
    btn.onclick = () => {
      setTheme(theme.id)
      themeGrid
        .querySelectorAll('.settings-theme-card')
        .forEach((c) => c.classList.toggle('active', c.dataset.t === theme.id))
    }
    themeGrid.appendChild(btn)
  })
  appearance.body.appendChild(themeGrid)

  // ── Navigation ──
  const navigation = section('Navigation')
  const hint = document.createElement('p')
  hint.className = 'settings-hint'
  hint.textContent = 'Drag to reorder. Use the eye button to show or hide pages in the sidebar.'
  navigation.body.appendChild(hint)

  function navItemsById() {
    const byId = {}
    ;(getAllNavItems ? getAllNavItems() : []).forEach((item) => (byId[item.id] = { label: item.label, icon: item.icon }))
    return byId
  }

  const navList = document.createElement('div')
  navList.className = 'settings-nav-list'
  let draggingId = null

  function renderNavList() {
    navList.innerHTML = ''
    const items = navItemsById()
    const hidden = state.hiddenNav || []
    const ids = Object.keys(items)
    const order = state.navOrder || ids
    const sorted = [...ids].sort((a, b) => {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib)
    })
    const visibleCount = sorted.filter((id) => !hidden.includes(id)).length

    sorted.forEach((id) => {
      const item = items[id]
      if (!item) return
      const isHidden = hidden.includes(id)
      const isPlugin = id.startsWith('plugin_')
      const row = document.createElement('div')
      row.className = 'settings-nav-row' + (isHidden ? ' nav-hidden' : '')
      row.draggable = !isHidden
      row.dataset.id = id

      const dragHandle = document.createElement('span')
      dragHandle.className = 'settings-nav-handle'
      dragHandle.textContent = '⠿'
      dragHandle.style.visibility = isHidden ? 'hidden' : ''
      const icon = document.createElement('span')
      icon.className = 'settings-nav-icon'
      icon.textContent = item.icon
      const label = document.createElement('span')
      label.className = 'settings-nav-label'
      label.textContent = item.label
      const visBtn = document.createElement('button')
      visBtn.className = 'settings-nav-vis-btn' + (isHidden ? ' off' : '')
      visBtn.title = isHidden ? 'Show in sidebar' : 'Hide from sidebar'
      visBtn.textContent = isHidden ? '○' : '●'
      if (!isHidden && visibleCount <= 1) {
        visBtn.disabled = true
        visBtn.title = 'At least one page must be visible'
      }
      visBtn.onclick = () => {
        state.hiddenNav ||= []
        const i = state.hiddenNav.indexOf(id)
        if (i >= 0) state.hiddenNav.splice(i, 1)
        else state.hiddenNav.push(id)
        onChange()
        redraw()
      }
      row.append(dragHandle, icon, label, visBtn)

      if (isPlugin) {
        const pluginId = id.replace(/^plugin_/, '')
        const removeBtn = document.createElement('button')
        removeBtn.className = 'settings-nav-remove-btn'
        removeBtn.title = 'Remove app'
        removeBtn.textContent = '✕'
        removeBtn.onclick = () => removePlugin && removePlugin(pluginId)
        row.appendChild(removeBtn)
      }

      if (!isHidden) {
        row.addEventListener('dragstart', (e) => {
          draggingId = id
          e.dataTransfer.effectAllowed = 'move'
          setTimeout(() => row.classList.add('dragging'), 0)
        })
        row.addEventListener('dragend', () => {
          row.classList.remove('dragging')
          navList.querySelectorAll('.settings-nav-row').forEach((r) => r.classList.remove('drag-over'))
        })
        row.addEventListener('dragover', (e) => {
          e.preventDefault()
          navList.querySelectorAll('.settings-nav-row').forEach((r) => r.classList.remove('drag-over'))
          if (draggingId !== id) row.classList.add('drag-over')
        })
        row.addEventListener('dragleave', () => row.classList.remove('drag-over'))
        row.addEventListener('drop', (e) => {
          e.preventDefault()
          if (!draggingId || draggingId === id) return
          const current = state.navOrder || sorted
          const from = current.indexOf(draggingId)
          const to = current.indexOf(id)
          const next = [...current]
          next.splice(from, 1)
          next.splice(to, 0, draggingId)
          state.navOrder = next
          draggingId = null
          onChange()
          renderNavList()
        })
      }
      navList.appendChild(row)
    })
  }
  renderNavList()
  navigation.body.appendChild(navList)

  // ── Apps (plugins) ──
  const apps = section('Apps')
  const appsHint = document.createElement('p')
  appsHint.className = 'settings-hint'
  appsHint.textContent = 'Drop a .js plugin file below to add a new page. Anyone can build one.'
  apps.body.appendChild(appsHint)

  const dropZone = document.createElement('div')
  dropZone.className = 'plugin-drop-zone'
  dropZone.innerHTML = `
    <div class="plugin-drop-icon">🔌</div>
    <div class="plugin-drop-label">Drop a .js plugin file here</div>
    <div class="plugin-drop-sub">or <label class="plugin-drop-browse">browse<input type="file" accept=".js" style="display:none"></label></div>
  `
  const fileInput = dropZone.querySelector('input[type=file]')
  const dropMsg = document.createElement('div')
  dropMsg.className = 'plugin-drop-msg'
  dropZone.appendChild(dropMsg)

  function showDropMsg(text, isError) {
    dropMsg.textContent = text
    dropMsg.style.color = isError ? '#c0392b' : 'var(--text-3)'
    dropMsg.style.display = 'block'
    if (!isError) setTimeout(() => (dropMsg.style.display = 'none'), 2000)
  }
  async function install(file) {
    if (!file || !file.name.endsWith('.js')) {
      showDropMsg('Only .js files are supported.', true)
      return
    }
    showDropMsg('Installing…', false)
    try {
      await installPlugin(await file.text())
    } catch (e) {
      showDropMsg(`Error: ${e.message}`, true)
    }
  }
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault()
    dropZone.classList.add('dragover')
  })
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'))
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault()
    dropZone.classList.remove('dragover')
    install(e.dataTransfer.files[0])
  })
  fileInput.onchange = () => install(fileInput.files[0])
  apps.body.appendChild(dropZone)

  const installed = getInstalledPlugins ? getInstalledPlugins() : []
  if (installed.length) {
    const list = document.createElement('div')
    list.className = 'plugin-installed-list'
    installed.forEach((plugin) => {
      const row = document.createElement('div')
      row.className = 'plugin-installed-row'
      row.innerHTML = `<span class="plugin-installed-icon">${esc(plugin.icon || '🔌')}</span><span class="plugin-installed-label">${esc(plugin.label || plugin.id)}</span>`
      const removeBtn = document.createElement('button')
      removeBtn.className = 'plugin-installed-remove'
      removeBtn.textContent = 'Remove'
      removeBtn.onclick = () => removePlugin && removePlugin(plugin.id)
      row.appendChild(removeBtn)
      list.appendChild(row)
    })
    apps.body.appendChild(list)
  }

  const howTo = document.createElement('details')
  howTo.className = 'plugin-how-to'
  howTo.innerHTML = `
    <summary>How to write a plugin</summary>
    <p>Create a <code>.js</code> file that exports the following. The file must be self-contained — no relative imports.</p>
    <pre><code>// Unique ID (no spaces), sidebar label, and emoji icon
export const id    = 'my-app'
export const label = 'My App'
export const icon  = '🔧'

// Called every time your page is shown.
// container — DOM element to render into
// state     — Kuteos app state (read-only)
// onChange  — call after mutating state to trigger sync
export function render(container, state, onChange) {
  container.innerHTML = \`
    &lt;div style="padding:2rem"&gt;
      &lt;h2&gt;Hello from \${label}!&lt;/h2&gt;
      &lt;p&gt;Tasks done: \${Object.values(state.checked).filter(Boolean).length}&lt;/p&gt;
    &lt;/div&gt;
  \`
}</code></pre>
  `
  apps.body.appendChild(howTo)

  wrap.append(account.el, appearance.el, navigation.el, apps.el)
  return wrap
}
