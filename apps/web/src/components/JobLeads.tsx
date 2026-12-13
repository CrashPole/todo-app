// "From your job search" on the Jobs page: the roles the daily job search routine found, best
// fit first, each one tap from the board or from "not for me". Below it, the way to connect the
// job search: a feed key made here and a message to paste into that thread once.
import { Check, Copy, ExternalLink, KeyRound, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { fitText, feedMessage, LEAD_COLUMNS, leadToJob, LEADS_PREVIEW, openLeads, readLead, type JobLead } from '../lib/jobLeads.ts'
import { dueLabel, linkHost, localDate } from '../lib/logic.ts'
import { addJob, useAppState } from '../lib/store.ts'
import { supabase } from '../lib/supabase.ts'
import { showToast } from '../lib/toast.ts'

interface Feed {
  connected: boolean
  lastUsed: string | null
}

function useLeads() {
  const { userId } = useAppState()
  const [leads, setLeads] = useState<JobLead[]>([])
  const [feed, setFeed] = useState<Feed | null>(null)
  const load = useCallback(async () => {
    if (!userId) return
    const [rows, key] = await Promise.all([
      supabase.from('job_leads').select(LEAD_COLUMNS).eq('decision', 'new').limit(500),
      supabase.from('job_feed_keys').select('created_at,last_used').maybeSingle(),
    ])
    // Before the tables exist (or offline) there is simply nothing to show.
    if (!rows.error) setLeads((rows.data ?? []).map((r) => readLead(r as Record<string, unknown>)))
    if (!key.error) setFeed({ connected: !!key.data, lastUsed: (key.data as { last_used?: string | null } | null)?.last_used ?? null })
  }, [userId])

  useEffect(() => {
    void load()
    const onShow = () => document.visibilityState === 'visible' && void load()
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [load])

  const decide = async (lead: JobLead, decision: 'added' | 'dismissed', itemId: string | null = null) => {
    setLeads((all) => all.filter((l) => l.id !== lead.id))
    const { error } = await supabase.from('job_leads').update({ decision, item_id: itemId }).eq('id', lead.id)
    if (error) {
      showToast("Couldn't save that. Try again.")
      void load()
    }
  }

  return { leads, feed, setFeed, decide }
}

function LeadCard({ lead, onAdd, onDismiss }: { lead: JobLead; onAdd: () => void; onDismiss: () => void }) {
  const today = localDate()
  const due = lead.deadline ? dueLabel(lead.deadline, today) : null
  const where = [lead.organisation, lead.location].filter(Boolean).join(' · ')
  const fit = fitText(lead.fit)
  return (
    <li className="lead">
      <div className="lead-main">
        <p className="lead-title">{lead.title}</p>
        {where && <p className="muted small">{where}</p>}
        {lead.reason && <p className="lead-reason small">{lead.reason}</p>}
        <p className="lead-meta small">
          {fit && <span className="lead-fit">Fit {fit}</span>}
          {due && <span className={`due-${due.tone}`}>Deadline {due.text}</span>}
          {lead.link && (
            <a href={lead.link} target="_blank" rel="noreferrer noopener">
              <ExternalLink size={12} aria-hidden="true" />
              {linkHost(lead.link)}
            </a>
          )}
        </p>
      </div>
      <div className="lead-actions">
        <button type="button" className="keep" onClick={onAdd} aria-label={`Put "${lead.title}" on the board`}>
          <Plus size={14} aria-hidden="true" />
          Board
        </button>
        <button type="button" className="icon-button" onClick={onDismiss} aria-label={`Not for me: "${lead.title}"`} title="Not for me">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
    </li>
  )
}

function Connect({ feed, onChange }: { feed: Feed; onChange: (connected: boolean) => void }) {
  const [message, setMessage] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  const makeKey = async () => {
    if (feed.connected && !window.confirm('Make a new key? The job search stops sending until you give it the new message.')) return
    setBusy(true)
    const { data, error } = await supabase.rpc('job_feed_key_new')
    setBusy(false)
    if (error || typeof data !== 'string') {
      showToast("Couldn't make a key. Try again.")
      return
    }
    setMessage(feedMessage(data))
    setCopied(false)
    onChange(true)
  }

  const copy = async () => {
    if (!message) return
    try {
      await navigator.clipboard.writeText(message)
      setCopied(true)
    } catch {
      showToast('Select the message and copy it.')
    }
  }

  const disconnect = async () => {
    const { error } = await supabase.from('job_feed_keys').delete().not('user_id', 'is', null)
    if (error) showToast("Couldn't disconnect. Try again.")
    else {
      setMessage(null)
      onChange(false)
      showToast('Disconnected. The old key no longer works.')
    }
  }

  return (
    <details className="lead-connect" open={!feed.connected || !!message}>
      <summary className="muted small">
        <KeyRound size={14} aria-hidden="true" />
        {feed.connected
          ? `Connected to your daily job search${feed.lastUsed ? ` · last sent ${new Date(feed.lastUsed).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ' · nothing sent yet'}`
          : 'Connect your daily job search'}
      </summary>
      {message ? (
        <div className="lead-connect-body">
          <p className="small">
            Paste this into your job search thread once. It holds a private key, shown only now: Kuteos keeps just a fingerprint
            of it.
          </p>
          <textarea readOnly value={message} rows={8} onFocus={(e) => e.currentTarget.select()} aria-label="Message for the job search" />
          <div className="lead-connect-actions">
            <button type="button" className="primary" onClick={() => void copy()}>
              {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy message'}
            </button>
            <button type="button" className="ghost" onClick={() => setMessage(null)}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <div className="lead-connect-body">
          <p className="small muted">
            {feed.connected
              ? 'Roles the job search sends show above. Make a new key if the old message was shared by mistake.'
              : 'Your daily job search can send the roles it finds here, so they show above the board. Kuteos makes a private key and a message for you to paste into that thread once.'}
          </p>
          <div className="lead-connect-actions">
            <button type="button" className={feed.connected ? 'ghost' : 'primary'} disabled={busy} onClick={() => void makeKey()}>
              {feed.connected ? 'Make a new key' : 'Connect'}
            </button>
            {feed.connected && (
              <button type="button" className="ghost danger" onClick={() => void disconnect()}>
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}
    </details>
  )
}

export function JobLeads() {
  const { leads, feed, setFeed, decide } = useLeads()
  const [showAll, setShowAll] = useState(false)
  const open = useMemo(() => openLeads(leads, localDate()), [leads])
  const shown = showAll ? open : open.slice(0, LEADS_PREVIEW)

  const add = async (lead: JobLead) => {
    const id = await addJob(leadToJob(lead))
    if (!id) return
    showToast('Put on the board as saved.')
    void decide(lead, 'added', id)
  }

  if (!feed) return null
  return (
    <section className="leads" aria-labelledby="leads-heading">
      {open.length > 0 && (
        <>
          <div className="section-head">
            <h2 id="leads-heading">From your job search</h2>
            <span className="muted small">
              {open.length} {open.length === 1 ? 'role' : 'roles'} to look at
            </span>
          </div>
          <ul className="lead-list">
            {shown.map((lead) => (
              <LeadCard key={lead.id} lead={lead} onAdd={() => void add(lead)} onDismiss={() => void decide(lead, 'dismissed')} />
            ))}
          </ul>
          {open.length > LEADS_PREVIEW && (
            <button type="button" className="ghost small" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show fewer' : `Show all ${open.length}`}
            </button>
          )}
        </>
      )}
      {open.length === 0 && <h2 id="leads-heading" className="sr-only">From your job search</h2>}
      <Connect feed={feed} onChange={(connected) => setFeed({ connected, lastUsed: null })} />
    </section>
  )
}
