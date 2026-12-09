import { z } from 'zod'
import { defineKind } from './types.ts'

export const idea = defineKind({
  id: 'idea',
  label: 'Idea',
  plural: 'Ideas',
  icon: 'spark',
  statuses: ['new', 'exploring', 'parked', 'done'],
  doneStatuses: ['done'],
  scope: 'life',
  data: z.object({
    next_step: z
      .string()
      .nullable()
      .describe('The smallest concrete next step, if the dump suggests one'),
  }),
  aiHint:
    'A project, business or research idea, a "what if", something to explore rather than a ' +
    'clear action. Keep the user\'s own wording in the body; ideas often link to other ideas.',
})
