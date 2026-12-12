import { z } from 'zod'
import { defineKind } from './types.ts'

export const article = defineKind({
  id: 'article',
  label: 'Article',
  plural: 'Reading',
  icon: 'book',
  statuses: ['unread', 'read', 'archived'],
  doneStatuses: ['read', 'archived'],
  scope: 'reading',
  data: z.object({
    url: z.string().nullable().describe('Link to the piece, exactly as given'),
    site: z.string().nullable().describe('Publication or platform, e.g. "Substack", "Instagram"'),
    author: z.string().nullable(),
  }),
  aiHint:
    'Something to read, watch or listen to: a Substack post, article, Instagram or Facebook ' +
    'post, video, podcast episode. A whole book, audiobook or podcast show is a book instead. ' +
    'File it under a reading category (scope "reading"), and put a ' +
    'one or two sentence summary of what it is about in the body when the content is known.',
})
