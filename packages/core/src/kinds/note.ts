import { z } from 'zod'
import { defineKind } from './types.ts'

export const note = defineKind({
  id: 'note',
  label: 'Note',
  plural: 'Notes',
  icon: 'note',
  statuses: ['open', 'archived'],
  doneStatuses: ['archived'],
  scope: 'life',
  data: z.object({}),
  aiHint:
    'A thought, reflection, fact or piece of information worth keeping that is neither an ' +
    'action nor an idea to develop (e.g. "Aysegul prefers the Tuesday slot", a feeling about work).',
})
