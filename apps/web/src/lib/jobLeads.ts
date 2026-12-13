// Roles from the owner's daily job search (a Claude routine), sent to Kuteos with a feed key
// and shown on the Jobs page. This holds the shape of a role, its order, the job it becomes
// on the board, and the message that tells the job search how to send its roles.
import type { DateOnly } from '@kuteos/core'
import { SUPABASE_ANON_KEY, SUPABASE_URL } from './supabase.ts'

export interface JobLead {
  id: string
  title: string
  organisation: string | null
  location: string | null
  deadline: DateOnly | null
  link: string | null
  fit: number | null
  reason: string | null
  status: string | null
  found_on: DateOnly | null
  notes: string | null
  decision: 'new' | 'added' | 'dismissed'
  item_id: string | null
}

export const LEAD_COLUMNS = 'id,title,organisation,location,deadline,link,fit,reason,status,found_on,notes,decision,item_id'

/** How many roles show before "Show all". */
export const LEADS_PREVIEW = 5

/** A row from the database, with fit as a number (Postgres numerics arrive as text). */
export function readLead(row: Record<string, unknown>): JobLead {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)
  const fit = row.fit === null || row.fit === undefined ? null : Number(row.fit)
  const decision = row.decision === 'added' || row.decision === 'dismissed' ? row.decision : 'new'
  return {
    id: String(row.id),
    title: String(row.title ?? ''),
    organisation: text(row.organisation),
    location: text(row.location),
    deadline: text(row.deadline),
    link: typeof row.link === 'string' && /^https?:\/\//i.test(row.link) ? row.link : null,
    fit: fit !== null && Number.isFinite(fit) ? fit : null,
    reason: text(row.reason),
    status: text(row.status),
    found_on: text(row.found_on),
    notes: text(row.notes),
    decision,
    item_id: text(row.item_id),
  }
}

/**
 * Roles still to decide on, those whose deadline has passed left out: the best fit first, then
 * the nearest deadline, then the newest found.
 */
export function openLeads(leads: readonly JobLead[], today: DateOnly): JobLead[] {
  return leads
    .filter((l) => l.decision === 'new' && (!l.deadline || l.deadline >= today))
    .sort(
      (a, b) =>
        (b.fit ?? -1) - (a.fit ?? -1) ||
        (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999') ||
        (b.found_on ?? '').localeCompare(a.found_on ?? ''),
    )
}

/** The job a role becomes on the board: "Role at Organisation", saved, due on its deadline. */
export function leadToJob(lead: JobLead) {
  return {
    title: lead.organisation ? `${lead.title} at ${lead.organisation}` : lead.title,
    dueOn: lead.deadline,
    data: { url: lead.link, company: lead.organisation, role: lead.title, location: lead.location, salary: null },
  }
}

/** The fit as words: "8/10" when it looks like a score out of 10, otherwise "72%". */
export function fitText(fit: number | null): string | null {
  if (fit === null) return null
  return fit <= 10 ? `${Math.round(fit * 10) / 10}/10` : `${Math.round(fit)}%`
}

/**
 * What to paste into the job search thread, once: where to send the roles and how. The key is
 * the only secret in it; the address and the public app key are the same for every user.
 */
export function feedMessage(key: string): string {
  const url = `${SUPABASE_URL}/rest/v1/rpc/job_feed_import`
  return [
    'Please also send the roles to my Kuteos app after every daily job run, so they show on its Jobs page.',
    'Send every role in the tracker (Kuteos skips ones it already has), as one POST with Bash:',
    '',
    `curl -sS -X POST "${url}" \\`,
    `  -H "apikey: ${SUPABASE_ANON_KEY}" \\`,
    '  -H "Content-Type: application/json" \\',
    `  --data @roles.json`,
    '',
    'where roles.json is:',
    `{"p_key": "${key}", "p_roles": [{"title": "...", "organisation": "...", "location": "...", "deadline": "YYYY-MM-DD", "link": "https://...", "fit": 8, "reason": "...", "status": "...", "found": "YYYY-MM-DD"}]}`,
    '',
    'Only title is required. Dates as YYYY-MM-DD, fit as a number. The answer says how many were saved.',
    'Keep the key in this thread only: it lets you add roles to my Kuteos Jobs page and nothing else.',
  ].join('\n')
}
