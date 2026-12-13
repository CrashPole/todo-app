// Weekend tab: an Overview of the events you saved, and Parties and Culture picks for the coming Friday–Sunday in a typed city.
// Device location never leaves the device — only the typed city and short interest chips
// are sent to the `weekend` Edge Function. Saved events live in Supabase + localStorage so
// the tab opens immediately; fresh looks run Thursday morning (local) and on "Look again".
import { FunctionsHttpError } from '@supabase/supabase-js'
import { Bookmark, Check, ExternalLink, MapPin, Pencil, Plus, RefreshCw, Sparkles, Ticket, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { isDone } from '../lib/logic.ts'
import { deviceTimeZone } from '../lib/profile.ts'
import type { WeekendPage } from '../lib/routes.ts'
import { addTask, deleteItem, setDone, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'
import { showToast } from '../lib/toast.ts'
import {
  addCustomInterests,
  cleanCity,
  cleanInterests,
  comingWeekend,
  CULTURE_CHIPS,
  eventHost,
  eventTaskInput,
  formatEventWhen,
  formatLookedAt,
  formatWeekendRange,
  hasInterest,
  isAutoLookDue,
  MAX_INTERESTS,
  PARTIES_CHIPS,
  readWeekendCache,
  readWeekendResponse,
  safeEventLink,
  sameInterests,
  savedByDay,
  toggleInterest,
  visibleEvents,
  WEEKEND_EVENT_COLUMNS,
  writeWeekendCache,
  type WeekendCategory,
  type WeekendEvent,
  type WeekendLook,
  type WeekendPrefs,
} from '../lib/weekend.ts'

const LOOK_COLUMNS = 'weekend_start, category, city, interests, looked_at'
/** localStorage key prefix: this device has had this weekend's stored links rechecked. */
const LINK_CHECK_PREFIX = 'kuteos.weekend.links.v1:'

const EMPTY_PREFS: WeekendPrefs = {
  city: '',
  parties_interests: [],
  culture_interests: [],
}

const COPY: Record<WeekendCategory, { heading: string; lead: string; addPlaceholder: string; chips: readonly string[] }> = {
  parties: {
    heading: 'Parties',
    lead: 'Club nights, DJ sets, concerts and festivals.',
    addPlaceholder: 'Add a style (e.g. garage, Turkish psych)',
    chips: PARTIES_CHIPS,
  },
  culture: {
    heading: 'Culture',
    lead: 'Exhibitions, museums, theatre, film, talks and classical.',
    addPlaceholder: 'Add an interest (e.g. stand-up, opera)',
    chips: CULTURE_CHIPS,
  },
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  if (error.code === '42P01' || error.code === 'PGRST205') return true
  return /weekend_(prefs|events|looks)/i.test(error.message ?? '') && /does not exist|schema cache/i.test(error.message ?? '')
}

async function readInvokeError(error: unknown): Promise<string> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await error.context.json()) as { error?: unknown } | null
      if (typeof body?.error === 'string' && body.error.trim()) return body.error.trim()
    } catch {
      // fall through
    }
  }
  return "Couldn't look for weekend events right now. Try again shortly."
}

export function WeekendView({ page: route }: { page: WeekendPage }) {
  const { userId, profile, items, ready } = useAppState()
  // The Overview shows what you saved from both lists; the rest of the page is one list.
  const overview = route === 'overview'
  const page: WeekendCategory = route === 'overview' ? 'parties' : route
  const timeZone = profile?.time_zone || deviceTimeZone()
  const weekend = useMemo(() => comingWeekend(new Date(), timeZone), [timeZone])

  const initialCache = useMemo(() => readWeekendCache(userId), [userId])
  const [prefs, setPrefs] = useState<WeekendPrefs>(() => initialCache?.prefs ?? EMPTY_PREFS)
  const [events, setEvents] = useState<WeekendEvent[]>(() =>
    initialCache && initialCache.weekend_start === weekend.friday ? initialCache.events : [],
  )
  const [looks, setLooks] = useState<WeekendLook[]>(() =>
    initialCache && initialCache.weekend_start === weekend.friday ? initialCache.looks : [],
  )
  const [loaded, setLoaded] = useState(false)
  const [looking, setLooking] = useState(false)
  const [limitHit, setLimitHit] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [missingTables, setMissingTables] = useState(false)

  // City form state (typed on the page; GPS never leaves the device).
  const [editingCity, setEditingCity] = useState(false)
  const [cityDraft, setCityDraft] = useState(() => initialCache?.prefs?.city ?? '')
  const [savingCity, setSavingCity] = useState(false)

  // Custom interest chip input.
  const [customInput, setCustomInput] = useState('')
  const [showCustom, setShowCustom] = useState(false)

  // Track saving per event so rapid double-clicks can't create duplicate to-dos.
  const [savingId, setSavingId] = useState<string | null>(null)

  // Guard automatic looks so StrictMode / re-renders never fire duplicate Edge Function calls.
  const autoLookedKey = useRef<string | null>(null)
  // The once-a-weekend recheck of stored links (see below), per device.
  const linkCheckRan = useRef<string | null>(null)

  const persistCache = useCallback(
    (nextPrefs: WeekendPrefs, nextEvents: WeekendEvent[], nextLooks: WeekendLook[]) => {
      writeWeekendCache(userId, {
        weekend_start: weekend.friday,
        prefs: nextPrefs,
        events: nextEvents,
        looks: nextLooks,
        savedAt: new Date().toISOString(),
      })
    },
    [userId, weekend.friday],
  )

  // Keep local state hydrated when userId changes.
  useEffect(() => {
    const cached = readWeekendCache(userId)
    setPrefs(cached?.prefs ?? EMPTY_PREFS)
    setCityDraft(cached?.prefs?.city ?? '')
    setEvents(cached && cached.weekend_start === weekend.friday ? cached.events : [])
    setLooks(cached && cached.weekend_start === weekend.friday ? cached.looks : [])
    setLoaded(false)
    setMissingTables(false)
    setErrorMsg(null)
    autoLookedKey.current = null
  }, [userId, weekend.friday])

  // Load persisted prefs, events, and looks straight from Supabase so the tab opens fast.
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    const load = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!cancelled) setLoaded(true)
        return
      }
      const [prefsRes, eventsRes, looksRes] = await Promise.all([
        supabase.from('weekend_prefs').select('city, parties_interests, culture_interests, updated_at').maybeSingle(),
        supabase
          .from('weekend_events')
          .select(WEEKEND_EVENT_COLUMNS)
          .eq('weekend_start', weekend.friday)
          .gte('starts_on', weekend.from)
          .order('starts_on', { ascending: true })
          .order('start_time', { ascending: true, nullsFirst: false }),
        supabase.from('weekend_looks').select(LOOK_COLUMNS).eq('weekend_start', weekend.friday),
      ])
      if (cancelled) return

      const firstErr = prefsRes.error ?? eventsRes.error ?? looksRes.error
      if (firstErr) {
        if (isMissingTableError(firstErr)) {
          setMissingTables(true)
        } else {
          setErrorMsg("Couldn't reach Weekend picks right now.")
        }
        setLoaded(true)
        return
      }

      const nextPrefs: WeekendPrefs = prefsRes.data
        ? {
            city: cleanCity(prefsRes.data.city),
            parties_interests: cleanInterests(prefsRes.data.parties_interests),
            culture_interests: cleanInterests(prefsRes.data.culture_interests),
            updated_at: prefsRes.data.updated_at,
          }
        : EMPTY_PREFS
      const nextEvents = (eventsRes.data ?? []) as WeekendEvent[]
      const nextLooks = (looksRes.data ?? []) as WeekendLook[]

      setPrefs(nextPrefs)
      setCityDraft(nextPrefs.city)
      setEvents(nextEvents)
      setLooks(nextLooks)
      setMissingTables(false)
      setErrorMsg(null)
      setLoaded(true)
      persistCache(nextPrefs, nextEvents, nextLooks)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [userId, weekend.friday, weekend.from, persistCache])

  const currentInterests = page === 'parties' ? prefs.parties_interests : prefs.culture_interests
  const currentLook = useMemo(() => looks.find((l) => l.category === page) ?? null, [looks, page])

  const runLook = useCallback(
    async (category: WeekendCategory, force: boolean, prefsSnapshot?: WeekendPrefs) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setErrorMsg("You're offline. Try looking again when you're back online.")
        return
      }
      setLooking(true)
      setErrorMsg(null)
      setLimitHit(false)
      try {
        const { data, error } = await supabase.functions.invoke('weekend', {
          body: { category, force },
        })
        if (error) {
          setErrorMsg(await readInvokeError(error))
          return
        }
        const parsed = readWeekendResponse(data)
        if (!parsed) {
          setErrorMsg("Couldn't read weekend results. Try again shortly.")
          return
        }
        setEvents(parsed.events)
        setLooks(parsed.looks)
        setLimitHit(parsed.status === 'limit')
        persistCache(prefsSnapshot ?? prefs, parsed.events, parsed.looks)
      } catch (err) {
        setErrorMsg(await readInvokeError(err))
      } finally {
        setLooking(false)
      }
    },
    [persistCache, prefs],
  )

  // Automatically look once per (weekend, tab, city) when a look is due (first look or Thursday morning).
  useEffect(() => {
    if (overview || !loaded || missingTables || looking || !prefs.city) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    const key = `${weekend.friday}:${page}:${prefs.city.toLowerCase()}`
    if (autoLookedKey.current === key) return
    if (isAutoLookDue(currentLook, weekend, prefs.city, currentInterests, new Date(), timeZone)) {
      autoLookedKey.current = key
      void runLook(page, false)
    }
  }, [overview, loaded, missingTables, looking, prefs.city, currentLook, currentInterests, weekend, page, timeZone, runLook])

  // Once a weekend on each device, ask the server to recheck the stored event links: plain
  // fetches, no search. Broken ones come back repaired, or gone if the event wasn't saved. Not
  // while a look is running or due, since a look checks its own links.
  useEffect(() => {
    if (!userId || !loaded || missingTables || looking || !prefs.city || events.length === 0) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (!overview && isAutoLookDue(currentLook, weekend, prefs.city, currentInterests, new Date(), timeZone)) return
    const key = `${LINK_CHECK_PREFIX}${userId}:${weekend.friday}`
    if (linkCheckRan.current === key) return
    try {
      if (localStorage.getItem(key)) return
    } catch {
      // no storage: check once per page load instead
    }
    linkCheckRan.current = key
    void (async () => {
      const { data, error } = await supabase.functions.invoke('weekend', { body: { check_links: true } })
      if (error) return
      const parsed = readWeekendResponse(data)
      if (!parsed) return
      setEvents(parsed.events)
      setLooks(parsed.looks)
      persistCache(prefs, parsed.events, parsed.looks)
      try {
        localStorage.setItem(key, new Date().toISOString())
      } catch {
        // fine
      }
    })()
  }, [userId, loaded, missingTables, looking, prefs, events.length, overview, currentLook, currentInterests, weekend, timeZone, persistCache])

  const savePrefs = useCallback(
    async (next: WeekendPrefs): Promise<boolean> => {
      if (!userId) return false
      setPrefs(next)
      persistCache(next, events, looks)
      const { error } = await supabase.from('weekend_prefs').upsert(
        {
          user_id: userId,
          city: next.city,
          parties_interests: next.parties_interests,
          culture_interests: next.culture_interests,
        },
        { onConflict: 'user_id' },
      )
      if (error) {
        if (isMissingTableError(error)) setMissingTables(true)
        else showToast("Couldn't save your Weekend preferences")
        return false
      }
      return true
    },
    [userId, events, looks, persistCache],
  )

  const handleCitySubmit = async (e: FormEvent) => {
    e.preventDefault()
    const cleaned = cleanCity(cityDraft)
    if (!cleaned || savingCity) return
    setSavingCity(true)
    const nextPrefs: WeekendPrefs = { ...prefs, city: cleaned }
    const ok = await savePrefs(nextPrefs)
    setSavingCity(false)
    if (ok) {
      setEditingCity(false)
      autoLookedKey.current = `${weekend.friday}:${page}:${cleaned.toLowerCase()}`
      await runLook(page, false, nextPrefs)
    }
  }

  const handleToggleChip = async (chip: string) => {
    const nextList = toggleInterest(currentInterests, chip)
    const nextPrefs: WeekendPrefs =
      page === 'parties'
        ? { ...prefs, parties_interests: nextList }
        : { ...prefs, culture_interests: nextList }
    await savePrefs(nextPrefs)
  }

  const handleAddCustom = async (e: FormEvent) => {
    e.preventDefault()
    const nextList = addCustomInterests(currentInterests, customInput)
    setCustomInput('')
    setShowCustom(false)
    if (sameInterests(nextList, currentInterests)) return
    const nextPrefs: WeekendPrefs =
      page === 'parties'
        ? { ...prefs, parties_interests: nextList }
        : { ...prefs, culture_interests: nextList }
    await savePrefs(nextPrefs)
  }

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items])

  const handleSaveEvent = async (ev: WeekendEvent) => {
    if (savingId) return
    if (ev.decision === 'saved' && ev.item_id && itemsById.has(ev.item_id)) return
    setSavingId(ev.id)
    const taskId = await addTask(eventTaskInput(ev, weekend.today))
    if (!taskId) {
      setSavingId(null)
      return
    }
    const nextEvents = events.map((row) =>
      row.id === ev.id ? { ...row, decision: 'saved' as const, item_id: taskId } : row,
    )
    setEvents(nextEvents)
    persistCache(prefs, nextEvents, looks)
    const { error } = await supabase
      .from('weekend_events')
      .update({ decision: 'saved', item_id: taskId })
      .eq('id', ev.id)
    setSavingId(null)
    if (error) {
      showToast('Added to To do, but could not mark as saved')
      return
    }
    showToast(ev.decision === 'saved' ? 'Ticket to-do added to Do' : `Saved to your weekend, with a ticket to-do: ${ev.name}`, {
      label: overview ? 'Open Do' : 'See weekend',
      run: () => (window.location.hash = overview ? '#now' : '#weekend'),
    })
  }

  // Removing a saved event puts it back in its list and deletes its ticket to-do if still open
  // (that toast can undo it); a to-do already ticked off stays.
  const handleRemoveSaved = async (ev: WeekendEvent) => {
    const item = ev.item_id ? itemsById.get(ev.item_id) : undefined
    const nextEvents = events.map((row) =>
      row.id === ev.id ? { ...row, decision: 'new' as const, item_id: null } : row,
    )
    setEvents(nextEvents)
    persistCache(prefs, nextEvents, looks)
    const { error } = await supabase.from('weekend_events').update({ decision: 'new', item_id: null }).eq('id', ev.id)
    if (error) {
      setEvents(events)
      persistCache(prefs, events, looks)
      showToast("Couldn't remove that from your weekend")
      return
    }
    if (item && !isDone(item)) await deleteItem(item.id)
    else showToast(`Removed from your weekend: ${ev.name}`)
  }

  const restoreDismissed = async (eventId: string) => {
    const nextEvents = events.map((row) =>
      row.id === eventId ? { ...row, decision: 'new' as const } : row,
    )
    setEvents(nextEvents)
    persistCache(prefs, nextEvents, looks)
    const { error } = await supabase.from('weekend_events').update({ decision: 'new' }).eq('id', eventId)
    if (error) showToast("Couldn't bring that event back")
  }

  const handleDismissEvent = async (ev: WeekendEvent) => {
    const nextEvents = events.map((row) =>
      row.id === ev.id ? { ...row, decision: 'dismissed' as const } : row,
    )
    setEvents(nextEvents)
    persistCache(prefs, nextEvents, looks)
    const { error } = await supabase.from('weekend_events').update({ decision: 'dismissed' }).eq('id', ev.id)
    if (error) {
      setEvents(events)
      persistCache(prefs, events, looks)
      showToast("Couldn't hide that event")
      return
    }
    showToast(`Hidden: ${ev.name}`, {
      label: 'Undo',
      run: () => void restoreDismissed(ev.id),
    })
  }

  const shown = useMemo(
    () => visibleEvents(events, page, weekend.from, prefs.city),
    [events, page, weekend.from, prefs.city],
  )
  const copy = COPY[page]
  const rangeLabel = formatWeekendRange(weekend.friday, weekend.sunday)
  const updatedLabel = formatLookedAt(currentLook?.looked_at)
  const interestsStale = Boolean(
    prefs.city &&
      currentLook &&
      currentLook.weekend_start === weekend.friday &&
      !sameInterests(currentLook.interests, currentInterests),
  )

  // Merge built-in suggestions with any custom interests the user added so every active chip renders.
  const allChips = useMemo(() => {
    const out = [...copy.chips]
    for (const item of currentInterests) {
      if (!hasInterest(out, item)) out.push(item)
    }
    return out
  }, [copy.chips, currentInterests])

  const offline = typeof navigator !== 'undefined' && navigator.onLine === false

  const plan = useMemo(() => savedByDay(events, weekend.from), [events, weekend.from])

  if (missingTables) {
    return (
      <section className="weekend-view">
        <div className="notice" role="status">
          <h2>Weekend isn’t set up on the server yet</h2>
          <p className="muted">
            Apply the latest database migration and deploy the <code>weekend</code> function, then reload this tab.
          </p>
        </div>
      </section>
    )
  }

  if (overview) {
    return (
      <section className="weekend-view" aria-labelledby="weekend-heading">
        <header className="weekend-head">
          <div className="weekend-title-block">
            <p className="weekend-dates">{rangeLabel}</p>
            <h1 className="page-title" id="weekend-heading">
              Your weekend
            </h1>
            <p className="muted small weekend-lead">
              What you saved from Parties and Culture, by day. Each one has a to-do in Do to get the tickets.
            </p>
          </div>
        </header>

        {errorMsg && (
          <div className="weekend-banner" role="alert">
            <span>{errorMsg}</span>
          </div>
        )}

        {plan.length === 0 ? (
          loaded || events.length > 0 ? (
            <div className="weekend-empty">
              <p className="muted">
                Nothing saved for this weekend yet. Save events from Parties or Culture and they show up here, with a to-do to get the tickets.
              </p>
              <div className="weekend-overview-links">
                <a className="keep small" href="#parties">
                  Find parties
                </a>
                <a className="ghost small" href="#culture">
                  Find culture
                </a>
              </div>
            </div>
          ) : (
            <div className="weekend-empty" role="status" aria-busy="true">
              <p className="muted">Loading your weekend…</p>
            </div>
          )
        ) : (
          plan.map(({ day, events: dayEvents }) => (
            <section key={day} className="weekend-day" aria-label={formatEventWhen(day, null)}>
              <h2 className="weekend-day-head">{formatEventWhen(day, null)}</h2>
              <ul className="weekend-list">
                {dayEvents.map((ev) => {
                  const href = safeEventLink(ev.link)
                  const item = ev.item_id ? itemsById.get(ev.item_id) : undefined
                  const sorted = item ? isDone(item) : false
                  return (
                    <li key={ev.id} className="weekend-card saved">
                      <div className="weekend-card-top">
                        <span className="weekend-when">
                          {ev.start_time ?? 'Time not listed'} · {ev.category === 'parties' ? 'Party' : 'Culture'}
                        </span>
                        {ev.price && <span className="weekend-price">{ev.price}</span>}
                      </div>
                      {href ? (
                        <a className="weekend-name" href={href} target="_blank" rel="noreferrer noopener">
                          {ev.name}
                        </a>
                      ) : (
                        <span className="weekend-name">{ev.name}</span>
                      )}
                      <p className="weekend-venue muted small">
                        <MapPin size={13} />
                        <span>{ev.venue}</span>
                      </p>
                      <div className="weekend-actions">
                        {item ? (
                          <button
                            type="button"
                            className={sorted ? 'keep small weekend-ticket done' : 'ghost small weekend-ticket'}
                            aria-pressed={sorted}
                            onClick={() => void setDone(item, !sorted)}
                          >
                            {sorted ? <Check size={14} /> : <Ticket size={14} />}
                            {sorted ? 'Tickets sorted' : 'Tickets to get'}
                          </button>
                        ) : ready ? (
                          <button
                            type="button"
                            className="ghost small"
                            disabled={savingId === ev.id}
                            onClick={() => void handleSaveEvent(ev)}
                          >
                            <Plus size={14} />
                            {savingId === ev.id ? 'Adding…' : 'Ticket to-do'}
                          </button>
                        ) : null}
                        <button type="button" className="ghost small" onClick={() => void handleRemoveSaved(ev)}>
                          <X size={14} />
                          Remove
                        </button>
                        {href && (
                          <a className="ghost small weekend-ext" href={href} target="_blank" rel="noreferrer noopener">
                            <ExternalLink size={13} />
                            <span>{eventHost(href)}</span>
                          </a>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))
        )}
      </section>
    )
  }

  return (
    <section className="weekend-view" aria-labelledby="weekend-heading">
      <header className="weekend-head">
        <div className="weekend-title-block">
          <p className="weekend-dates">{rangeLabel}</p>
          <h1 className="page-title" id="weekend-heading">
            {copy.heading}
          </h1>
          <p className="muted small weekend-lead">{copy.lead}</p>
        </div>

        {prefs.city && !editingCity && (
          <div className="weekend-head-actions">
            <button
              type="button"
              className="ghost small weekend-city-pill"
              onClick={() => {
                setCityDraft(prefs.city)
                setEditingCity(true)
              }}
              title="Change city"
            >
              <MapPin size={14} />
              <span>{prefs.city}</span>
              <Pencil size={12} className="weekend-city-edit" />
            </button>
            <button
              type="button"
              className={interestsStale ? 'keep small weekend-look-btn' : 'ghost small weekend-look-btn'}
              disabled={looking || offline}
              onClick={() => void runLook(page, true)}
            >
              <RefreshCw size={14} className={looking ? 'spin' : undefined} />
              <span>{looking ? 'Looking…' : 'Look again'}</span>
            </button>
          </div>
        )}
      </header>

      {(!prefs.city || editingCity) && (
        <form className="weekend-city-card" onSubmit={(e) => void handleCitySubmit(e)}>
          <div className="weekend-city-row">
            <label className="field weekend-city-field">
              <span>{prefs.city ? 'City' : 'Where are you this weekend?'}</span>
              <input
                type="text"
                value={cityDraft}
                placeholder="e.g. Amsterdam, Berlin, Istanbul"
                autoComplete="address-level2"
                maxLength={120}
                onChange={(e) => setCityDraft(e.target.value)}
              />
            </label>
            <div className="weekend-city-buttons">
              <button type="submit" className="primary small" disabled={savingCity || !cleanCity(cityDraft)}>
                {savingCity ? 'Saving…' : prefs.city ? 'Update city' : 'Find events'}
              </button>
              {prefs.city && (
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => {
                    setCityDraft(prefs.city)
                    setEditingCity(false)
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <p className="muted small weekend-privacy">
            Typed city only — your device location never leaves Kuteos. Only this city and your chosen interests are sent.
          </p>
        </form>
      )}

      <div className="weekend-interests" aria-label={`${copy.heading} interests`}>
        <div className="chips weekend-chips">
          {allChips.map((chip) => {
            const active = hasInterest(currentInterests, chip)
            return (
              <button
                key={chip}
                type="button"
                className="chip cat-tab"
                aria-pressed={active}
                aria-current={active ? 'true' : undefined}
                onClick={() => void handleToggleChip(chip)}
              >
                {chip}
              </button>
            )
          })}
          {!showCustom && currentInterests.length < MAX_INTERESTS && (
            <button
              type="button"
              className="chip weekend-add-chip"
              onClick={() => setShowCustom(true)}
            >
              <Plus size={13} />
              Add
            </button>
          )}
        </div>

        {showCustom && (
          <form className="weekend-custom-form" onSubmit={(e) => void handleAddCustom(e)}>
            <input
              type="text"
              value={customInput}
              placeholder={copy.addPlaceholder}
              maxLength={60}
              autoFocus
              onChange={(e) => setCustomInput(e.target.value)}
            />
            <button type="submit" className="keep small" disabled={!customInput.trim()}>
              Add
            </button>
            <button
              type="button"
              className="ghost small"
              onClick={() => {
                setCustomInput('')
                setShowCustom(false)
              }}
            >
              Cancel
            </button>
          </form>
        )}

        {interestsStale && (
          <p className="muted small weekend-stale">
            Interests updated — tap <strong>Look again</strong> to refresh this list.
          </p>
        )}
      </div>

      {errorMsg && (
        <div className="weekend-banner" role="alert">
          <span>{errorMsg}</span>
          {prefs.city && !offline && (
            <button type="button" className="link" onClick={() => void runLook(page, true)}>
              Try again
            </button>
          )}
        </div>
      )}

      {limitHit && (
        <p className="muted small weekend-banner" role="status">
          You’ve reached today’s look limit. Showing saved picks — check back tomorrow.
        </p>
      )}

      {prefs.city && (
        <>
          {looking && shown.length === 0 ? (
            <div className="weekend-empty" role="status" aria-busy="true">
              <Sparkles size={18} className="weekend-empty-icon" />
              <p>Looking for {page} in {prefs.city} for {rangeLabel}…</p>
            </div>
          ) : shown.length === 0 && loaded ? (
            <div className="weekend-empty">
              <p className="muted">
                {offline
                  ? 'You’re offline. Picks will show up here once loaded online.'
                  : currentLook
                    ? `No ${page} turned up for ${prefs.city} this weekend. Try broadening your interests or looking again.`
                    : `Ready to look for ${page} in ${prefs.city}.`}
              </p>
              {!offline && (
                <button type="button" className="keep small" disabled={looking} onClick={() => void runLook(page, true)}>
                  <RefreshCw size={14} />
                  Look now
                </button>
              )}
            </div>
          ) : (
            <ul className="weekend-list">
              {shown.map((ev) => {
                const href = safeEventLink(ev.link)
                const saved = ev.decision === 'saved'
                return (
                  <li key={ev.id} className={saved ? 'weekend-card saved' : 'weekend-card'}>
                    <div className="weekend-card-top">
                      <span className="weekend-when">{formatEventWhen(ev.starts_on, ev.start_time)}</span>
                      {ev.price && <span className="weekend-price">{ev.price}</span>}
                    </div>
                    {href ? (
                      <a className="weekend-name" href={href} target="_blank" rel="noreferrer noopener">
                        {ev.name}
                      </a>
                    ) : (
                      <span className="weekend-name">{ev.name}</span>
                    )}
                    <p className="weekend-venue muted small">
                      <MapPin size={13} />
                      <span>{ev.venue}</span>
                    </p>
                    {ev.reason && <p className="weekend-reason">{ev.reason}</p>}
                    <div className="weekend-actions">
                      {saved ? (
                        <a className="ghost small weekend-saved-badge" href="#weekend" title="See your weekend">
                          <Check size={14} />
                          Saved
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="keep small"
                          disabled={savingId === ev.id}
                          onClick={() => void handleSaveEvent(ev)}
                        >
                          <Bookmark size={14} />
                          {savingId === ev.id ? 'Saving…' : 'Save'}
                        </button>
                      )}
                      {!saved && (
                        <button
                          type="button"
                          className="ghost small"
                          onClick={() => void handleDismissEvent(ev)}
                        >
                          <X size={14} />
                          Not for me
                        </button>
                      )}
                      {href && (
                        <a
                          className="ghost small weekend-ext"
                          href={href}
                          target="_blank"
                          rel="noreferrer noopener"
                        >
                          <ExternalLink size={13} />
                          <span>{eventHost(href)}</span>
                        </a>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {updatedLabel && (
            <p className="muted small weekend-foot">
              {updatedLabel} · Fresh look every Thursday morning
            </p>
          )}
        </>
      )}
    </section>
  )
}
