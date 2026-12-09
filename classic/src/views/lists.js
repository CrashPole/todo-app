import { renderGrocery } from './grocery.js'
import { renderBooks } from './books.js'
import { renderGuests } from './guests.js'

const TABS = [
  { id: 'grocery', label: '🛒  Grocery' },
  { id: 'reading', label: '📚  Reading' },
  { id: 'guests', label: '👥  Guests' },
]

// The tab that was open last, so coming back to Lists (or a redraw) keeps it.
let rememberedTab = 'grocery'

// "Lists" page: tabs for Grocery, Reading and Guests.
export function renderLists(state, onChange, user) {
  const page = document.createElement('div')
  page.className = 'lists-page'
  let activeTab = rememberedTab
  let cleanupTab = null

  const tabBar = document.createElement('div')
  tabBar.className = 'lists-tabbar'
  TABS.forEach((tab) => {
    const btn = document.createElement('button')
    btn.className = 'lists-tab' + (tab.id === activeTab ? ' active' : '')
    btn.textContent = tab.label
    btn.onclick = () => {
      if (tab.id === activeTab) return
      activeTab = rememberedTab = tab.id
      tabBar.querySelectorAll('.lists-tab').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      renderTab()
    }
    tabBar.appendChild(btn)
  })
  page.appendChild(tabBar)

  const content = document.createElement('div')
  content.className = 'lists-content'
  page.appendChild(content)

  function runCleanup() {
    if (!cleanupTab) return
    try {
      cleanupTab()
    } catch {}
    cleanupTab = null
  }

  function renderTab() {
    runCleanup()
    content.innerHTML = ''
    let view
    if (activeTab === 'grocery') view = renderGrocery(state, onChange)
    else if (activeTab === 'reading') view = renderBooks(state, onChange)
    else if (activeTab === 'guests') view = renderGuests(state, onChange, user)
    if (!view) return
    content.appendChild(view)
    if (view._cleanup) cleanupTab = view._cleanup
  }

  renderTab()
  page._cleanup = runCleanup
  // Each tab redraws its own parts after a change (see refreshAfterChange in main.js).
  page._updatesItself = true
  return page
}
