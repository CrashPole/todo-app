import { esc, safeUrl } from '../lib/html.js'
import { uid } from '../lib/ids.js'

const STATUS = {
  want: { label: 'Want to Read', bg: '#EEEDFE', color: '#534AB7' },
  reading: { label: 'Reading', bg: '#EAF3DE', color: '#3B6D11' },
  read: { label: 'Read', bg: '#F1EFE8', color: '#5F5E5A' },
}

const FILTERS = [
  ['all', 'All'],
  ['want', 'Want to Read'],
  ['reading', 'Reading'],
  ['read', 'Read'],
]

// Reading list: books plus articles saved from News.
export function renderBooks(state, onChange) {
  state.books ||= []
  const wrap = document.createElement('div')
  wrap.className = 'view-wrap'

  const header = document.createElement('div')
  header.className = 'view-header'
  const title = document.createElement('h2')
  title.className = 'view-title'
  title.textContent = 'Reading List'
  const addBtn = document.createElement('button')
  addBtn.className = 'btn-action'
  addBtn.textContent = '+ Add Book'
  header.append(title, addBtn)
  wrap.appendChild(header)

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
  list.className = 'books-list'
  wrap.appendChild(list)

  function renderList() {
    list.innerHTML = ''
    const countOf = (status) => state.books.filter((b) => b.status === status).length
    stats.innerHTML = `
      <span class="stat-chip"><strong>${state.books.length}</strong> total</span>
      <span class="stat-chip" style="color:#534AB7"><strong>${countOf('want')}</strong> want to read</span>
      <span class="stat-chip" style="color:#3B6D11"><strong>${countOf('reading')}</strong> reading</span>
      <span class="stat-chip" style="color:#5F5E5A"><strong>${countOf('read')}</strong> read</span>
    `
    const shown = filter === 'all' ? [...state.books] : state.books.filter((b) => b.status === filter)
    if (!shown.length) {
      list.innerHTML = `<div class="empty-msg">${
        filter === 'all' ? 'Nothing here yet — add a book or save an article from News.' : 'Nothing in this category.'
      }</div>`
      return
    }
    shown.forEach((book) => {
      const card = document.createElement('div')
      card.className = 'book-card'
      const status = STATUS[book.status] || STATUS.want
      const isArticle = book.type === 'article'
      const stars = '★'.repeat(book.rating || 0) + '☆'.repeat(5 - (book.rating || 0))
      card.innerHTML = `
        <div class="book-spine">${isArticle ? '📰' : '📖'}</div>
        <div class="book-info">
          ${
            isArticle
              ? `<a class="book-title book-title-link" href="${esc(safeUrl(book.url))}" target="_blank" rel="noopener noreferrer">${esc(book.title)}</a>
               ${book.source ? `<div class="book-author">${esc(book.source)}</div>` : ''}`
              : `<div class="book-title">${esc(book.title)}</div>
               ${book.author ? `<div class="book-author">by ${esc(book.author)}</div>` : ''}`
          }
          ${book.notes ? `<div class="book-notes">${esc(book.notes)}</div>` : ''}
        </div>
        <div class="book-meta">
          <span class="tag-badge" style="background:${status.bg};color:${status.color}">${status.label}</span>
          ${!isArticle && book.rating ? `<div class="book-stars">${stars}</div>` : ''}
        </div>
        <button class="row-del" title="Remove">×</button>
      `
      if (!isArticle) {
        card.querySelector('.book-info').style.cursor = 'pointer'
        card.querySelector('.book-info').onclick = () => openModal(book)
      }
      card.querySelector('.row-del').onclick = () => {
        state.books = state.books.filter((b) => b.id !== book.id)
        onChange()
        renderList()
      }
      list.appendChild(card)
    })
  }

  const modal = document.createElement('div')
  modal.className = 'modal-backdrop'
  modal.innerHTML = `
    <div class="modal">
      <h3 id="bk-modal-h">Add Book</h3>
      <div class="modal-field"><label>Title *</label><input type="text" id="bk-title" placeholder="Book title"></div>
      <div class="modal-field"><label>Author</label><input type="text" id="bk-author" placeholder="Author name"></div>
      <div class="modal-field"><label>Status</label>
        <select id="bk-status">
          <option value="want">Want to Read</option>
          <option value="reading">Reading</option>
          <option value="read">Read</option>
        </select>
      </div>
      <div class="modal-field"><label>Rating</label>
        <select id="bk-rating">
          <option value="0">No rating</option>
          <option value="1">★ 1 / 5</option>
          <option value="2">★★ 2 / 5</option>
          <option value="3">★★★ 3 / 5</option>
          <option value="4">★★★★ 4 / 5</option>
          <option value="5">★★★★★ 5 / 5</option>
        </select>
      </div>
      <div class="modal-field"><label>Notes</label><input type="text" id="bk-notes" placeholder="Optional notes"></div>
      <div class="modal-actions">
        <button class="btn-cancel" id="bk-cancel">Cancel</button>
        <button class="btn-add-task" id="bk-save">Save</button>
      </div>
    </div>
  `
  document.body.appendChild(modal)
  const field = (id) => modal.querySelector(id)

  let editing = null
  function openModal(book = null) {
    editing = book
    field('#bk-modal-h').textContent = book ? 'Edit Book' : 'Add Book'
    field('#bk-title').value = book?.title || ''
    field('#bk-author').value = book?.author || ''
    field('#bk-status').value = book?.status || 'want'
    field('#bk-rating').value = String(book?.rating || 0)
    field('#bk-notes').value = book?.notes || ''
    modal.classList.add('open')
    setTimeout(() => field('#bk-title').focus(), 60)
  }
  function closeModal() {
    modal.classList.remove('open')
    editing = null
  }
  function save() {
    const title = field('#bk-title').value.trim()
    if (!title) {
      field('#bk-title').focus()
      return
    }
    const book = {
      id: editing?.id || uid(),
      title,
      author: field('#bk-author').value.trim(),
      status: field('#bk-status').value,
      rating: parseInt(field('#bk-rating').value) || 0,
      notes: field('#bk-notes').value.trim(),
      addedAt: editing?.addedAt || new Date().toISOString(),
    }
    if (editing) {
      const i = state.books.findIndex((b) => b.id === editing.id)
      if (i !== -1) state.books[i] = book
    } else {
      state.books.unshift(book)
    }
    onChange()
    closeModal()
    renderList()
  }

  field('#bk-cancel').onclick = closeModal
  field('#bk-save').onclick = save
  modal.addEventListener('click', (e) => e.target === modal && closeModal())
  field('#bk-title').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') save()
    if (e.key === 'Escape') closeModal()
  })
  addBtn.onclick = () => openModal()
  renderList()
  wrap._cleanup = () => modal.remove()
  return wrap
}
