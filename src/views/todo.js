import { uid } from '../lib/ids.js'
import { taskKey } from '../state.js'

export const SECTIONS = {
  work: { label: 'Work', icon: '💼' },
  personal: { label: 'Personal', icon: '👤' },
  home: { label: 'Home', icon: '🏠' },
  health: { label: 'Health & Wellbeing', icon: '🌿' },
}

// Sections start collapsed; this set remembers which ones are collapsed while the app is open.
const collapsedSections = new Set(['work', 'personal', 'home', 'health'])

// What is being dragged: { type: 'chip', idx } for a "This week" row,
// or { type: 'task', sec, grp, idx, taskObj } for a task on the board.
let drag = null

function addBadge(parent, className, text) {
  const badge = document.createElement('span')
  badge.className = className
  badge.textContent = text
  parent.appendChild(badge)
}

export function appendTaskBadges(task, parent) {
  if (task.urgent) addBadge(parent, 'badge-urgent', 'urgent')
  if (task.someday) addBadge(parent, 'badge-someday', 'someday')
  if (task.batch) addBadge(parent, 'badge-batch', task.batch)
  if (task.priority) addBadge(parent, 'badge-priority-' + task.priority, task.priority)
  if (task.recurring) addBadge(parent, 'badge-recurring', '↻ ' + task.recurring)
  if (task.dueDate) {
    const due = new Date(task.dueDate)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const label = due.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
    addBadge(parent, 'badge-due' + (due < today ? ' overdue' : ''), '📅 ' + label)
  }
}

function renderWeekBar(state, onChange) {
  const bar = document.createElement('div')
  bar.className = 'week-bar'
  bar.id = 'weekBar'

  const header = document.createElement('div')
  header.className = 'week-header'
  const title = document.createElement('h2')
  title.textContent = 'This week'
  const meta = document.createElement('div')
  meta.className = 'week-header-meta'
  const count = document.createElement('span')
  count.className = 'week-count'
  const doneCount = state.week.filter((item) => state.checked[taskKey(item)]).length
  count.textContent = `${doneCount}/${state.week.length} done`
  meta.appendChild(count)
  header.appendChild(title)
  header.appendChild(meta)
  bar.appendChild(header)

  const progressWrap = document.createElement('div')
  progressWrap.className = 'week-progress-wrap'
  const progress = document.createElement('div')
  progress.className = 'week-progress-bar'
  const pct = state.week.length ? Math.round((doneCount / state.week.length) * 100) : 0
  progress.style.width = pct + '%'
  if (pct === 100 && state.week.length > 0) progress.classList.add('complete')
  progressWrap.appendChild(progress)
  bar.appendChild(progressWrap)

  const list = document.createElement('div')
  list.className = 'week-tasks'
  if (state.week.length === 0) {
    const empty = document.createElement('div')
    empty.className = 'week-empty'
    empty.textContent = 'No tasks yet — drag a task here, click +W, or type below'
    list.appendChild(empty)
  } else {
    state.week.forEach((text, idx) => {
      const key = taskKey(text)
      const done = !!state.checked[key]
      const row = document.createElement('div')
      row.className = 'week-item' + (done ? ' done' : '')
      row.draggable = true

      const handle = document.createElement('span')
      handle.className = 'week-drag-handle'
      handle.textContent = '⠿'
      const bullet = document.createElement('span')
      bullet.className = 'week-bullet'
      bullet.textContent = String(idx + 1)
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = done
      checkbox.onchange = () => {
        state.checked[key] = checkbox.checked
        onChange()
      }
      const label = document.createElement('span')
      label.className = 'week-item-text'
      label.textContent = text
      const del = document.createElement('button')
      del.className = 'week-item-del'
      del.textContent = '×'
      del.title = 'Remove from this week'
      del.onclick = (e) => {
        e.stopPropagation()
        state.week.splice(idx, 1)
        onChange()
      }
      row.append(handle, bullet, checkbox, label, del)

      row.addEventListener('dragstart', (e) => {
        drag = { type: 'chip', idx }
        row.classList.add('dragging')
        e.dataTransfer.effectAllowed = 'move'
      })
      row.addEventListener('dragend', () => row.classList.remove('dragging'))
      row.addEventListener('dragover', (e) => {
        if (drag?.type !== 'chip') return
        e.preventDefault()
        const rect = row.getBoundingClientRect()
        const middle = rect.top + rect.height / 2
        row.classList.remove('drag-week-above', 'drag-week-below')
        row.classList.add(e.clientY < middle ? 'drag-week-above' : 'drag-week-below')
      })
      row.addEventListener('dragleave', () => row.classList.remove('drag-week-above', 'drag-week-below'))
      row.addEventListener('drop', (e) => {
        e.preventDefault()
        row.classList.remove('drag-week-above', 'drag-week-below')
        if (!drag || drag.type !== 'chip' || drag.idx === idx) return
        const [moved] = state.week.splice(drag.idx, 1)
        state.week.splice(idx > drag.idx ? idx - 1 : idx, 0, moved)
        drag = null
        onChange()
      })
      list.appendChild(row)
    })
  }
  bar.appendChild(list)

  const addRow = document.createElement('div')
  addRow.className = 'week-add-row'
  const input = document.createElement('input')
  input.type = 'text'
  input.placeholder = 'Add a task to this week…'
  const addBtn = document.createElement('button')
  addBtn.textContent = 'Add'
  const add = () => {
    const text = input.value.trim()
    if (!text) return
    if (!state.week.includes(text)) state.week.push(text)
    input.value = ''
    onChange()
  }
  input.addEventListener('keydown', (e) => e.key === 'Enter' && add())
  addBtn.onclick = add
  addRow.append(input, addBtn)
  bar.appendChild(addRow)

  // Dropping a board task onto the bar adds it to this week.
  bar.addEventListener('dragover', (e) => {
    if (!drag || drag.type !== 'task') return
    e.preventDefault()
    bar.classList.add('drag-over')
  })
  bar.addEventListener('dragleave', (e) => {
    if (!bar.contains(e.relatedTarget)) bar.classList.remove('drag-over')
  })
  bar.addEventListener('drop', (e) => {
    e.preventDefault()
    bar.classList.remove('drag-over')
    if (!drag || drag.type !== 'task') return
    if (!state.week.includes(drag.taskObj.t)) state.week.push(drag.taskObj.t)
    drag = null
    onChange()
  })
  return bar
}

function clearDropMarkers() {
  document
    .querySelectorAll('.drag-over-above, .drag-over-below')
    .forEach((el) => el.classList.remove('drag-over-above', 'drag-over-below'))
}

function renderSectionTasks(container, sec, state, onChange, search) {
  Object.entries(state.data[sec]).forEach(([grp, tasks]) => {
    const subLabel = document.createElement('div')
    subLabel.className = 'sub-label'
    subLabel.textContent = grp
    container.appendChild(subLabel)

    tasks.forEach((task, idx) => {
      if (search && !task.t.toLowerCase().includes(search.toLowerCase())) return
      const key = taskKey(task)
      const row = document.createElement('div')
      row.className = 'task' + (state.checked[key] ? ' done' : '')
      row.draggable = true

      const handle = document.createElement('span')
      handle.className = 'drag-handle'
      handle.textContent = '⠿'
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.checked = !!state.checked[key]
      checkbox.onchange = () => {
        state.checked[key] = checkbox.checked
        onChange()
      }
      const text = document.createElement('span')
      text.className = 'task-text'
      text.textContent = task.t
      appendTaskBadges(task, text)
      text.onclick = () => {
        state.checked[key] = !state.checked[key]
        onChange()
      }
      const del = document.createElement('button')
      del.className = 'del-btn'
      del.textContent = '×'
      del.title = 'Remove task'
      del.onclick = () => {
        tasks.splice(idx, 1)
        delete state.checked[key]
        onChange()
      }
      const addToWeek = document.createElement('button')
      addToWeek.className = 'add-week-btn'
      addToWeek.textContent = '+W'
      addToWeek.title = 'Add to this week'
      addToWeek.onclick = () => {
        if (state.week.includes(task.t)) return
        state.week.push(task.t)
        onChange()
      }
      row.append(handle, checkbox, text, del, addToWeek)

      // Reorder within the same subcategory.
      const sameGroup = () => drag && drag.type === 'task' && drag.sec === sec && drag.grp === grp
      row.addEventListener('dragstart', (e) => {
        drag = { type: 'task', sec, grp, idx, taskObj: task }
        row.classList.add('dragging')
        e.dataTransfer.effectAllowed = 'move'
      })
      row.addEventListener('dragend', () => {
        row.classList.remove('dragging')
        clearDropMarkers()
      })
      row.addEventListener('dragover', (e) => {
        if (!sameGroup()) return
        e.preventDefault()
        clearDropMarkers()
        const rect = row.getBoundingClientRect()
        row.classList.add(e.clientY < rect.top + rect.height / 2 ? 'drag-over-above' : 'drag-over-below')
      })
      row.addEventListener('dragleave', () => row.classList.remove('drag-over-above', 'drag-over-below'))
      row.addEventListener('drop', (e) => {
        e.preventDefault()
        if (!sameGroup() || drag.idx === idx) {
          clearDropMarkers()
          return
        }
        const rect = row.getBoundingClientRect()
        const [moved] = tasks.splice(drag.idx, 1)
        let target = tasks.indexOf(task)
        if (e.clientY >= rect.top + rect.height / 2) target++
        tasks.splice(target, 0, moved)
        drag = null
        onChange()
      })
      container.appendChild(row)
    })

    const divider = document.createElement('div')
    divider.className = 'divider'
    container.appendChild(divider)

    const addRow = document.createElement('div')
    addRow.className = 'add-row'
    const input = document.createElement('input')
    input.type = 'text'
    input.placeholder = 'Add to ' + grp + '...'
    const addBtn = document.createElement('button')
    addBtn.textContent = 'Add'
    const add = () => {
      const t = input.value.trim()
      if (!t) return
      tasks.push({ t, id: uid() })
      input.value = ''
      onChange()
    }
    input.addEventListener('keydown', (e) => e.key === 'Enter' && add())
    addBtn.onclick = add
    addRow.append(input, addBtn)
    container.appendChild(addRow)
  })
}

export function renderTodoBoard(state, onChange, search) {
  const wrap = document.createElement('div')
  wrap.className = 'board-wrap'
  wrap.appendChild(renderWeekBar(state, onChange))

  const sections = document.createElement('div')
  sections.className = 'sections'
  Object.entries(SECTIONS).forEach(([sec, info]) => {
    if (!state.data[sec]) return
    let total = 0
    Object.values(state.data[sec]).forEach((tasks) => (total += tasks.length))

    const section = document.createElement('div')
    section.className = 'section'
    const collapsed = collapsedSections.has(sec)
    const header = document.createElement('div')
    header.className = 'section-header section-header-clickable'
    header.innerHTML = `
      <span class="section-icon">${info.icon}</span>
      <span class="section-title">${info.label}</span>
      <span class="section-count">${total} tasks</span>
      <span class="section-chevron${collapsed ? ' collapsed' : ''}">›</span>
    `
    section.appendChild(header)

    const list = document.createElement('div')
    list.className = 'task-list'
    if (collapsed) list.style.display = 'none'
    renderSectionTasks(list, sec, state, onChange, search)
    section.appendChild(list)

    header.onclick = () => {
      const chevron = header.querySelector('.section-chevron')
      if (collapsedSections.has(sec)) {
        collapsedSections.delete(sec)
        list.style.display = ''
        chevron.classList.remove('collapsed')
      } else {
        collapsedSections.add(sec)
        list.style.display = 'none'
        chevron.classList.add('collapsed')
      }
    }
    sections.appendChild(section)
  })
  wrap.appendChild(sections)
  return wrap
}
