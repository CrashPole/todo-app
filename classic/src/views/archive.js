import { confirmDialog } from '../lib/confirm.js'
import { taskKey } from '../state.js'
import { SECTIONS } from './todo.js'

// Completed (ticked) tasks, grouped by section and subcategory.
export function renderArchive(state, onChange) {
  const wrap = document.createElement('div')
  wrap.className = 'view-wrap'

  const header = document.createElement('div')
  header.className = 'view-header'
  const title = document.createElement('h2')
  title.className = 'view-title'
  title.textContent = 'Archive'
  const clearBtn = document.createElement('button')
  clearBtn.className = 'btn-danger-sm'
  clearBtn.textContent = 'Clear all completed'
  clearBtn.onclick = () => {
    confirmDialog('Remove all completed tasks permanently? This cannot be undone.', () => {
      Object.values(state.data).forEach((groups) =>
        Object.values(groups).forEach((tasks) => {
          for (let i = tasks.length - 1; i >= 0; i--) {
            if (!state.checked[taskKey(tasks[i])]) continue
            delete state.checked[taskKey(tasks[i])]
            tasks.splice(i, 1)
          }
        }),
      )
      onChange()
    })
  }
  header.append(title, clearBtn)
  wrap.appendChild(header)

  let totalDone = 0
  Object.entries(SECTIONS).forEach(([sec, info]) => {
    if (!state.data[sec]) return
    const doneGroups = []
    Object.entries(state.data[sec]).forEach(([grp, tasks]) => {
      const done = tasks.filter((t) => state.checked[taskKey(t)])
      if (done.length) doneGroups.push({ grp, done })
    })
    if (!doneGroups.length) return
    totalDone += doneGroups.reduce((sum, g) => sum + g.done.length, 0)

    const section = document.createElement('div')
    section.className = 'archive-section'
    const head = document.createElement('div')
    head.className = 'archive-sec-head'
    head.innerHTML = `<span class="archive-sec-icon">${info.icon}</span><span class="archive-sec-title">${info.label}</span>`
    section.appendChild(head)

    doneGroups.forEach(({ grp, done }) => {
      const subLabel = document.createElement('div')
      subLabel.className = 'sub-label'
      subLabel.textContent = grp
      section.appendChild(subLabel)
      done.forEach((task) => {
        const row = document.createElement('div')
        row.className = 'archive-row'
        const checkbox = document.createElement('input')
        checkbox.type = 'checkbox'
        checkbox.checked = true
        checkbox.onchange = () => {
          delete state.checked[taskKey(task)]
          onChange()
        }
        const text = document.createElement('span')
        text.className = 'archive-task-text'
        text.textContent = task.t
        const del = document.createElement('button')
        del.className = 'row-del'
        del.textContent = '×'
        del.title = 'Delete permanently'
        del.onclick = () => {
          const tasks = state.data[sec][grp]
          const i = tasks.findIndex((t) => t === task || t.t === task.t)
          if (i !== -1) tasks.splice(i, 1)
          delete state.checked[taskKey(task)]
          onChange()
        }
        row.append(checkbox, text, del)
        section.appendChild(row)
      })
    })
    wrap.appendChild(section)
  })

  if (!totalDone) {
    clearBtn.style.display = 'none'
    const empty = document.createElement('div')
    empty.className = 'empty-msg'
    empty.textContent = 'No completed tasks yet.'
    wrap.appendChild(empty)
  }
  return wrap
}
