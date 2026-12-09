import { esc } from './lib/html.js'
import { uid } from './lib/ids.js'

const words = (dotted) => dotted.split('.')

// Keyword rules for sorting pasted tasks. The first rule with a matching word wins.
const RULES = [
  {
    sec: 'work',
    grp: 'Admin & HR',
    words: ['contract', 'hr', 'holiday', 'leave', 'payroll', 'invoice', 'receipt', 'expense', 'timesheet', 'rota', 'onboard', 'offboard', 'reference', 'appraisal', 'review', 'pension', 'insurance', 'visa', 'permit', 'compliance', 'policy', 'handbook'],
  },
  {
    sec: 'work',
    grp: 'Projects & deliverables',
    words: words('project.deliverable.report.presentation.proposal.deadline.sprint.milestone.launch.deploy.release.meeting.client.stakeholder.brief.feedback.pitch.tender.bid.roadmap.backlog.ticket.task.pr.pull request.commit.code.review.design.spec.document.weekly.monthly.quarterly.update.status.standup.demo'),
  },
  {
    sec: 'work',
    grp: 'Learning & longer horizon',
    words: words('learn.study.course.training.certification.workshop.conference.seminar.read.book.research.explore.investigate.degree.masters.phd.skill.tutorial.practice.improve.develop.growth.career.goal.language.spanish.french.german.python.javascript.excel.sql.data'),
  },
  {
    sec: 'work',
    grp: 'Quick wins',
    words: ['email', 'reply', 'respond', 'call', 'message', 'linkedin', 'slack', 'send', 'follow up', 'schedule', 'book', 'arrange', 'confirm', 'check', 'review', 'sign', 'approve', 'forward', 'cc', 'bcc', 'draft'],
  },
  {
    sec: 'personal',
    grp: 'Admin',
    words: words('bank.account.insurance.tax.pension.passport.id.card.register.renew.cancel.subscription.contract.utility.broadband.phone plan.sim.notary.solicitor.lawyer.form.application.document.certificate.licence.license.fine.ticket.claim.benefit.allowance.pension.mortgage.loan.credit.debt.budget.finance'),
  },
  {
    sec: 'personal',
    grp: 'Someday / maybe',
    words: ['someday', 'maybe', 'one day', 'eventually', 'might', 'consider', 'think about', 'explore', 'idea', 'dream', 'wish', 'plan', 'future', 'long term', 'bucket list'],
  },
  {
    sec: 'personal',
    grp: 'Quick wins',
    words: words('gift.birthday.party.invite.friend.family.social.catch up.coffee.lunch.dinner.restaurant.reservation.cinema.theatre.event.ticket.present.card.flowers.wedding.anniversary.celebrate.rsvp.text.whatsapp'),
  },
  {
    sec: 'home',
    grp: 'Quick wins',
    words: words('clean.tidy.declutter.fix.repair.buy.order.purchase.replace.install.assemble.move.furniture.delivery.plumber.electrician.boiler.heating.window.door.lock.paint.decorat.garden.mow.plant.water.bin.recycl.groceries.supermarket.food.kitchen.bathroom.bedroom.living room.garage.storage.cat.dog.pet.litter.feed.vet.landlord.tenant.rent.lease.flat.house.apartment.move in.move out.inventory.deposit'),
  },
  {
    sec: 'health',
    grp: 'Planning',
    words: ['plan', 'goal', 'routine', 'habit', 'meditation', 'mindful', 'journal', 'reflect', 'sleep', 'schedule', 'workout plan', 'meal plan', 'diet plan', 'nutrition'],
  },
  {
    sec: 'health',
    grp: 'Quick wins',
    words: words('doctor.gp.dentist.optician.physiotherapist.therapist.counsellor.prescription.medication.appointment.hospital.clinic.test.blood.scan.vaccine.gym.run.swim.cycle.bike.yoga.pilates.stretch.walk.exercise.sport.fitness.health.weight.diet.water.vitamin.supplement.smoke.alcohol.therapy.mental health.anxiety.stress.burnout'),
  },
]

const FALLBACK = { sec: 'work', grp: 'Quick wins' }

export function classifyTask(text) {
  const lower = text.toLowerCase()
  for (const rule of RULES) {
    if (rule.words.some((w) => lower.includes(w))) return { sec: rule.sec, grp: rule.grp }
  }
  return FALLBACK
}

const SECTION_LABELS = { work: 'Work 💼', personal: 'Personal 👤', home: 'Home 🏠', health: 'Health & Wellbeing 🌿' }
const SECTION_BG = { work: '#EEEDFE', personal: '#EAF3DE', home: '#FAEEDA', health: '#F1EFE8' }
const SECTION_FG = { work: '#534AB7', personal: '#3B6D11', home: '#854F0B', health: '#5F5E5A' }

// Two-step dialog: paste one task per line, review the automatic sorting, then import.
export function createBulkImport(state, onChange) {
  const modal = document.createElement('div')
  modal.className = 'modal-backdrop bulk-backdrop'
  modal.innerHTML = `
    <div class="modal bulk-modal">
      <div class="bulk-header">
        <h3>Bulk Import To-Dos</h3>
        <button class="bulk-close" id="bulk-close">×</button>
      </div>
      <div id="bulk-step-1">
        <p class="bulk-hint">Paste your to-do items below — one per line. The app will automatically sort them into the right categories.</p>
        <textarea id="bulk-textarea" placeholder="Reply to LinkedIn messages&#10;Book dentist appointment&#10;Fix the leaky tap&#10;Study note-taking techniques&#10;Cancel Ziggo subscription&#10;…"></textarea>
        <div class="bulk-actions">
          <span id="bulk-line-count" class="bulk-hint"></span>
          <button class="btn-cancel" id="bulk-cancel-1">Cancel</button>
          <button class="btn-add-task" id="bulk-classify">Sort & Preview →</button>
        </div>
      </div>
      <div id="bulk-step-2" style="display:none">
        <p class="bulk-hint">Review how your tasks have been sorted. You can reassign any item before importing.</p>
        <div id="bulk-preview"></div>
        <div class="bulk-actions" style="border-top:0.5px solid #d3d1c7;padding-top:12px;margin-top:4px">
          <button class="btn-cancel" id="bulk-back">← Back</button>
          <span id="bulk-summary" class="bulk-hint"></span>
          <button class="btn-add-task" id="bulk-confirm">Import All</button>
        </div>
      </div>
    </div>
  `
  document.body.appendChild(modal)

  const $ = (sel) => modal.querySelector(sel)
  const textarea = $('#bulk-textarea')
  const lineCount = $('#bulk-line-count')
  const preview = $('#bulk-preview')
  const summary = $('#bulk-summary')
  const showStep = (n) => {
    $('#bulk-step-1').style.display = n === 1 ? 'block' : 'none'
    $('#bulk-step-2').style.display = n === 2 ? 'block' : 'none'
  }

  const lines = () =>
    textarea.value
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
  textarea.addEventListener('input', () => {
    const n = lines().length
    lineCount.textContent = n ? `${n} item${n === 1 ? '' : 's'}` : ''
  })

  let rows = []
  const close = () => modal.classList.remove('open')
  $('#bulk-close').onclick = close
  $('#bulk-cancel-1').onclick = close
  modal.addEventListener('click', (e) => e.target === modal && close())

  $('#bulk-classify').onclick = () => {
    const items = lines()
    if (!items.length) {
      textarea.focus()
      return
    }
    rows = items.map((text) => ({ text, ...classifyTask(text) }))
    renderPreview()
    showStep(2)
  }
  $('#bulk-back').onclick = () => showStep(1)

  const groupOptions = (sec, selected) =>
    Object.keys(state.data[sec])
      .map((g) => `<option value="${esc(g)}" ${g === selected ? 'selected' : ''}>${esc(g)}</option>`)
      .join('')

  function renderPreview() {
    preview.innerHTML = ''
    rows.forEach((row, idx) => {
      const el = document.createElement('div')
      el.className = 'bulk-row'
      const bg = SECTION_BG[row.sec] || '#f5f4f0'
      const fg = SECTION_FG[row.sec] || '#888780'
      el.innerHTML = `
        <span class="bulk-row-text">${esc(row.text)}</span>
        <select class="bulk-sec-sel" data-idx="${idx}" style="background:${bg};color:${fg}">
          ${Object.entries(SECTION_LABELS)
            .map(([sec, label]) => `<option value="${sec}" ${sec === row.sec ? 'selected' : ''}>${label}</option>`)
            .join('')}
        </select>
        <select class="bulk-grp-sel" data-idx="${idx}">
          ${groupOptions(row.sec, row.grp)}
        </select>
        <button class="row-del bulk-del" data-idx="${idx}" title="Remove">×</button>
      `
      preview.appendChild(el)
    })

    preview.querySelectorAll('.bulk-sec-sel').forEach((select) => {
      select.onchange = () => {
        const idx = parseInt(select.dataset.idx)
        rows[idx].sec = select.value
        rows[idx].grp = Object.keys(state.data[select.value])[0]
        select.style.background = SECTION_BG[select.value] || '#f5f4f0'
        select.style.color = SECTION_FG[select.value] || '#888780'
        const grpSelect = preview.querySelector(`.bulk-grp-sel[data-idx="${idx}"]`)
        grpSelect.innerHTML = Object.keys(state.data[select.value])
          .map((g) => `<option value="${esc(g)}">${esc(g)}</option>`)
          .join('')
        grpSelect.value = rows[idx].grp
      }
    })
    preview.querySelectorAll('.bulk-grp-sel').forEach((select) => {
      select.onchange = () => (rows[parseInt(select.dataset.idx)].grp = select.value)
    })
    preview.querySelectorAll('.bulk-del').forEach((btn) => {
      btn.onclick = () => {
        rows.splice(parseInt(btn.dataset.idx), 1)
        if (!rows.length) {
          close()
          return
        }
        renderPreview()
        renderSummary()
      }
    })
    renderSummary()
  }

  function renderSummary() {
    const perSection = {}
    rows.forEach((r) => (perSection[r.sec] = (perSection[r.sec] || 0) + 1))
    summary.textContent =
      `${rows.length} item${rows.length === 1 ? '' : 's'} · ` +
      Object.entries(perSection)
        .map(([sec, n]) => `${n} ${SECTION_LABELS[sec]?.split(' ')[0]}`)
        .join(', ')
  }

  $('#bulk-confirm').onclick = () => {
    rows.forEach((r) => {
      if (state.data[r.sec]?.[r.grp]) state.data[r.sec][r.grp].push({ t: r.text, id: uid() })
    })
    onChange()
    close()
  }

  return {
    open() {
      textarea.value = ''
      lineCount.textContent = ''
      rows = []
      showStep(1)
      modal.classList.add('open')
      setTimeout(() => textarea.focus(), 60)
    },
    destroy() {
      modal.remove()
    },
  }
}
