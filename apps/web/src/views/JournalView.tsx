// Journal, inside Practice: write in one of four forms, read entries back by month.
// Private: entries stay in the owner's own rows and are never sent to the sorter,
// embeddings or any outside service. The one way out is "Sort this into tasks" on an
// entry, which copies that entry into a normal dump, only when tapped and confirmed.
import { dailyStreak, logsFor, type JournalForm, type JournalRow } from '@kuteos/core'
import { Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  clearHandedPrompt,
  entryDays,
  FORM_LABELS,
  filterEntries,
  groupByMonth,
  handedPrompt,
  JOURNAL_FORMS,
  loadJournalDraft,
  MAX_BODY,
  MAX_TITLE,
  monthLabel,
  promptOfDay,
  saveJournalDraft,
  wordCount,
  wordsThisMonth,
} from '../lib/journal.ts'
import { deleteJournal, habitToday, saveJournal, sortJournalEntry, useAppState } from '../lib/store.ts'
import { plural } from '../lib/today.ts'
import { showToast } from '../lib/toast.ts'

const dayName = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

export function JournalView() {
  const { journal, habits, habitLogs, userId } = useAppState()
  const today = habitToday()
  const habit = habits.find((h) => h.key === 'journal' && !h.archived_at)
  const streak = useMemo(
    () => dailyStreak(habit ? logsFor(habit.id, habitLogs) : entryDays(journal), today),
    [habit, habitLogs, journal, today],
  )
  const [filter, setFilter] = useState<JournalForm | 'all'>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const months = useMemo(() => groupByMonth(filterEntries(journal, filter)), [journal, filter])
  const open = journal.find((j) => j.id === openId) ?? null

  return (
    <>
      {open ? (
        <Editor key={`${open.id}:${open.updated_at}`} entry={open} userId={userId} onDone={() => setOpenId(null)} />
      ) : (
        <Editor key="new" entry={null} userId={userId} onDone={() => undefined} />
      )}
      <section aria-label="Journal streak">
        <dl className="meditate-stats">
          <div>
            <dt>Streak</dt>
            <dd>{plural(streak.current, 'day')}</dd>
          </div>
          <div>
            <dt>Longest</dt>
            <dd>{plural(streak.longest, 'day')}</dd>
          </div>
          <div>
            <dt>Words this month</dt>
            <dd>{wordsThisMonth(journal, today).toLocaleString()}</dd>
          </div>
        </dl>
      </section>
      <section aria-labelledby="journal-list-heading">
        <div className="section-head">
          <h2 id="journal-list-heading">Entries</h2>
          <span className="muted small">Only you can see these</span>
        </div>
        <div className="chips journal-forms" role="group" aria-label="Filter by form">
          {(['all', ...JOURNAL_FORMS] as const).map((f) => (
            <button
              key={f}
              type="button"
              className="chip"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {f === 'all' ? 'All' : FORM_LABELS[f]}
            </button>
          ))}
        </div>
        {months.length === 0 ? (
          <p className="empty">{journal.length ? 'Nothing in this form yet.' : 'Your entries will gather here, month by month.'}</p>
        ) : (
          months.map((m) => (
            <div key={m.month} className="journal-month">
              <h3 className="journal-month-label">{monthLabel(m.month)}</h3>
              <ul className="items card-items journal-entries">
                {m.entries.map((e) => (
                  <li key={e.id} className="item">
                    <div className="item-line">
                      <button
                        type="button"
                        className="journal-open"
                        aria-pressed={e.id === openId}
                        onClick={() => setOpenId(e.id === openId ? null : e.id)}
                      >
                        <span className="muted small">
                          {dayName(e.local_date)} · {FORM_LABELS[e.form]} · {plural(e.word_count, 'word')}
                        </span>
                        <strong>{e.title ?? e.body.split('\n')[0].slice(0, 80)}</strong>
                        {e.title ? <span className="journal-snippet">{e.body.slice(0, 120)}</span> : null}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </>
  )
}

function Editor({ entry, userId, onDone }: { entry: JournalRow | null; userId: string | null; onDone: () => void }) {
  const today = habitToday()
  // A new entry starts from this user's local draft; an opened one from the entry itself.
  const draft = useMemo(() => (!entry && userId ? loadJournalDraft(localStorage, userId) : null), [entry, userId])
  // A new entry opened from the weekly review starts with that week's prompt.
  const [handed, setHanded] = useState(() => (!entry && userId ? handedPrompt(localStorage, userId, today) : null))
  const [form, setForm] = useState<JournalForm>(entry?.form ?? handed?.form ?? draft?.form ?? 'diary')
  const [title, setTitle] = useState(entry?.title ?? draft?.title ?? '')
  const [body, setBody] = useState(entry?.body ?? draft?.body ?? '')
  const [usePrompt, setUsePrompt] = useState(Boolean(entry?.prompt) || Boolean(handed))
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const [sorting, setSorting] = useState(false)
  const prompt = entry?.prompt ?? handed?.prompt ?? promptOfDay(form, today)
  const words = wordCount(body)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Autosave the draft of a new entry (not of one being edited), a moment after typing.
  useEffect(() => {
    if (entry || !userId) return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => saveJournalDraft(localStorage, userId, { form, title, body }), 400)
    return () => clearTimeout(timer.current)
  }, [entry, userId, form, title, body])

  const changed = !entry || entry.form !== form || (entry.title ?? '') !== title.trim() || entry.body !== body.trim()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!body.trim() || saving) return
    setSaving(true)
    const ok = await saveJournal(
      { form, title, body, prompt: usePrompt ? prompt : null },
      entry ? { id: entry.id } : {},
    )
    setSaving(false)
    if (!ok) return
    showToast(entry ? 'Updated.' : 'Saved to your journal.')
    if (userId && !entry) {
      saveJournalDraft(localStorage, userId, { form, title: '', body: '' })
      clearHandedPrompt(localStorage, userId)
      setHanded(null)
    }
    if (entry) onDone()
    else {
      setTitle('')
      setBody('')
      setUsePrompt(false)
    }
  }

  const sort = async () => {
    if (!entry || sorting) return
    setSorting(true)
    try {
      await sortJournalEntry(entry.id)
      showToast('Sent to Dumps to be sorted into tasks.')
      setAsking(false)
    } catch {
      showToast("Couldn't send that entry.")
    }
    setSorting(false)
  }

  return (
    <section aria-labelledby="journal-heading">
      <div className="section-head">
        <h1 id="journal-heading" className="page-title">{entry ? 'Edit entry' : 'Write'}</h1>
        {entry ? (
          <button type="button" className="ghost small" onClick={onDone}>
            Close
          </button>
        ) : (
          <span className="muted small">Saved on this device as you type</span>
        )}
      </div>
      <form className="journal-card" onSubmit={(e) => void submit(e)} aria-label={entry ? 'Edit journal entry' : 'New journal entry'}>
        <div className="chips journal-forms" role="group" aria-label="Form">
          {JOURNAL_FORMS.map((f) => (
            <button key={f} type="button" className="chip" aria-pressed={form === f} onClick={() => setForm(f)}>
              {FORM_LABELS[f]}
            </button>
          ))}
        </div>
        <div className="journal-prompt">
          <p className="muted small">
            <span className="journal-prompt-label">{handed && !entry ? 'For your week:' : 'Prompt of the day:'}</span> {prompt}
          </p>
          {handed && !entry && (
            <button
              type="button"
              className="ghost small journal-prompt-swap"
              onClick={() => {
                if (userId) clearHandedPrompt(localStorage, userId)
                setHanded(null)
                setUsePrompt(false)
              }}
            >
              Use the prompt of the day instead
            </button>
          )}
          <label className="journal-check">
            <input type="checkbox" checked={usePrompt} onChange={(e) => setUsePrompt(e.target.checked)} />
            Keep this prompt with the entry
          </label>
        </div>
        <label className="field">
          <span>Title (optional)</span>
          <input type="text" maxLength={MAX_TITLE} value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span>Entry</span>
          <textarea
            rows={9}
            maxLength={MAX_BODY}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write here. Only you can see it."
          />
        </label>
        <div className="journal-actions">
          <button type="submit" className="primary" disabled={!body.trim() || !changed || saving}>
            {entry ? 'Save changes' : 'Save'}
          </button>
          <span className="muted small" aria-live="polite">
            {plural(words, 'word')}
          </span>
          {entry ? (
            <>
              <button type="button" className="ghost small" onClick={() => setAsking(true)} disabled={asking}>
                Sort this into tasks
              </button>
              <button
                type="button"
                className="ghost small danger"
                aria-label="Delete this entry"
                onClick={() => {
                  if (window.confirm('Delete this journal entry? This cannot be undone.')) {
                    void deleteJournal(entry.id)
                    onDone()
                  }
                }}
              >
                <Trash2 size={15} />
              </button>
            </>
          ) : null}
        </div>
        {entry && asking ? (
          <div className="journal-sort" role="group" aria-label="Sort this entry into tasks">
            <p>
              Send this one entry's text to your Dumps to be sorted into tasks? It is sent to the AI sorter. The entry
              itself stays here.
            </p>
            <div className="journal-actions">
              <button type="button" className="ghost small" onClick={() => setAsking(false)} disabled={sorting}>
                Cancel
              </button>
              <button type="button" className="primary" onClick={() => void sort()} disabled={sorting}>
                {sorting ? 'Sending…' : 'Send it'}
              </button>
            </div>
          </div>
        ) : null}
      </form>
    </section>
  )
}
