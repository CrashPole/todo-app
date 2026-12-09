import { z } from 'zod'
import { defineKind } from './types.ts'

export const job = defineKind({
  id: 'job',
  label: 'Job',
  plural: 'Jobs',
  icon: 'briefcase',
  // The status is the application stage shown on the Jobs board.
  statuses: ['saved', 'applying', 'applied', 'interview', 'offer', 'closed'],
  doneStatuses: ['closed'],
  scope: 'life',
  data: z.object({
    url: z.string().nullable().describe('Link to the posting, exactly as given'),
    company: z.string().nullable(),
    role: z.string().nullable(),
    location: z.string().nullable().describe('City, country, or "remote"'),
    salary: z.string().nullable().describe('As written in the posting'),
  }),
  aiHint:
    'A job posting or role the user might apply to. Use the application deadline as `due_on`. ' +
    'Title it "Role at Company". File it under the Work category unless the user says otherwise.',
})
