import { taskKey } from '../state.js'

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DAY_NAMES_SHORT = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']
export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

// "YYYY-MM-DD" in local time.
export function toISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function mondayOf(date) {
  const offset = date.getDay() === 0 ? 6 : date.getDay() - 1
  const monday = new Date(date)
  monday.setDate(date.getDate() - offset)
  monday.setHours(0, 0, 0, 0)
  return monday
}

// Every task as a flat list, each tagged with its section and subcategory.
export function allTasks(state) {
  const out = []
  if (!state.data) return out
  Object.entries(state.data).forEach(([sec, groups]) => {
    Object.entries(groups).forEach(([grp, tasks]) => {
      tasks.forEach((task) => out.push({ ...task, sec, grp }))
    })
  })
  return out
}

export function tasksWithDueDates(state) {
  return allTasks(state)
    .filter((t) => t.dueDate)
    .map((t) => ({ ...t, id: taskKey(t) }))
}

export function tasksDueOn(state, isoDate) {
  return allTasks(state).filter((t) => t.dueDate === isoDate)
}

export function datesWithTasks(state) {
  return new Set(allTasks(state).filter((t) => t.dueDate).map((t) => t.dueDate))
}
