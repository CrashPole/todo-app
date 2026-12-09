import { esc } from '../lib/html.js'
import { supabase } from '../lib/supabase.js'
import { uid } from '../lib/ids.js'
import { confirmDialog } from '../lib/confirm.js'
import { saveGroceryShare, loadGroceryShare } from '../state.js'

export const GROCERY_CATEGORIES = [
  'Produce',
  'Dairy & Eggs',
  'Meat & Seafood',
  'Bakery',
  'Frozen',
  'Canned & Dry',
  'Beverages',
  'Snacks',
  'Household',
  'Personal Care',
  'Other',
]

export const GROCERY_ICONS = {
  Produce: '🥦',
  'Dairy & Eggs': '🥚',
  'Meat & Seafood': '🥩',
  Bakery: '🍞',
  Frozen: '🧊',
  'Canned & Dry': '🥫',
  Beverages: '🥤',
  Snacks: '🍪',
  Household: '🧹',
  'Personal Care': '🧴',
  Other: '📦',
}

const LAST_LIST_KEY = 'kuteos_last_grocery_list'

// Splits items into category buckets, unchecked first.
function groupByCategory(items) {
  const groups = {}
  GROCERY_CATEGORIES.forEach((c) => (groups[c] = { unchecked: [], checked: [] }))
  items.forEach((item) => {
    const cat = GROCERY_CATEGORIES.includes(item.category) ? item.category : 'Other'
    ;(item.checked ? groups[cat].checked : groups[cat].unchecked).push(item)
  })
  return groups
}

// Several grocery lists; a list can be shared by link and edited live by others.
export function renderGrocery(state, onChange) {
  state.groceryLists ||= []
  const wrap = document.createElement('div')
  wrap.className = 'grocery-wrap'

  const lastId = localStorage.getItem(LAST_LIST_KEY)
  let activeId = state.groceryLists.find((l) => l.id === lastId)?.id ?? state.groceryLists[0]?.id ?? null
  let ownerChannel = null
  let detailCleanup = null

  const picker = document.createElement('div')
  picker.className = 'grocery-picker-row'
  wrap.appendChild(picker)
  const detail = document.createElement('div')
  detail.className = 'grocery-detail-area'
  wrap.appendChild(detail)

  // ── "New list" dialog ──
  const newListModal = document.createElement('div')
  newListModal.className = 'modal-backdrop'
  newListModal.innerHTML = `
    <div class="modal">
      <h3>New Grocery List</h3>
      <div class="modal-field"><label>List name</label><input type="text" id="gl-name" placeholder="e.g. Weekly Shop, Costco Run…"></div>
      <div class="modal-actions">
        <button class="btn-cancel" id="gl-cancel">Cancel</button>
        <button class="btn-add-task" id="gl-create">Create</button>
      </div>
    </div>
  `
  document.body.appendChild(newListModal)
  const nameInput = newListModal.querySelector('#gl-name')

  function openNewList() {
    nameInput.value = ''
    newListModal.classList.add('open')
    setTimeout(() => nameInput.focus(), 60)
  }
  function closeNewList() {
    newListModal.classList.remove('open')
  }
  function createList() {
    const name = nameInput.value.trim()
    if (!name) {
      nameInput.focus()
      return
    }
    const list = { id: uid(), name, shareToken: null, items: [], createdAt: new Date().toISOString() }
    state.groceryLists.unshift(list)
    activeId = list.id
    localStorage.setItem(LAST_LIST_KEY, list.id)
    onChange()
    closeNewList()
    renderPicker()
    renderDetail()
  }
  newListModal.querySelector('#gl-cancel').onclick = closeNewList
  newListModal.querySelector('#gl-create').onclick = createList
  newListModal.addEventListener('click', (e) => e.target === newListModal && closeNewList())
  nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') createList()
    if (e.key === 'Escape') closeNewList()
  })

  function renderPicker() {
    picker.innerHTML = ''
    const newBtn = document.createElement('button')
    newBtn.className = 'grocery-new-btn'
    newBtn.textContent = '+ New list'
    newBtn.onclick = openNewList
    picker.appendChild(newBtn)
    state.groceryLists.forEach((list) => {
      const chip = document.createElement('button')
      chip.className = 'grocery-chip' + (list.id === activeId ? ' active' : '')
      const remaining = list.items.filter((i) => !i.checked).length
      chip.innerHTML = `<span>${esc(list.name)}</span>${
        remaining > 0 ? `<span class="grocery-chip-count">${remaining}</span>` : ''
      }`
      chip.onclick = () => {
        activeId = list.id
        localStorage.setItem(LAST_LIST_KEY, list.id)
        renderPicker()
        renderDetail()
      }
      picker.appendChild(chip)
    })
  }

  const activeList = () => state.groceryLists.find((l) => l.id === activeId) ?? null

  // ── Live sync with the shared copy ──
  function unsubscribeOwner() {
    if (ownerChannel) {
      supabase.removeChannel(ownerChannel)
      ownerChannel = null
    }
  }
  function subscribeOwner(list) {
    unsubscribeOwner()
    if (!list.shareToken) return
    ownerChannel = supabase
      .channel('grocery-owner-' + list.shareToken)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'grocery_shares', filter: `token=eq.${list.shareToken}` },
        (payload) => {
          if (!payload.new?.items) return
          list.items = payload.new.items
          onChange()
          renderDetail()
        },
      )
      .subscribe()
  }
  function pushShare(list) {
    if (list.shareToken) saveGroceryShare(list.shareToken, list.name, list.items).catch(() => {})
  }
  async function share(list, button) {
    if (!list.shareToken) {
      list.shareToken = uid()
      onChange()
    }
    button.textContent = '⏳ Sharing…'
    button.disabled = true
    await saveGroceryShare(list.shareToken, list.name, list.items).catch(() => {})
    const url = `${location.origin}${location.pathname}?grocery=${list.shareToken}`
    navigator.clipboard.writeText(url).catch(() => {})
    button.textContent = '✅ Copied!'
    button.disabled = false
    setTimeout(() => (button.innerHTML = '🔗 Share'), 2500)
    renderDetail()
    subscribeOwner(list)
  }

  function renderDetail() {
    detail.innerHTML = ''
    if (detailCleanup) {
      detailCleanup()
      detailCleanup = null
    }
    const list = activeList()
    if (!list) {
      detail.innerHTML = state.groceryLists.length
        ? '<div class="grocery-empty-detail">Select a list above</div>'
        : '<div class="grocery-empty-detail">Create your first grocery list with the button above</div>'
      return
    }

    // Header: editable name + actions
    const head = document.createElement('div')
    head.className = 'grocery-detail-head'
    const listName = document.createElement('input')
    listName.className = 'grocery-list-name-input'
    listName.value = list.name
    listName.onblur = () => {
      const name = listName.value.trim()
      if (name && name !== list.name) {
        list.name = name
        pushShare(list)
        onChange()
        renderPicker()
      } else {
        listName.value = list.name
      }
    }
    listName.addEventListener('keydown', (e) => e.key === 'Enter' && listName.blur())

    const headRight = document.createElement('div')
    headRight.className = 'grocery-head-right'
    const shareBtn = document.createElement('button')
    shareBtn.className = 'btn-secondary'
    shareBtn.innerHTML = '🔗 Share'
    shareBtn.onclick = () => share(list, shareBtn)
    const clearBtn = document.createElement('button')
    clearBtn.className = 'btn-secondary'
    clearBtn.innerHTML = '✓ Clear checked'
    clearBtn.onclick = () => {
      list.items = list.items.filter((i) => !i.checked)
      pushShare(list)
      onChange()
      renderPicker()
      renderDetail()
    }
    const deleteBtn = document.createElement('button')
    deleteBtn.className = 'btn-secondary'
    deleteBtn.style.color = '#993C1D'
    deleteBtn.innerHTML = '🗑 Delete list'
    deleteBtn.onclick = () => {
      confirmDialog(`Delete list "<strong>${esc(list.name)}</strong>"? This cannot be undone.`, () => {
        state.groceryLists = state.groceryLists.filter((l) => l.id !== list.id)
        activeId = state.groceryLists[0]?.id ?? null
        if (activeId) localStorage.setItem(LAST_LIST_KEY, activeId)
        else localStorage.removeItem(LAST_LIST_KEY)
        unsubscribeOwner()
        onChange()
        renderPicker()
        renderDetail()
      })
    }
    headRight.append(shareBtn, clearBtn, deleteBtn)
    head.append(listName, headRight)
    detail.appendChild(head)

    // Share bar once the list has a link
    if (list.shareToken) {
      const bar = document.createElement('div')
      bar.className = 'grocery-share-bar'
      const url = `${location.origin}${location.pathname}?grocery=${list.shareToken}`
      const urlInput = document.createElement('input')
      urlInput.className = 'grocery-share-url'
      urlInput.readOnly = true
      urlInput.value = url
      urlInput.onclick = () => urlInput.select()
      const copyBtn = document.createElement('button')
      copyBtn.className = 'grocery-copy-btn'
      copyBtn.textContent = 'Copy link'
      copyBtn.onclick = () => {
        navigator.clipboard.writeText(url).catch(() => {})
        copyBtn.textContent = 'Copied!'
        setTimeout(() => (copyBtn.textContent = 'Copy link'), 2000)
      }
      const live = document.createElement('span')
      live.className = 'grocery-live-badge'
      live.textContent = '● Live'
      live.title = 'Collaborators can edit this list in real-time'
      bar.append(urlInput, copyBtn, live)
      detail.appendChild(bar)
    }

    // Add item row
    const addRow = document.createElement('div')
    addRow.className = 'grocery-add-row'
    const itemName = document.createElement('input')
    itemName.className = 'grocery-add-name'
    itemName.placeholder = 'Add item…'
    itemName.type = 'text'
    const itemQty = document.createElement('input')
    itemQty.className = 'grocery-add-qty'
    itemQty.placeholder = 'Qty'
    itemQty.type = 'text'
    const itemCat = document.createElement('select')
    itemCat.className = 'grocery-add-cat'
    GROCERY_CATEGORIES.forEach((c) => {
      const opt = document.createElement('option')
      opt.value = c
      opt.textContent = `${GROCERY_ICONS[c]} ${c}`
      itemCat.appendChild(opt)
    })
    const addBtn = document.createElement('button')
    addBtn.className = 'btn-action grocery-add-btn'
    addBtn.textContent = '+ Add'
    function addItem() {
      const name = itemName.value.trim()
      if (!name) {
        itemName.focus()
        return
      }
      list.items.push({ id: uid(), name, qty: itemQty.value.trim(), category: itemCat.value, checked: false, notes: '' })
      itemName.value = ''
      itemQty.value = ''
      itemName.focus()
      pushShare(list)
      onChange()
      renderPicker()
      renderItems()
    }
    addBtn.onclick = addItem
    itemName.addEventListener('keydown', (e) => e.key === 'Enter' && addItem())
    itemQty.addEventListener('keydown', (e) => e.key === 'Enter' && addItem())
    addRow.append(itemName, itemQty, itemCat, addBtn)
    detail.appendChild(addRow)

    const itemsArea = document.createElement('div')
    itemsArea.className = 'grocery-items-area'
    detail.appendChild(itemsArea)

    function renderItems() {
      itemsArea.innerHTML = ''
      if (!list.items.length) {
        itemsArea.innerHTML = '<div class="grocery-items-empty">No items yet — add one above</div>'
        return
      }
      const total = list.items.length
      const inCart = list.items.filter((i) => i.checked).length
      const stats = document.createElement('div')
      stats.className = 'grocery-stats'
      stats.innerHTML = `
        <span class="stat-chip"><strong>${total - inCart}</strong> remaining</span>
        <span class="stat-chip" style="color:#3B6D11"><strong>${inCart}</strong> in cart</span>
        <span class="stat-chip"><strong>${total}</strong> total</span>
      `
      itemsArea.appendChild(stats)

      const pct = total ? Math.round((inCart / total) * 100) : 0
      const progWrap = document.createElement('div')
      progWrap.className = 'grocery-prog-wrap'
      const prog = document.createElement('div')
      prog.className = 'grocery-prog-bar' + (pct === 100 ? ' complete' : '')
      prog.style.width = pct + '%'
      progWrap.appendChild(prog)
      itemsArea.appendChild(progWrap)

      const groups = groupByCategory(list.items)
      GROCERY_CATEGORIES.forEach((cat) => {
        const { unchecked, checked } = groups[cat]
        if (!unchecked.length && !checked.length) return
        const group = document.createElement('div')
        group.className = 'grocery-group'
        const groupHead = document.createElement('div')
        groupHead.className = 'grocery-group-head'
        groupHead.innerHTML = `<span class="grocery-group-icon">${GROCERY_ICONS[cat]}</span><span class="grocery-group-name">${cat}</span><span class="grocery-group-count">${unchecked.length} left</span>`
        group.appendChild(groupHead)
        ;[...unchecked, ...checked].forEach((item) => group.appendChild(renderItem(item)))
        itemsArea.appendChild(group)
      })
    }

    function renderItem(item) {
      const row = document.createElement('div')
      row.className = 'grocery-item' + (item.checked ? ' checked' : '')
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = item.checked
      checkbox.className = 'grocery-cb'
      checkbox.onchange = () => {
        item.checked = checkbox.checked
        pushShare(list)
        onChange()
        renderPicker()
        renderItems()
      }
      const name = document.createElement('span')
      name.className = 'grocery-item-name'
      name.contentEditable = true
      name.spellcheck = false
      name.textContent = item.name
      name.onblur = () => {
        const value = name.textContent.trim()
        if (value && value !== item.name) {
          item.name = value
          pushShare(list)
          onChange()
        } else {
          name.textContent = item.name
        }
      }
      name.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        name.blur()
      })
      const qty = document.createElement('span')
      qty.className = 'grocery-item-qty'
      qty.contentEditable = true
      qty.spellcheck = false
      qty.textContent = item.qty || ''
      qty.dataset.placeholder = 'qty'
      qty.onblur = () => {
        item.qty = qty.textContent.trim()
        pushShare(list)
        onChange()
      }
      qty.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return
        e.preventDefault()
        qty.blur()
      })
      const del = document.createElement('button')
      del.className = 'row-del'
      del.textContent = '×'
      del.onclick = () => {
        list.items = list.items.filter((i) => i.id !== item.id)
        pushShare(list)
        onChange()
        renderPicker()
        renderItems()
      }
      row.append(checkbox, name, qty, del)
      return row
    }

    renderItems()
    subscribeOwner(list)
    detailCleanup = unsubscribeOwner
  }

  renderPicker()
  renderDetail()
  wrap._cleanup = () => {
    unsubscribeOwner()
    newListModal.remove()
    if (detailCleanup) detailCleanup()
  }
  return wrap
}

// Public page opened from a "?grocery=<token>" link: anyone with the link can add, tick and remove items.
export async function renderSharedGroceryList() {
  const token = new URLSearchParams(location.search).get('grocery')
  const app = document.getElementById('app')
  app.style.cssText = 'background:#f5f4f0;min-height:100vh;font-family:system-ui,-apple-system,sans-serif'
  app.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;color:#b4b2a9;font-size:14px">Loading…</div>'

  const share = await loadGroceryShare(token)
  if (!share) {
    app.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:inherit"><div style="text-align:center"><div style="font-size:40px;margin-bottom:1rem">🛒</div><p style="color:#888780">List not found or link has expired.</p></div></div>'
    return
  }

  let items = share.items || []
  const listName = share.name || 'Grocery List'
  app.innerHTML = ''
  const page = document.createElement('div')
  page.style.cssText = 'max-width:680px;margin:0 auto;padding:1.5rem 1rem 4rem'
  app.appendChild(page)

  const backRow = document.createElement('div')
  backRow.style.cssText = 'margin-bottom:.75rem'
  const back = document.createElement('a')
  back.href = location.pathname
  back.style.cssText =
    'font-size:13px;color:#7F77DD;text-decoration:none;font-weight:500;display:inline-flex;align-items:center;gap:4px'
  back.innerHTML = '← Kuteos'
  back.onmouseenter = () => (back.style.textDecoration = 'underline')
  back.onmouseleave = () => (back.style.textDecoration = 'none')
  backRow.appendChild(back)
  page.appendChild(backRow)

  const header = document.createElement('div')
  header.style.cssText =
    'background:#fff;border-radius:14px;padding:1.25rem 1.5rem;margin-bottom:1rem;border:0.5px solid #d3d1c7;display:flex;align-items:center;justify-content:space-between;gap:12px'
  header.innerHTML = `
    <div>
      <div style="font-size:11px;color:#b4b2a9;text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Shared grocery list</div>
      <h1 style="font-size:20px;font-weight:600;color:#1a1a18;letter-spacing:-.3px">${esc(listName)}</h1>
    </div>
  `
  const live = document.createElement('span')
  live.style.cssText =
    'font-size:11px;color:#3B6D11;background:#EAF3DE;border-radius:999px;padding:3px 10px;font-weight:600;white-space:nowrap'
  live.textContent = '● Live'
  header.appendChild(live)
  page.appendChild(header)

  const inputStyle = 'border:0.5px solid #d3d1c7;border-radius:8px;font-family:inherit;outline:none;color:#1a1a18'
  const focusRing = (el) => {
    el.onfocus = () => (el.style.borderColor = '#7F77DD')
    el.onblur = () => (el.style.borderColor = '#d3d1c7')
  }
  const addRow = document.createElement('div')
  addRow.style.cssText =
    'display:flex;gap:6px;margin-bottom:1rem;background:#fff;border-radius:12px;padding:.875rem 1rem;border:0.5px solid #d3d1c7'
  const nameInput = document.createElement('input')
  nameInput.placeholder = 'Add item…'
  nameInput.style.cssText = `flex:1;${inputStyle};padding:7px 10px;font-size:14px`
  focusRing(nameInput)
  const qtyInput = document.createElement('input')
  qtyInput.placeholder = 'Qty'
  qtyInput.style.cssText = `width:60px;${inputStyle};padding:7px 8px;font-size:14px`
  focusRing(qtyInput)
  const catSelect = document.createElement('select')
  catSelect.style.cssText = `${inputStyle};padding:7px 8px;font-size:13px;background:#fff`
  GROCERY_CATEGORIES.forEach((c) => {
    const opt = document.createElement('option')
    opt.value = c
    opt.textContent = `${GROCERY_ICONS[c]} ${c}`
    catSelect.appendChild(opt)
  })
  const addBtn = document.createElement('button')
  addBtn.textContent = '+ Add'
  addBtn.style.cssText =
    'background:#7F77DD;color:#fff;border:none;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap;font-family:inherit'

  async function addItem() {
    const name = nameInput.value.trim()
    if (!name) {
      nameInput.focus()
      return
    }
    items.push({ id: uid(), name, qty: qtyInput.value.trim(), category: catSelect.value, checked: false })
    nameInput.value = ''
    qtyInput.value = ''
    nameInput.focus()
    await save()
    renderItems()
  }
  addBtn.onclick = addItem
  nameInput.addEventListener('keydown', (e) => e.key === 'Enter' && addItem())
  addRow.append(nameInput, qtyInput, catSelect, addBtn)
  page.appendChild(addRow)

  const itemsArea = document.createElement('div')
  page.appendChild(itemsArea)

  async function save() {
    await saveGroceryShare(token, listName, items).catch(() => {})
  }

  function renderItems() {
    itemsArea.innerHTML = ''
    if (!items.length) {
      itemsArea.innerHTML =
        '<div style="text-align:center;color:#b4b2a9;font-size:13px;padding:2rem 0">No items yet — add one above</div>'
      return
    }
    const total = items.length
    const inCart = items.filter((i) => i.checked).length
    const pct = total ? Math.round((inCart / total) * 100) : 0

    const stats = document.createElement('div')
    stats.style.cssText = 'display:flex;gap:12px;margin-bottom:.5rem;flex-wrap:wrap'
    stats.innerHTML = `
      <span style="font-size:13px;color:#888780"><strong style="color:#1a1a18">${total - inCart}</strong> remaining</span>
      <span style="font-size:13px;color:#3B6D11"><strong>${inCart}</strong> in cart</span>
      <span style="font-size:13px;color:#888780"><strong style="color:#1a1a18">${total}</strong> total</span>
    `
    itemsArea.appendChild(stats)

    const progWrap = document.createElement('div')
    progWrap.style.cssText = 'height:3px;background:#e8e6df;border-radius:999px;margin-bottom:1rem;overflow:hidden'
    const prog = document.createElement('div')
    prog.style.cssText = `height:100%;border-radius:999px;width:${pct}%;background:${
      pct === 100 ? '#5AAD6F' : '#7F77DD'
    };transition:width .3s`
    progWrap.appendChild(prog)
    itemsArea.appendChild(progWrap)

    const groups = groupByCategory(items)
    GROCERY_CATEGORIES.forEach((cat) => {
      const { unchecked, checked } = groups[cat]
      if (!unchecked.length && !checked.length) return
      const group = document.createElement('div')
      group.style.cssText =
        'background:#fff;border:0.5px solid #d3d1c7;border-radius:12px;margin-bottom:10px;overflow:hidden'
      const head = document.createElement('div')
      head.style.cssText = 'padding:.625rem 1rem;border-bottom:0.5px solid #e8e6df;display:flex;align-items:center;gap:8px'
      head.innerHTML = `<span style="font-size:16px">${GROCERY_ICONS[cat]}</span><span style="font-size:13px;font-weight:600;color:#1a1a18;flex:1">${cat}</span><span style="font-size:11px;color:#888780">${unchecked.length} left</span>`
      group.appendChild(head)

      ;[...unchecked, ...checked].forEach((item) => {
        const row = document.createElement('div')
        row.style.cssText = `display:flex;align-items:center;gap:10px;padding:.625rem 1rem;border-bottom:0.5px solid #f0eeea;transition:background .1s;${
          item.checked ? 'opacity:.55' : ''
        }`
        const checkbox = document.createElement('input')
        checkbox.type = 'checkbox'
        checkbox.checked = item.checked
        checkbox.style.cssText = 'width:16px;height:16px;accent-color:#7F77DD;flex-shrink:0;cursor:pointer'
        checkbox.onchange = async () => {
          item.checked = checkbox.checked
          await save()
          renderItems()
        }
        const label = document.createElement('span')
        label.style.cssText = `flex:1;font-size:14px;color:#1a1a18;${
          item.checked ? 'text-decoration:line-through;color:#b4b2a9' : ''
        }`
        label.textContent = item.name + (item.qty ? ` (${item.qty})` : '')
        const del = document.createElement('button')
        del.textContent = '×'
        del.style.cssText =
          'color:#b4b2a9;font-size:18px;padding:0 4px;line-height:1;cursor:pointer;background:none;border:none;opacity:0;transition:opacity .1s'
        row.onmouseenter = () => (del.style.opacity = '1')
        row.onmouseleave = () => (del.style.opacity = '0')
        del.onclick = async () => {
          items = items.filter((i) => i.id !== item.id)
          await save()
          renderItems()
        }
        row.append(checkbox, label, del)
        group.appendChild(row)
      })
      itemsArea.appendChild(group)
    })
  }

  renderItems()
  const channel = supabase
    .channel('grocery-shared-' + token)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'grocery_shares', filter: `token=eq.${token}` },
      (payload) => {
        if (!payload.new?.items) return
        items = payload.new.items
        renderItems()
      },
    )
    .subscribe()
  window.addEventListener('beforeunload', () => supabase.removeChannel(channel), { once: true })
}
