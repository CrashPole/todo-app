import { esc } from '../lib/html.js'
import { uid } from '../lib/ids.js'

function relativeTime(iso) {
  const date = new Date(iso)
  const now = new Date()
  const ms = now - date
  if (ms < 60_000) return 'Just now'
  if (ms < 3_600_000) return Math.floor(ms / 60_000) + 'm ago'
  if (ms < 86_400_000) return Math.floor(ms / 3_600_000) + 'h ago'
  if (ms < 7 * 86_400_000) {
    return date.toLocaleDateString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  }
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  })
}

function fullDate(iso) {
  return new Date(iso).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}

const isMobile = () => window.innerWidth < 768

// The note that was open last, so a redraw (e.g. a change synced from another device) keeps it open.
let rememberedNoteId = null

const EMPTY_HTML = '<div class="journal-empty">No notes yet. Click <strong>+ New</strong>.</div>'

// Notes ("journal" in the stored state): list on the left, editor on the right.
// Deleting moves a note to "Recently deleted" first.
export function renderNotes(state, onChange) {
  state.journal ||= []
  state.journalArchive ||= []
  const wrap = document.createElement('div')
  wrap.className = 'journal-wrap'

  const left = document.createElement('div')
  left.className = 'journal-left'
  const leftHead = document.createElement('div')
  leftHead.className = 'journal-left-head'
  const title = document.createElement('h2')
  title.className = 'view-title'
  title.style.margin = '0'
  title.textContent = 'Notes'
  const newBtn = document.createElement('button')
  newBtn.className = 'btn-action'
  newBtn.textContent = '+ New'
  leftHead.append(title, newBtn)
  left.appendChild(leftHead)

  const searchWrap = document.createElement('div')
  searchWrap.className = 'notes-search-wrap'
  const searchInput = document.createElement('input')
  searchInput.className = 'notes-search'
  searchInput.placeholder = 'Search notes…'
  searchInput.type = 'search'
  searchWrap.appendChild(searchInput)
  left.appendChild(searchWrap)

  const list = document.createElement('div')
  list.className = 'journal-entry-list'
  left.appendChild(list)

  const right = document.createElement('div')
  right.className = 'journal-right'
  wrap.append(left, right)

  const remembered = state.journal.find((n) => n.id === rememberedNoteId && !n.archived)
  let selectedId = remembered ? remembered.id : state.journal.length ? state.journal[0].id : null
  let query = ''
  let saveTimer = null

  // On phones only one pane is shown at a time.
  function showPane(which) {
    if (!isMobile()) return
    left.style.display = which === 'left' ? 'flex' : 'none'
    right.style.display = which === 'right' ? 'block' : 'none'
  }
  function addBackButton(editor) {
    const back = document.createElement('button')
    back.className = 'btn-cancel-plain'
    back.style.cssText = 'display:none;margin-bottom:.5rem;padding-left:0;font-size:14px'
    back.textContent = '← Back'
    back.onclick = () => showPane('left')
    if (isMobile()) back.style.display = 'inline-flex'
    editor.prepend(back)
  }

  function visibleNotes() {
    const q = query.trim().toLowerCase()
    const active = state.journal.filter((n) => !n.archived)
    return q ? active.filter((n) => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)) : active
  }

  function renderList() {
    list.innerHTML = ''
    const notes = visibleNotes()
    const deleted = state.journal.filter((n) => n.archived)
    if (!notes.length && !deleted.length) {
      list.innerHTML = '<div class="journal-list-empty">No notes yet</div>'
      return
    }
    if (!notes.length && query) list.innerHTML = '<div class="journal-list-empty">No matching notes</div>'
    notes.forEach((note) => list.appendChild(renderListItem(note)))

    if (deleted.length) {
      const toggle = document.createElement('button')
      toggle.className = 'notes-archive-toggle'
      toggle.innerHTML = `<span>🗂 Recently deleted (${deleted.length})</span><span class="notes-archive-chevron">›</span>`
      let open = false
      const archiveList = document.createElement('div')
      archiveList.className = 'notes-archive-list'
      archiveList.style.display = 'none'
      toggle.onclick = () => {
        open = !open
        archiveList.style.display = open ? 'block' : 'none'
        toggle.querySelector('.notes-archive-chevron').style.transform = open ? 'rotate(90deg)' : ''
        if (!open) return
        archiveList.innerHTML = ''
        deleted.forEach((note) => archiveList.appendChild(renderListItem(note, true)))
      }
      list.append(toggle, archiveList)
    }
  }

  function renderListItem(note, isDeleted = false) {
    const item = document.createElement('div')
    item.className =
      'journal-list-item' + (note.id === selectedId ? ' active' : '') + (isDeleted ? ' archived-note' : '')
    const preview = note.content.replace(/\n/g, ' ').slice(0, 80)
    item.innerHTML = `
      <div class="jli-meta-row">
        <div class="jli-title">${esc(note.title || 'Untitled')}</div>
        <div class="jli-date">${relativeTime(note.updatedAt || note.createdAt)}</div>
      </div>
      <div class="jli-preview">${esc(preview)}${note.content.length > 80 ? '…' : ''}</div>
    `
    item.onclick = () => {
      selectedId = rememberedNoteId = note.id
      renderList()
      openEditor(note)
      showPane('right')
    }
    return item
  }

  // Autosave 800 ms after the last keystroke.
  function scheduleSave(note, getTitle, getContent) {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => {
      const t = getTitle().trim() || 'Untitled'
      const content = getContent()
      const i = state.journal.findIndex((n) => n.id === note.id)
      if (i === -1) return
      state.journal[i] = { ...state.journal[i], title: t, content, updatedAt: new Date().toISOString() }
      onChange()
      renderList()
    }, 800)
  }

  function showFirstNoteOr(emptyHtml) {
    const first = state.journal.find((n) => !n.archived)
    if (first) openEditor(first)
    else right.innerHTML = emptyHtml
  }

  function openEditor(note = null) {
    clearTimeout(saveTimer)
    right.innerHTML = ''
    showPane('right')
    const isNew = !note
    const editor = document.createElement('div')
    editor.className = 'journal-editor notes-editor'
    addBackButton(editor)

    const metaRow = document.createElement('div')
    metaRow.className = 'notes-meta-row'
    if (!isNew) {
      const date = document.createElement('span')
      date.className = 'journal-date'
      date.textContent = fullDate(note.updatedAt || note.createdAt)
      metaRow.appendChild(date)
    }
    const titleInput = document.createElement('input')
    titleInput.className = 'journal-title-input notes-title-input'
    titleInput.placeholder = 'Title'
    titleInput.value = note?.title || ''
    const body = document.createElement('textarea')
    body.className = 'journal-content notes-content'
    body.placeholder = 'Start writing…'
    body.value = note?.content || ''
    function autoGrow() {
      body.style.height = 'auto'
      body.style.height = body.scrollHeight + 'px'
    }
    body.addEventListener('input', autoGrow)

    if (isNew) {
      const saveBtn = document.createElement('button')
      saveBtn.className = 'btn-action'
      saveBtn.textContent = 'Save'
      saveBtn.onclick = () => {
        const content = body.value.trim()
        const t = titleInput.value.trim() || 'Untitled'
        if (!content && !t) {
          titleInput.focus()
          return
        }
        const now = new Date().toISOString()
        const created = { id: uid(), title: t, content, createdAt: now, updatedAt: now }
        state.journal.unshift(created)
        selectedId = rememberedNoteId = created.id
        onChange()
        renderList()
        openEditor(state.journal[0])
      }
      const cancelBtn = document.createElement('button')
      cancelBtn.className = 'btn-cancel-plain'
      cancelBtn.textContent = 'Cancel'
      cancelBtn.onclick = () => {
        if (state.journal.length) openEditor(state.journal[0])
        else right.innerHTML = EMPTY_HTML
        if (isMobile()) showPane('left')
      }
      const actions = document.createElement('div')
      actions.className = 'journal-actions notes-new-actions'
      actions.append(cancelBtn, saveBtn)
      editor.append(metaRow, titleInput, body, actions)
    } else {
      const save = () => scheduleSave(note, () => titleInput.value, () => body.value)
      titleInput.addEventListener('input', save)
      body.addEventListener('input', save)

      const toolbar = document.createElement('div')
      toolbar.className = 'notes-toolbar'
      const trashBtn = document.createElement('button')
      trashBtn.className = 'notes-toolbar-btn'
      trashBtn.title = note.archived ? 'Restore note' : 'Move to trash'
      trashBtn.textContent = note.archived ? '↩ Restore' : '🗑 Delete'
      trashBtn.onclick = () => {
        clearTimeout(saveTimer)
        const i = state.journal.findIndex((n) => n.id === note.id)
        if (i !== -1) {
          state.journal[i] = { ...state.journal[i], archived: !note.archived, updatedAt: new Date().toISOString() }
        }
        selectedId = rememberedNoteId = state.journal.find((n) => !n.archived)?.id || null
        onChange()
        renderList()
        showFirstNoteOr(EMPTY_HTML)
      }
      if (note.archived) {
        const purgeBtn = document.createElement('button')
        purgeBtn.className = 'notes-toolbar-btn notes-toolbar-danger'
        purgeBtn.title = 'Delete permanently'
        purgeBtn.textContent = '× Delete permanently'
        purgeBtn.onclick = () => {
          clearTimeout(saveTimer)
          state.journal = state.journal.filter((n) => n.id !== note.id)
          selectedId = rememberedNoteId = state.journal.find((n) => !n.archived)?.id || null
          onChange()
          renderList()
          showFirstNoteOr('<div class="journal-empty">No notes yet.</div>')
        }
        toolbar.appendChild(purgeBtn)
      }
      toolbar.appendChild(trashBtn)
      editor.append(metaRow, titleInput, body, toolbar)
    }

    right.appendChild(editor)
    setTimeout(() => {
      autoGrow()
      if (isNew) titleInput.focus()
      else body.focus()
    }, 60)
  }

  searchInput.addEventListener('input', () => {
    query = searchInput.value
    renderList()
  })
  newBtn.onclick = () => {
    selectedId = rememberedNoteId = null
    renderList()
    openEditor()
    showPane('right')
  }

  renderList()
  const first = state.journal.find((n) => !n.archived)
  if (first) {
    if (isMobile()) showPane('left')
    else openEditor(remembered || first)
  } else {
    right.innerHTML = '<div class="journal-empty">No notes yet. Click <strong>+ New</strong> to create your first note.</div>'
    if (isMobile()) showPane('left')
  }
  // This page redraws its own parts after a change (see refreshAfterChange in main.js).
  wrap._updatesItself = true
  return wrap
}
