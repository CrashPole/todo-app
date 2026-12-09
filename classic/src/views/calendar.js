import { esc } from '../lib/html.js'
import { uid } from '../lib/ids.js'
import { DAY_NAMES, MONTH_NAMES, toISODate, mondayOf, tasksWithDueDates } from '../lib/dates.js'

const CATEGORY_LABELS = { work: 'Work', personal: 'Personal', home: 'Home', health: 'Health & Wellbeing' }

function groupByDate(tasks) {
  const byDate = {}
  tasks.forEach((t) => {
    byDate[t.dueDate] ||= []
    byDate[t.dueDate].push(t)
  })
  return byDate
}

// Calendar of tasks that have a due date: month, week and agenda views.
export function renderCalendar(state, onChange) {
  const wrap = document.createElement('div')
  wrap.className = 'cal-wrap'

  const nav = document.createElement('div')
  nav.className = 'cal-nav'
  const navLeft = document.createElement('div')
  navLeft.style.cssText = 'display:flex;align-items:center;gap:8px'
  const prevBtn = document.createElement('button')
  prevBtn.className = 'cal-nav-btn'
  prevBtn.textContent = '‹'
  const nextBtn = document.createElement('button')
  nextBtn.className = 'cal-nav-btn'
  nextBtn.textContent = '›'
  const todayBtn = document.createElement('button')
  todayBtn.className = 'tab-btn active'
  todayBtn.textContent = 'Today'
  const period = document.createElement('span')
  period.className = 'cal-period'
  navLeft.append(prevBtn, nextBtn, todayBtn, period)

  const modeTabs = document.createElement('div')
  modeTabs.className = 'tab-bar'
  modeTabs.style.marginLeft = 'auto'
  let mode = 'month'
  ;[
    ['month', 'Month'],
    ['week', 'Week'],
    ['agenda', 'Agenda'],
  ].forEach(([id, label]) => {
    const btn = document.createElement('button')
    btn.className = 'tab-btn' + (id === mode ? ' active' : '')
    btn.textContent = label
    btn.onclick = () => {
      mode = id
      modeTabs.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      render()
    }
    modeTabs.appendChild(btn)
  })
  nav.append(navLeft, modeTabs)
  wrap.appendChild(nav)

  const body = document.createElement('div')
  body.className = 'cal-body'
  wrap.appendChild(body)

  let cursor = new Date()
  cursor.setHours(0, 0, 0, 0)
  prevBtn.onclick = () => {
    step(-1)
    render()
  }
  nextBtn.onclick = () => {
    step(1)
    render()
  }
  todayBtn.onclick = () => {
    cursor = new Date()
    cursor.setHours(0, 0, 0, 0)
    render()
  }
  function step(dir) {
    if (mode === 'month') cursor.setMonth(cursor.getMonth() + dir)
    else if (mode === 'week') cursor.setDate(cursor.getDate() + dir * 7)
    else cursor.setDate(cursor.getDate() + dir * 30)
  }

  // ── "Add task on this day" dialog (created on first use) ──
  let modal = null
  function openAddModal(date) {
    if (modal) {
      modal.classList.add('open')
      resetModal(date)
      return
    }
    modal = document.createElement('div')
    modal.className = 'modal-backdrop'
    modal.innerHTML = `
      <div class="modal">
        <h3>Add Task</h3>
        <div class="modal-field"><label>Date</label><input type="date" id="cal-date"></div>
        <div class="modal-field"><label>Category</label><select id="cal-cat"></select></div>
        <div class="modal-field"><label>Subcategory</label><select id="cal-sub"></select></div>
        <div class="modal-field"><label>Task</label><input type="text" id="cal-task" placeholder="What needs to be done?"></div>
        <div class="modal-actions">
          <button class="btn-cancel" id="cal-cancel">Cancel</button>
          <button class="btn-add-task" id="cal-save">Add Task</button>
        </div>
      </div>
    `
    document.body.appendChild(modal)
    const catSelect = modal.querySelector('#cal-cat')
    const subSelect = modal.querySelector('#cal-sub')
    Object.keys(state.data).forEach((sec) => {
      const opt = document.createElement('option')
      opt.value = sec
      opt.textContent = CATEGORY_LABELS[sec] || sec
      catSelect.appendChild(opt)
    })
    function fillSubcategories() {
      subSelect.innerHTML = ''
      Object.keys(state.data[catSelect.value] || {}).forEach((grp) => {
        const opt = document.createElement('option')
        opt.value = grp
        opt.textContent = grp
        subSelect.appendChild(opt)
      })
    }
    catSelect.onchange = fillSubcategories
    fillSubcategories()

    const close = () => modal.classList.remove('open')
    function save() {
      const t = modal.querySelector('#cal-task').value.trim()
      if (!t) {
        modal.querySelector('#cal-task').focus()
        return
      }
      const dueDate = modal.querySelector('#cal-date').value
      state.data[catSelect.value][subSelect.value].push({ t, dueDate, id: uid() })
      onChange()
      close()
      render()
    }
    modal.querySelector('#cal-cancel').onclick = close
    modal.querySelector('#cal-save').onclick = save
    modal.addEventListener('click', (e) => e.target === modal && close())
    modal.querySelector('#cal-task').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') save()
      if (e.key === 'Escape') close()
    })
    resetModal(date)
    modal.classList.add('open')
  }
  function resetModal(date) {
    if (!modal) return
    modal.querySelector('#cal-date').value = date || toISODate(new Date())
    modal.querySelector('#cal-task').value = ''
    setTimeout(() => modal.querySelector('#cal-task').focus(), 60)
  }

  function render() {
    body.innerHTML = ''
    const tasks = tasksWithDueDates(state)
    const byDate = groupByDate(tasks)
    const today = toISODate(new Date())
    if (mode === 'month') renderMonth(byDate, today)
    else if (mode === 'week') renderWeek(byDate, today)
    else renderAgenda(tasks, today)
  }

  function renderMonth(byDate, today) {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    period.textContent = `${MONTH_NAMES[month]} ${year}`

    const head = document.createElement('div')
    head.className = 'cal-month-head'
    DAY_NAMES.forEach((d) => {
      const cell = document.createElement('div')
      cell.className = 'cal-day-name'
      cell.textContent = d
      head.appendChild(cell)
    })
    body.appendChild(head)

    const grid = document.createElement('div')
    grid.className = 'cal-month-grid'
    const first = new Date(year, month, 1)
    const leading = first.getDay() === 0 ? 6 : first.getDay() - 1
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const daysInPrev = new Date(year, month, 0).getDate()
    for (let i = leading - 1; i >= 0; i--) grid.appendChild(dayCell(new Date(year, month - 1, daysInPrev - i), byDate, today, true))
    for (let d = 1; d <= daysInMonth; d++) grid.appendChild(dayCell(new Date(year, month, d), byDate, today, false))
    const used = leading + daysInMonth
    const trailing = used % 7 === 0 ? 0 : 7 - (used % 7)
    for (let d = 1; d <= trailing; d++) grid.appendChild(dayCell(new Date(year, month + 1, d), byDate, today, true))
    body.appendChild(grid)
  }

  function dayCell(date, byDate, today, otherMonth) {
    const iso = toISODate(date)
    const cell = document.createElement('div')
    cell.className = 'cal-cell' + (otherMonth ? ' other-month' : '') + (iso === today ? ' today' : '')
    const tasks = byDate[iso] || []
    const num = document.createElement('div')
    num.className = 'cal-day-num'
    num.textContent = date.getDate()
    cell.appendChild(num)
    tasks.slice(0, 3).forEach((t) => {
      const chip = document.createElement('div')
      chip.className = 'cal-task-chip'
      chip.textContent = t.t
      cell.appendChild(chip)
    })
    if (tasks.length > 3) {
      const more = document.createElement('div')
      more.className = 'cal-more'
      more.textContent = `+${tasks.length - 3} more`
      cell.appendChild(more)
    }
    const addBtn = document.createElement('button')
    addBtn.className = 'cal-add-day'
    addBtn.textContent = '+'
    addBtn.title = 'Add task on this day'
    addBtn.onclick = (e) => {
      e.stopPropagation()
      openAddModal(iso)
    }
    cell.appendChild(addBtn)
    cell.onclick = () => openAddModal(iso)
    return cell
  }

  function renderWeek(byDate, today) {
    const monday = mondayOf(new Date(cursor))
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday)
      d.setDate(d.getDate() + i)
      return d
    })
    period.textContent = `${days[0].toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString(
      'en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' },
    )}`

    const grid = document.createElement('div')
    grid.className = 'cal-week-grid'
    days.forEach((day) => {
      const iso = toISODate(day)
      const col = document.createElement('div')
      col.className = 'cal-week-col' + (iso === today ? ' today' : '')
      const head = document.createElement('div')
      head.className = 'cal-week-head'
      head.innerHTML = `<span class="cal-week-day">${DAY_NAMES[day.getDay() === 0 ? 6 : day.getDay() - 1]}</span><span class="cal-week-num${
        iso === today ? ' today-num' : ''
      }">${day.getDate()}</span>`
      col.appendChild(head)
      ;(byDate[iso] || []).forEach((t) => {
        const chip = document.createElement('div')
        chip.className = 'cal-task-chip week-task-chip'
        chip.textContent = t.t
        col.appendChild(chip)
      })
      const addBtn = document.createElement('button')
      addBtn.className = 'cal-week-add'
      addBtn.textContent = '+ Add'
      addBtn.onclick = () => openAddModal(iso)
      col.appendChild(addBtn)
      grid.appendChild(col)
    })
    body.appendChild(grid)
  }

  function renderAgenda(tasks, today) {
    period.textContent = 'Upcoming'
    if (!tasks.length) {
      body.innerHTML = '<div class="empty-msg">No tasks with due dates. Add a due date to a task to see it here.</div>'
      return
    }
    const sorted = [...tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    Object.entries(groupByDate(sorted)).forEach(([iso, dayTasks]) => {
      const date = new Date(iso + 'T00:00:00')
      const overdue = iso < today
      const isToday = iso === today
      const group = document.createElement('div')
      group.className = 'agenda-group'
      const label = document.createElement('div')
      label.className = 'agenda-date' + (isToday ? ' agenda-today' : '') + (overdue ? ' agenda-overdue' : '')
      label.textContent = isToday
        ? `Today — ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
        : date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      if (overdue && !isToday) label.textContent += ' — overdue'
      group.appendChild(label)

      dayTasks.forEach((task) => {
        const row = document.createElement('div')
        row.className = 'agenda-task'
        const done = state.checked[task.id]
        row.innerHTML = `
          <input type="checkbox" ${done ? 'checked' : ''} style="accent-color:#7F77DD;width:14px;height:14px;flex-shrink:0;cursor:pointer">
          <span style="${done ? 'text-decoration:line-through;color:#b4b2a9' : ''};flex:1;font-size:13px">${esc(task.t)}</span>
          <span style="font-size:11px;color:#b4b2a9">${esc(task.sec)} · ${esc(task.grp)}</span>
        `
        row.querySelector('input').onchange = (e) => {
          state.checked[task.id] = e.target.checked
          onChange()
          render()
        }
        group.appendChild(row)
      })
      body.appendChild(group)
    })
  }

  render()
  wrap._cleanup = () => modal && modal.remove()
  return wrap
}
