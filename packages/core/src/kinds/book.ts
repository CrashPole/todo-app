import { z } from 'zod'
import { defineKind } from './types.ts'

/** What a Shelf entry is: something to read, or to listen to. */
export const BOOK_FORMATS = ['book', 'podcast', 'audiobook'] as const
export type BookFormat = (typeof BOOK_FORMATS)[number]

export const book = defineKind({
  id: 'book',
  label: 'Book',
  plural: 'Shelf',
  icon: 'shelf',
  // want: on the list; reading: under way (or listening); done: finished.
  statuses: ['want', 'reading', 'done'],
  doneStatuses: ['done'],
  scope: 'reading',
  data: z.object({
    format: z.enum(BOOK_FORMATS).nullable().describe('Book, podcast (the show) or audiobook'),
    author: z.string().nullable().describe('Author of the book, or host of the podcast, as given'),
    url: z.string().nullable().describe('Link to the book or show, exactly as given'),
  }),
  aiHint:
    'A whole book, audiobook or podcast show the user wants to read or listen to, is reading, ' +
    'or has finished ("read Atomic Habits", "try the Huberman Lab podcast", "finished Dune"). ' +
    'Not a single article, video or podcast episode link: those are articles. Title it with ' +
    'the title only, as given, without the author. Set `book_format` to book, podcast or ' +
    'audiobook, and put the author or host in `book_author`. Mark it done only when the user ' +
    'says they finished it. File it under a reading category if one fits, otherwise leave ' +
    'its category "".',
})
