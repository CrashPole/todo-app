import { z } from 'zod'
import { defineKind } from './types.ts'

export const task = defineKind({
  id: 'task',
  label: 'Task',
  plural: 'Tasks',
  icon: 'check',
  statuses: ['open', 'done', 'dropped'],
  doneStatuses: ['done', 'dropped'],
  scope: 'life',
  data: z.object({
    effort: z
      .enum(['quick', 'medium', 'big'])
      .nullable()
      .describe('quick = under 15 minutes, big = several sittings; null if unclear'),
    recurring: z
      .enum(['daily', 'weekly', 'monthly'])
      .nullable()
      .describe('Only when the user says it repeats'),
  }),
  aiHint:
    'Something the user needs to do: work to-dos, errands, calls, emails, admin. ' +
    'Errands for someone else (e.g. Aysegul) are tasks with `person` set. ' +
    'Split a sentence that holds several actions into separate tasks.',
})
