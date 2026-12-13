import { describe, expect, it } from 'vitest'
import { feedMessage, fitText, leadToJob, openLeads, readLead, type JobLead } from '../src/lib/jobLeads.ts'

const lead = (id: string, extra: Partial<JobLead> = {}): JobLead => ({
  id,
  title: `Role ${id}`,
  organisation: 'Example Org',
  location: 'Brussels',
  deadline: null,
  link: null,
  fit: null,
  reason: null,
  status: null,
  found_on: null,
  notes: null,
  decision: 'new',
  item_id: null,
  ...extra,
})

describe('roles from the job search', () => {
  it('read a database row, with the fit as a number and odd links dropped', () => {
    const row = readLead({ id: 'x', title: 'Analyst', organisation: '', fit: '7.5', link: 'javascript:alert(1)', decision: 'weird', deadline: '2027-01-04' })
    expect(row).toMatchObject({ id: 'x', title: 'Analyst', organisation: null, fit: 7.5, link: null, decision: 'new', deadline: '2027-01-04' })
    expect(readLead({ id: 'y', title: 'A', fit: null }).fit).toBeNull()
  })

  it('show the undecided ones still open, best fit first, then the nearest deadline', () => {
    const today = '2026-12-13'
    const list = [
      lead('low', { fit: 3 }),
      lead('soon', { fit: 8, deadline: '2026-12-20' }),
      lead('later', { fit: 8, deadline: '2027-02-01' }),
      lead('closed', { fit: 9, deadline: '2026-12-01' }),
      lead('passed', { fit: 10, decision: 'dismissed' }),
      lead('none'),
    ]
    expect(openLeads(list, today).map((l) => l.id)).toEqual(['soon', 'later', 'low', 'none'])
  })

  it('become a saved job titled "Role at Organisation", due on the deadline', () => {
    expect(leadToJob(lead('a', { deadline: '2027-01-04', link: 'https://example.org/1' }))).toEqual({
      title: 'Role a at Example Org',
      dueOn: '2027-01-04',
      data: { url: 'https://example.org/1', company: 'Example Org', role: 'Role a', location: 'Brussels', salary: null },
    })
    expect(leadToJob(lead('b', { organisation: null })).title).toBe('Role b')
  })

  it('show the fit out of 10 or as a percentage', () => {
    expect(fitText(8)).toBe('8/10')
    expect(fitText(7.25)).toBe('7.3/10')
    expect(fitText(72)).toBe('72%')
    expect(fitText(null)).toBeNull()
  })

  it('tell the job search where to send its roles, with the key in it once', () => {
    const msg = feedMessage('kjf_' + 'a'.repeat(64))
    expect(msg).toContain('/rest/v1/rpc/job_feed_import')
    expect(msg.match(/kjf_a{64}/g)).toHaveLength(1)
    expect(msg).toContain('"p_roles"')
  })
})
