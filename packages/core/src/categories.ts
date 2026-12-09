export type CategoryScope = 'life' | 'reading'

export interface DefaultCategory {
  name: string
  scope: CategoryScope
  colour: string
  icon: string
  /** Tells the sorter what belongs here. */
  hint: string
}

/**
 * Categories every user starts with. The sorter may suggest more; a suggested
 * category only becomes active after the user approves it.
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  {
    name: 'Work',
    scope: 'life',
    colour: '#5B7FD6',
    icon: 'briefcase',
    hint: 'The day job, colleagues, work admin, and jobs to apply for.',
  },
  {
    name: 'Business ideas',
    scope: 'life',
    colour: '#D68A3C',
    icon: 'rocket',
    hint: 'Side projects, startup and product ideas, things to build or sell.',
  },
  {
    name: 'Academia',
    scope: 'life',
    colour: '#8E6CC9',
    icon: 'cap',
    hint: 'Research, papers, courses, supervisors, conferences, academic admin.',
  },
  {
    name: 'Personal errands',
    scope: 'life',
    colour: '#4FA37A',
    icon: 'bag',
    hint: "The user's own errands, home, health, money, appointments, admin.",
  },
  {
    name: 'For Aysegul',
    scope: 'life',
    colour: '#D65B8A',
    icon: 'heart',
    hint: 'Anything the user is doing for, or with, Aysegul.',
  },
  {
    name: 'For others',
    scope: 'life',
    colour: '#6C9CA8',
    icon: 'people',
    hint: 'Errands and favours for other people (family, friends, colleagues). Set `person`.',
  },
]
