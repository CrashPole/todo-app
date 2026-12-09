import { esc, safeUrl } from '../lib/html.js'
import { uid } from '../lib/ids.js'
import { taskKey } from '../state.js'
import { MONTH_NAMES, DAY_NAMES_SHORT, toISODate, allTasks, tasksDueOn, datesWithTasks } from '../lib/dates.js'

// Open-Meteo weather codes → [icon, description]
const WEATHER = {
  0: ['☀️', 'Clear sky'],
  1: ['🌤️', 'Mainly clear'],
  2: ['⛅', 'Partly cloudy'],
  3: ['☁️', 'Overcast'],
  45: ['🌫️', 'Fog'],
  48: ['🌫️', 'Icy fog'],
  51: ['🌦️', 'Light drizzle'],
  53: ['🌦️', 'Drizzle'],
  55: ['🌦️', 'Heavy drizzle'],
  61: ['🌧️', 'Light rain'],
  63: ['🌧️', 'Rain'],
  65: ['🌧️', 'Heavy rain'],
  71: ['❄️', 'Light snow'],
  73: ['❄️', 'Snow'],
  75: ['❄️', 'Heavy snow'],
  77: ['❄️', 'Snow grains'],
  80: ['🌦️', 'Light showers'],
  81: ['🌦️', 'Showers'],
  82: ['🌦️', 'Heavy showers'],
  85: ['🌨️', 'Snow showers'],
  86: ['🌨️', 'Heavy snow showers'],
  95: ['⛈️', 'Thunderstorm'],
  96: ['⛈️', 'Thunderstorm'],
  99: ['⛈️', 'Thunderstorm'],
}

const SECTION_SHORT = { work: 'Work', personal: 'Personal', home: 'Home', health: 'Health' }

// Remembered task filter on the Home page ("today", "tomorrow" or "all").
let taskFilter = 'all'

function emptyState(icon, text, sub) {
  return `<div class="empty-state"><div class="empty-state-icon">${icon}</div><div class="empty-state-text">${text}</div><div class="empty-state-sub">${sub}</div></div>`
}

// Home dashboard: greeting, clock, weather, tasks, mini calendar and saved articles.
export function renderHome(getState, onChange, user) {
  taskFilter = 'all'
  const wrap = document.createElement('div')
  wrap.className = 'home-wrap'

  if (user) {
    const hour = new Date().getHours()
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
    const name = user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0] || ''
    const el = document.createElement('div')
    el.className = 'home-greeting'
    el.textContent = name ? `${greeting}, ${name}.` : `${greeting}.`
    wrap.appendChild(el)
  }

  // ── Date, time and weather strip ──
  const strip = document.createElement('div')
  strip.className = 'home-strip'
  const dt = document.createElement('div')
  dt.className = 'home-dt'
  const dateEl = document.createElement('div')
  dateEl.className = 'home-date'
  const timeEl = document.createElement('div')
  timeEl.className = 'home-time'
  dt.append(dateEl, timeEl)
  const weather = document.createElement('div')
  weather.className = 'home-weather'
  weather.innerHTML = '<span class="home-weather-loading">Fetching weather…</span>'
  strip.append(dt, weather)
  wrap.appendChild(strip)

  function tick() {
    const now = new Date()
    dateEl.textContent = now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
    timeEl.textContent = now.toLocaleTimeString('en-GB')
  }
  tick()
  const clock = setInterval(tick, 1000)

  function loadWeather() {
    if (!navigator.geolocation) {
      weather.innerHTML = ''
      return
    }
    navigator.geolocation.getCurrentPosition(
      async ({ coords: { latitude, longitude } }) => {
        try {
          const forecast = await (
            await fetch(
              `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current_weather=true`,
            )
          ).json()
          const code = forecast.current_weather?.weathercode
          const temp = Math.round(forecast.current_weather?.temperature ?? 0)
          const [icon, desc] = WEATHER[code] ?? ['🌡️', 'Unknown']
          let place = ''
          try {
            const geo = await (
              await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`)
            ).json()
            place = geo.address?.city || geo.address?.town || geo.address?.village || geo.address?.county || ''
          } catch {}
          weather.innerHTML = `
            <div class="home-weather-icon">${icon}</div>
            <div class="home-weather-info">
              <div class="home-weather-temp">${temp}°C</div>
              <div class="home-weather-desc">${desc}${place ? ` · ${esc(place)}` : ''}</div>
            </div>
          `
        } catch {
          weather.innerHTML = '<span class="home-weather-loading">Weather unavailable</span>'
        }
      },
      () => {
        weather.innerHTML = ''
      },
    )
  }
  loadWeather()

  const grid = document.createElement('div')
  grid.className = 'home-grid'
  wrap.appendChild(grid)

  // ── Tasks widget ──
  const tasksWidget = document.createElement('div')
  tasksWidget.className = 'home-widget tasks-widget'
  const tasksHead = document.createElement('div')
  tasksHead.className = 'home-widget-head'
  const tasksTitle = document.createElement('span')
  tasksTitle.className = 'home-widget-title'
  const filterTabs = document.createElement('div')
  filterTabs.className = 'tab-bar'
  let filter = taskFilter
  ;[
    ['today', 'Today'],
    ['tomorrow', 'Tomorrow'],
    ['all', 'All'],
  ].forEach(([id, label]) => {
    const btn = document.createElement('button')
    btn.className = 'tab-btn' + (id === filter ? ' active' : '')
    btn.textContent = label
    btn.onclick = () => {
      filter = id
      taskFilter = id
      filterTabs.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'))
      btn.classList.add('active')
      renderTasks()
    }
    filterTabs.appendChild(btn)
  })
  tasksHead.append(tasksTitle, filterTabs)

  const quickAdd = document.createElement('div')
  quickAdd.className = 'home-quick-add'
  const quickInput = document.createElement('input')
  quickInput.className = 'home-quick-input'
  quickInput.placeholder = 'Add a task…'
  quickInput.type = 'text'
  const quickBtn = document.createElement('button')
  quickBtn.className = 'home-quick-btn'
  quickBtn.textContent = '+'
  quickBtn.title = 'Add task'
  // Quick-added tasks go to Work › Quick wins.
  function quickAddTask() {
    const t = quickInput.value.trim()
    if (!t) {
      quickInput.focus()
      return
    }
    const state = getState()
    state.data.work ||= {}
    if (!Array.isArray(state.data.work['Quick wins'])) state.data.work['Quick wins'] = []
    state.data.work['Quick wins'].push({ t, id: uid() })
    quickInput.value = ''
    taskFilter = 'all'
    onChange()
  }
  quickBtn.onclick = quickAddTask
  quickInput.addEventListener('keydown', (e) => e.key === 'Enter' && quickAddTask())
  quickAdd.append(quickInput, quickBtn)

  const tasksList = document.createElement('div')
  tasksList.className = 'home-tasks-list'
  tasksWidget.append(tasksHead, quickAdd, tasksList)

  function taskRow(task) {
    const state = getState()
    const key = taskKey(task)
    const done = !!state.checked[key]
    const row = document.createElement('div')
    row.className = 'home-task-row' + (done ? ' done' : '')
    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = done
    checkbox.className = 'home-task-cb'
    checkbox.onchange = () => {
      getState().checked[key] = checkbox.checked
      onChange()
    }
    const text = document.createElement('span')
    text.className = 'home-task-text'
    text.textContent = task.t
    const right = document.createElement('div')
    right.className = 'home-task-right'
    if (task.urgent) {
      const badge = document.createElement('span')
      badge.className = 'badge-urgent'
      badge.textContent = 'urgent'
      right.appendChild(badge)
    }
    if (task.dueDate) {
      const due = new Date(task.dueDate)
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const badge = document.createElement('span')
      badge.className = 'badge-due' + (due < today ? ' overdue' : '')
      badge.textContent = '📅 ' + due.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      right.appendChild(badge)
    }
    const meta = document.createElement('span')
    meta.className = 'home-task-meta'
    meta.textContent = `${task.sec} · ${task.grp}`
    right.appendChild(meta)
    row.append(checkbox, text, right)
    return row
  }

  function renderTasks() {
    tasksList.innerHTML = ''
    if (filter === 'all') {
      const tasks = allTasks(getState())
      const state = getState()
      const open = tasks.filter((t) => !state.checked[taskKey(t)]).length
      tasksTitle.textContent = tasks.length ? `Tasks · ${open}/${tasks.length}` : 'Tasks'
      if (!tasks.length) {
        tasksList.innerHTML = emptyState('✅', 'No tasks yet', 'Add tasks on the board to see them here')
        return
      }
      const bySection = {}
      tasks.forEach((t) => {
        bySection[t.sec] ||= []
        bySection[t.sec].push(t)
      })
      Object.entries(bySection).forEach(([sec, secTasks]) => {
        const label = document.createElement('div')
        label.className = 'home-tasks-section-label'
        label.textContent = SECTION_SHORT[sec] || sec
        tasksList.appendChild(label)
        secTasks.forEach((t) => tasksList.appendChild(taskRow(t)))
      })
      return
    }
    const day = new Date()
    day.setHours(0, 0, 0, 0)
    if (filter === 'tomorrow') day.setDate(day.getDate() + 1)
    const due = tasksDueOn(getState(), toISODate(day))
    tasksTitle.textContent = due.length ? `Tasks · ${due.length}` : 'Tasks'
    if (!due.length) {
      tasksList.innerHTML = emptyState('✅', `Nothing due ${filter}`, 'Assign due dates to tasks on the board to see them here')
      return
    }
    due.forEach((t) => tasksList.appendChild(taskRow(t)))
  }
  renderTasks()

  // ── Mini calendar widget ──
  const calWidget = document.createElement('div')
  calWidget.className = 'home-widget'
  const calHead = document.createElement('div')
  calHead.className = 'home-widget-head'
  const calTitle = document.createElement('span')
  calTitle.className = 'home-widget-title'
  const arrows = document.createElement('div')
  arrows.style.cssText = 'display:flex;gap:4px'
  const prevBtn = document.createElement('button')
  prevBtn.className = 'home-cal-arrow'
  prevBtn.textContent = '‹'
  const nextBtn = document.createElement('button')
  nextBtn.className = 'home-cal-arrow'
  nextBtn.textContent = '›'
  arrows.append(prevBtn, nextBtn)
  calHead.append(calTitle, arrows)
  const calGrid = document.createElement('div')
  calGrid.className = 'home-cal-grid'
  calWidget.append(calHead, calGrid)

  const shownMonth = new Date()
  shownMonth.setDate(1)
  shownMonth.setHours(0, 0, 0, 0)

  function renderMiniCalendar() {
    calGrid.innerHTML = ''
    const year = shownMonth.getFullYear()
    const month = shownMonth.getMonth()
    calTitle.textContent = `${MONTH_NAMES[month]} ${year}`
    const today = toISODate(new Date())
    const busy = datesWithTasks(getState())
    const cell = (className, text) => {
      const el = document.createElement('div')
      el.className = className
      el.textContent = text
      calGrid.appendChild(el)
    }
    DAY_NAMES_SHORT.forEach((d) => cell('home-cal-dayname', d))
    const first = new Date(year, month, 1)
    const leading = first.getDay() === 0 ? 6 : first.getDay() - 1
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const daysInPrev = new Date(year, month, 0).getDate()
    for (let i = leading - 1; i >= 0; i--) cell('home-cal-cell other', daysInPrev - i)
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      cell('home-cal-cell' + (iso === today ? ' today' : '') + (busy.has(iso) ? ' has-tasks' : ''), d)
    }
    const trailing = (leading + daysInMonth) % 7 === 0 ? 0 : 7 - ((leading + daysInMonth) % 7)
    for (let d = 1; d <= trailing; d++) cell('home-cal-cell other', d)
  }
  prevBtn.onclick = () => {
    shownMonth.setMonth(shownMonth.getMonth() - 1)
    renderMiniCalendar()
  }
  nextBtn.onclick = () => {
    shownMonth.setMonth(shownMonth.getMonth() + 1)
    renderMiniCalendar()
  }
  renderMiniCalendar()

  // ── Saved articles widget ──
  const readWidget = document.createElement('div')
  readWidget.className = 'home-widget'
  const readHead = document.createElement('div')
  readHead.className = 'home-widget-head'
  const readTitle = document.createElement('span')
  readTitle.className = 'home-widget-title'
  readTitle.textContent = 'Saved to Read'
  readHead.appendChild(readTitle)
  const readList = document.createElement('div')
  readList.className = 'home-articles-list'
  const saved = (getState().books || []).filter((b) => b.type === 'article' && b.status === 'want')
  if (saved.length) {
    saved.forEach((article) => {
      const link = document.createElement('a')
      link.className = 'home-article-item'
      link.href = safeUrl(article.url)
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      const t = document.createElement('div')
      t.className = 'home-article-title'
      t.textContent = article.title
      const src = document.createElement('div')
      src.className = 'home-article-source'
      src.textContent = article.source || ''
      link.append(t, src)
      readList.appendChild(link)
    })
  } else {
    readList.innerHTML = emptyState('📰', 'No saved articles yet', 'Save articles from the News page to read later')
  }
  readWidget.append(readHead, readList)

  grid.append(tasksWidget, calWidget, readWidget)
  wrap._cleanup = () => clearInterval(clock)
  return wrap
}
