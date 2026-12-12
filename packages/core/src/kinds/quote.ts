import { z } from 'zod'
import { defineKind } from './types.ts'

export const quote = defineKind({
  id: 'quote',
  label: 'Quote',
  plural: 'Quotes',
  icon: 'quote',
  statuses: ['saved', 'archived'],
  doneStatuses: ['archived'],
  scope: 'reading',
  data: z.object({
    author: z.string().nullable().describe('Who said or wrote it, as given; null if not said'),
    source: z.string().nullable().describe('Book, talk, film or article it comes from, if given'),
    url: z.string().nullable().describe('Link to where it was found, exactly as given'),
    // Set in the app only: the sorter's wire format leaves boolean fields out.
    favourite: z.boolean().optional().describe('Marked as a favourite on the Quotes page'),
  }),
  aiHint:
    'A quotation: words someone said or wrote that the user wants to keep, with or without ' +
    'an author ("The obstacle is the way. Marcus Aurelius", a line in quotation marks). Keep ' +
    'the exact words, never paraphrase, shorten or correct them, and leave out the quotation ' +
    'marks and the author. A short quote (up to about 15 words) is the title, with an empty ' +
    'body. A longer one has the full exact words in the body and its first few words ' +
    'followed by "…" as the title. Put who said it in `quote_author` and the book or talk in ' +
    '`quote_source`. File it under a reading category if one fits, otherwise leave its category "".',
})
