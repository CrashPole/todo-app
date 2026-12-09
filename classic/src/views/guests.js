import { esc } from '../lib/html.js'
import { uid } from '../lib/ids.js'
import { saveGuestShare, loadGuestShare } from '../state.js'

const RSVP = {
  pending: { label: 'Pending', bg: '#F1EFE8', color: '#5F5E5A' },
  yes: { label: 'Attending', bg: '#EAF3DE', color: '#3B6D11' },
  no: { label: 'Declined', bg: '#FAECE7', color: '#993C1D' },
}

const FILTERS = [
  ['all', 'All'],
  ['pending', 'Pending'],
  ['yes', 'Attending'],
  ['no', 'Declined'],
]

// Guest list for one event, with a read-only share link.
export function renderGuests(state, onChange, user) {
  state.guests ||= []
  state.guestEventName ||= ''
  const wrap = document.createElement('div')
  wrap.className = 'view-wrap'

  const header = document.createElement('div')
  header.className = 'view-header'
  const title = document.createElement('h2')
  title.className = 'view-title'
  title.textContent = 'Guest List'
  const actions = document.createElement('div')
  actions.style.cssText = 'display:flex;gap:8px'
  const shareBtn = document.createElement('button')
  shareBtn.className = 'btn-secondary'
  shareBtn.textContent = '🔗 Share'
  const addBtn = document.createElement('button')
  addBtn.className = 'btn-action'
  addBtn.textContent = '+ Add Guest'
  actions.append(shareBtn, addBtn)
  header.append(title, actions)
  wrap.appendChild(header)

  const eventRow = document.createElement('div')
  eventRow.className = 'event-name-row'
  eventRow.innerHTML = '<label>Event name</label>'
  const eventInput = document.createElement('input')
  eventInput.type = 'text'
  eventInput.placeholder = 'e.g. Birthday Party, Wedding…'
  eventInput.className = 'event-name-input'
  eventInput.value = state.guestEventName
  eventInput.onchange = () => {
    state.guestEventName = eventInput.value
    onChange()
  }
  eventRow.appendChild(eventInput)
  wrap.appendChild(eventRow)

  const stats = document.createElement('div')
  stats.className = 'stats-bar'
  wrap.appendChild(stats)

  let filter = 'all'
  const tabs = document.createElement('div')
  tabs.className = 'tab-bar'
  FILTERS.forEach(([id, label]) => {
    const btn = document.createElement('button')
    btn.className = 'tab-btn' + (id === filter ? ' active' : '')
    btn.textContent = label
    btn.onclick = () => {
      filter = id
      tabs.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      renderList()
    }
    tabs.appendChild(btn)
  })
  wrap.appendChild(tabs)

  const list = document.createElement('div')
  list.className = 'guests-list'
  wrap.appendChild(list)

  function renderList() {
    list.innerHTML = ''
    const countOf = (rsvp) => state.guests.filter((g) => g.rsvp === rsvp).length
    stats.innerHTML = `
      <span class="stat-chip"><strong>${state.guests.length}</strong> invited</span>
      <span class="stat-chip" style="color:#3B6D11"><strong>${countOf('yes')}</strong> attending</span>
      <span class="stat-chip" style="color:#993C1D"><strong>${countOf('no')}</strong> declined</span>
      <span class="stat-chip" style="color:#5F5E5A"><strong>${countOf('pending')}</strong> pending</span>
    `
    const shown = filter === 'all' ? [...state.guests] : state.guests.filter((g) => g.rsvp === filter)
    if (!shown.length) {
      list.innerHTML = `<div class="empty-msg">${
        filter === 'all' ? 'No guests yet — add your first!' : 'No guests in this category.'
      }</div>`
      return
    }
    shown.forEach((guest) => {
      const row = document.createElement('div')
      row.className = 'guest-row'
      const rsvp = RSVP[guest.rsvp] || RSVP.pending
      row.innerHTML = `
        <div class="guest-avatar">${esc(guest.name.charAt(0).toUpperCase())}</div>
        <div class="guest-info">
          <div class="guest-name">${esc(guest.name)}</div>
          ${guest.email ? `<div class="guest-sub">${esc(guest.email)}</div>` : ''}
          ${guest.dietary ? `<div class="guest-sub">🥗 ${esc(guest.dietary)}</div>` : ''}
          ${guest.notes ? `<div class="guest-sub" style="color:#b4b2a9">${esc(guest.notes)}</div>` : ''}
        </div>
        <select class="rsvp-select" style="background:${rsvp.bg};color:${rsvp.color}">
          <option value="pending" ${guest.rsvp === 'pending' ? 'selected' : ''}>Pending</option>
          <option value="yes" ${guest.rsvp === 'yes' ? 'selected' : ''}>Attending</option>
          <option value="no" ${guest.rsvp === 'no' ? 'selected' : ''}>Declined</option>
        </select>
        <button class="icon-btn-sm" title="Edit" data-edit>✏️</button>
        <button class="row-del" title="Remove">×</button>
      `
      row.querySelector('.rsvp-select').onchange = (e) => {
        const i = state.guests.findIndex((g) => g.id === guest.id)
        if (i !== -1) state.guests[i].rsvp = e.target.value
        pushShare()
        onChange()
        renderList()
      }
      row.querySelector('[data-edit]').onclick = () => openModal(guest)
      row.querySelector('.row-del').onclick = () => {
        state.guests = state.guests.filter((g) => g.id !== guest.id)
        pushShare()
        onChange()
        renderList()
      }
      list.appendChild(row)
    })
  }

  // Keep the shared copy up to date once a share link exists.
  function pushShare() {
    if (state.guestShareToken && user) {
      saveGuestShare(state.guestShareToken, user.id, state.guestEventName || 'Guest List', state.guests).catch(() => {})
    }
  }

  shareBtn.onclick = async () => {
    if (!state.guestShareToken) {
      state.guestShareToken = uid()
      onChange()
    }
    shareBtn.textContent = '⏳ Sharing…'
    shareBtn.disabled = true
    await saveGuestShare(state.guestShareToken, user?.id, state.guestEventName || 'Guest List', state.guests).catch(
      () => {},
    )
    const url = `${location.origin}${location.pathname}?guests=${state.guestShareToken}`
    navigator.clipboard.writeText(url).catch(() => {})
    shareBtn.textContent = '✅ Link copied!'
    shareBtn.disabled = false
    setTimeout(() => (shareBtn.textContent = '🔗 Share'), 2500)
  }

  const modal = document.createElement('div')
  modal.className = 'modal-backdrop'
  modal.innerHTML = `
    <div class="modal">
      <h3 id="g-modal-h">Add Guest</h3>
      <div class="modal-field"><label>Name *</label><input type="text" id="g-name" placeholder="Full name"></div>
      <div class="modal-field"><label>Email</label><input type="email" id="g-email" placeholder="email@example.com"></div>
      <div class="modal-field"><label>Phone</label><input type="text" id="g-phone" placeholder="Phone number"></div>
      <div class="modal-field"><label>RSVP</label>
        <select id="g-rsvp">
          <option value="pending">Pending</option>
          <option value="yes">Attending</option>
          <option value="no">Declined</option>
        </select>
      </div>
      <div class="modal-field"><label>Dietary requirements</label><input type="text" id="g-dietary" placeholder="e.g. vegetarian, gluten-free"></div>
      <div class="modal-field"><label>Notes</label><input type="text" id="g-notes" placeholder="Optional notes"></div>
      <div class="modal-actions">
        <button class="btn-cancel" id="g-cancel">Cancel</button>
        <button class="btn-add-task" id="g-save">Save</button>
      </div>
    </div>
  `
  document.body.appendChild(modal)
  const field = (id) => modal.querySelector(id)

  let editing = null
  function openModal(guest = null) {
    editing = guest
    field('#g-modal-h').textContent = guest ? 'Edit Guest' : 'Add Guest'
    field('#g-name').value = guest?.name || ''
    field('#g-email').value = guest?.email || ''
    field('#g-phone').value = guest?.phone || ''
    field('#g-rsvp').value = guest?.rsvp || 'pending'
    field('#g-dietary').value = guest?.dietary || ''
    field('#g-notes').value = guest?.notes || ''
    modal.classList.add('open')
    setTimeout(() => field('#g-name').focus(), 60)
  }
  function closeModal() {
    modal.classList.remove('open')
    editing = null
  }
  function save() {
    const name = field('#g-name').value.trim()
    if (!name) {
      field('#g-name').focus()
      return
    }
    const guest = {
      id: editing?.id || uid(),
      name,
      email: field('#g-email').value.trim(),
      phone: field('#g-phone').value.trim(),
      rsvp: field('#g-rsvp').value,
      dietary: field('#g-dietary').value.trim(),
      notes: field('#g-notes').value.trim(),
      addedAt: editing?.addedAt || new Date().toISOString(),
    }
    if (editing) {
      const i = state.guests.findIndex((g) => g.id === editing.id)
      if (i !== -1) state.guests[i] = guest
    } else {
      state.guests.push(guest)
    }
    pushShare()
    onChange()
    closeModal()
    renderList()
  }

  field('#g-cancel').onclick = closeModal
  field('#g-save').onclick = save
  modal.addEventListener('click', (e) => e.target === modal && closeModal())
  field('#g-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') save()
    if (e.key === 'Escape') closeModal()
  })
  addBtn.onclick = () => openModal()
  renderList()
  wrap._cleanup = () => modal.remove()
  return wrap
}

// Public read-only page opened from a "?guests=<token>" link.
export async function renderSharedGuestList() {
  const token = new URLSearchParams(location.search).get('guests')
  const app = document.getElementById('app')
  app.style.cssText = 'background:#f5f4f0;min-height:100vh;font-family:system-ui,-apple-system,sans-serif'
  app.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;color:#b4b2a9;font-size:14px">Loading…</div>'

  const share = await loadGuestShare(token)
  if (!share) {
    app.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:inherit"><div style="text-align:center"><div style="font-size:40px;margin-bottom:1rem">🔍</div><p style="color:#888780">Guest list not found or link has expired.</p></div></div>'
    return
  }

  const guests = share.guests || []
  const attending = guests.filter((g) => g.rsvp === 'yes').length
  app.innerHTML = ''
  const page = document.createElement('div')
  page.style.cssText = 'max-width:600px;margin:0 auto;padding:2rem 1rem'
  page.innerHTML = `
    <div style="background:#fff;border-radius:12px;padding:1.5rem;margin-bottom:1rem;border:0.5px solid #d3d1c7">
      <div style="font-size:11px;color:#b4b2a9;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Guest List</div>
      <h1 style="font-size:20px;font-weight:500;color:#1a1a18;margin-bottom:6px">${esc(share.event_name || 'Guest List')}</h1>
      <div style="font-size:13px;color:#888780">${guests.length} invited · ${attending} attending</div>
    </div>
  `
  guests.forEach((guest) => {
    const rsvp = RSVP[guest.rsvp] || RSVP.pending
    const row = document.createElement('div')
    row.style.cssText =
      'background:#fff;border-radius:10px;padding:.9rem 1rem;margin-bottom:8px;border:0.5px solid #d3d1c7;display:flex;align-items:center;gap:12px'
    row.innerHTML = `
      <div style="width:36px;height:36px;border-radius:50%;background:#f5f4f0;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:500;color:#888780;flex-shrink:0">${esc(guest.name.charAt(0).toUpperCase())}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:500;color:#1a1a18">${esc(guest.name)}</div>
        ${guest.email ? `<div style="font-size:12px;color:#888780">${esc(guest.email)}</div>` : ''}
        ${guest.dietary ? `<div style="font-size:12px;color:#888780">🥗 ${esc(guest.dietary)}</div>` : ''}
      </div>
      <span style="font-size:11px;padding:3px 10px;border-radius:999px;background:${rsvp.bg};color:${rsvp.color};font-weight:500;white-space:nowrap">${rsvp.label}</span>
    `
    page.appendChild(row)
  })
  app.appendChild(page)
}
