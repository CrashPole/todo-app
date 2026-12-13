import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTRACT_PATH, renderContract } from '../scripts/gen-schema.ts'
import {
  DEFAULT_CATEGORIES,
  fromWire,
  getKind,
  isDoneStatus,
  KIND_IDS,
  KINDS,
  sorterJsonSchema,
  sorterDataFields,
  sorterOutputSchema,
  sorterWireOutputSchema,
  wireDataKey,
} from '../src/index.ts'

type Json = { [key: string]: unknown }

function walk(node: unknown, visit: (n: Json, path: string) => void, path = '$') {
  if (Array.isArray(node)) node.forEach((child, i) => walk(child, visit, `${path}[${i}]`))
  else if (node && typeof node === 'object') {
    visit(node as Json, path)
    for (const [key, child] of Object.entries(node as Json)) walk(child, visit, `${path}.${key}`)
  }
}

describe('kind registry', () => {
  it('has unique ids and sensible statuses', () => {
    expect(new Set(KIND_IDS).size).toBe(KINDS.length)
    for (const kind of KINDS) {
      expect(kind.statuses.length).toBeGreaterThan(0)
      for (const done of kind.doneStatuses) expect(kind.statuses).toContain(done)
      expect(kind.statuses[0]).not.toBe(kind.doneStatuses[0])
      expect(kind.aiHint.length).toBeGreaterThan(20)
    }
  })

  it('has a quote kind filed under reading, with a favourite set only in the app', () => {
    const quote = getKind('quote')
    expect(quote?.scope).toBe('reading')
    expect(quote?.statuses).toEqual(['saved', 'archived'])
    expect(isDoneStatus('quote', 'archived')).toBe(true)
    expect(isDoneStatus('quote', 'saved')).toBe(false)
    expect(Object.keys(quote!.data.shape)).toEqual(['author', 'source', 'url', 'favourite'])
    expect(sorterDataFields(quote!)).toEqual(['author', 'source', 'url'])
    expect(quote!.aiHint).toMatch(/exact words/)
    expect(quote!.aiHint).toMatch(/never paraphrase/)
    expect(quote!.data.parse({ author: 'Seneca', source: null, url: null, favourite: true }).favourite).toBe(true)
    expect(() => quote!.data.parse({ author: null, source: null, url: null })).not.toThrow()
  })

  it('has a book kind for the Shelf: books, podcasts and audiobooks, want, reading, done', () => {
    const book = getKind('book')
    expect(book?.scope).toBe('reading')
    expect(book?.plural).toBe('Shelf')
    expect(book?.statuses).toEqual(['want', 'reading', 'done'])
    expect(isDoneStatus('book', 'done')).toBe(true)
    expect(isDoneStatus('book', 'reading')).toBe(false)
    expect(Object.keys(book!.data.shape)).toEqual(['format', 'author', 'url'])
    expect(sorterDataFields(book!)).toEqual(['format', 'author', 'url'])
    expect(book!.data.parse({ format: 'podcast', author: 'Tim Ferriss', url: null }).format).toBe('podcast')
    expect(() => book!.data.parse({ format: 'film', author: null, url: null })).toThrow()
    expect(() => book!.data.parse({ format: null, author: null, url: null })).not.toThrow()
    expect(book!.aiHint).toMatch(/podcast episode/)
    expect(getKind('article')!.aiHint).toMatch(/podcast show is a book/)
  })

  it('looks kinds up and knows finished statuses', () => {
    expect(getKind('job')?.label).toBe('Job')
    expect(getKind('nope')).toBeUndefined()
    expect(isDoneStatus('task', 'done')).toBe(true)
    expect(isDoneStatus('task', 'open')).toBe(false)
    expect(isDoneStatus('job', 'interview')).toBe(false)
  })

  it('starts with the six agreed life categories', () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.name)).toEqual([
      'Work',
      'Business ideas',
      'Academia',
      'Personal errands',
      'For Aysegul',
      'For others',
    ])
  })
})

describe('sorter output schema', () => {
  const schema = sorterJsonSchema()

  it('only uses keywords Claude structured outputs support', () => {
    const allowed = new Set([
      'type', 'properties', 'required', 'items', 'enum', 'const', 'anyOf', 'allOf',
      '$ref', '$defs', 'description', 'format', 'additionalProperties',
    ])
    walk(schema, (node, path) => {
      // Skip the maps whose keys are property names, not keywords.
      if (path.endsWith('.properties') || path.endsWith('.$defs')) return
      for (const key of Object.keys(node)) expect(allowed, `${path}.${key}`).toContain(key)
      if ('type' in node) expect(typeof node.type, `${path}.type`).toBe('string')
    })
  })

  it('closes every object and requires all its fields', () => {
    walk(schema, (node, path) => {
      if (node.type !== 'object') return
      expect(node.additionalProperties, path).toBe(false)
      expect(node.required, path).toEqual(Object.keys(node.properties as Json))
    })
  })

  it('has no union-typed parameters at all (structured outputs allow at most 16)', () => {
    let unions = 0
    walk(schema, (node, path) => {
      if (path.endsWith('.properties') || path.endsWith('.$defs')) return
      if ('anyOf' in node || 'oneOf' in node || Array.isArray(node.type)) unions++
    })
    expect(unions).toBe(0)
    // Nothing on the wire is nullable, so no description should ask for null.
    expect(JSON.stringify(schema)).not.toMatch(/\bnull\b/)
  })

  it('names every kind in an enum and gives each data field its own prefixed key', () => {
    const item = ((schema.properties as Json).items as Json).items as Json
    const props = item.properties as Json
    expect((props.kind as Json).enum).toEqual(KIND_IDS)
    const dataKeys = Object.keys((props.data as Json).properties as Json)
    const expected = KINDS.flatMap((k) => sorterDataFields(k).map((f) => wireDataKey(k.id, f)))
    expect(dataKeys).toEqual(expected)
    expect(dataKeys).toContain('task_effort')
    expect(dataKeys).toContain('job_company')
    expect(dataKeys).toContain('quote_author')
    // App-only fields never reach the sorter.
    expect(dataKeys).not.toContain('quote_favourite')
    // Nullable enums gain "" as their "none" value.
    expect(((props.data as Json).properties as Json).task_effort).toMatchObject({
      type: 'string',
      enum: ['quick', 'medium', 'big', ''],
    })
  })

  it('parses a realistic sorter result and rejects a wrong one', () => {
    const good = {
      summary: 'You planned your week and had an idea for a newsletter.',
      items: [
        {
          ref: 'n1', kind: 'task', title: 'Book dentist for Aysegul', body: null,
          category: 'For Aysegul', due_on: '2026-12-15', person: 'Aysegul', priority: 'normal',
          data: { effort: 'quick', recurring: null, url: null },
        },
        {
          ref: 'n2', kind: 'job', title: 'Data analyst at Acme', body: null, category: 'Work',
          due_on: null, person: null, priority: 'high',
          data: { url: 'https://example.com/job', company: 'Acme', role: 'Data analyst', location: 'remote', salary: null },
        },
      ],
      links: [{ from: 'n1', to: 'n2', reason: 'Both need doing before the holidays' }],
      new_categories: [],
    }
    expect(sorterOutputSchema.parse(good).items).toHaveLength(2)

    const wrongData = structuredClone(good)
    ;(wrongData.items[1] as Json).kind = 'task' // job fields don't fit a task
    expect(() => sorterOutputSchema.parse(wrongData)).toThrow()

    const badDate = structuredClone(good)
    badDate.items[0].due_on = 'next Tuesday'
    expect(() => sorterOutputSchema.parse(badDate)).toThrow()
  })
})

describe('wire format', () => {
  const blankData = () =>
    Object.fromEntries(
      KINDS.flatMap((k) => sorterDataFields(k).map((f) => [wireDataKey(k.id, f), ''])),
    )
  const wireItem = (fields: Record<string, unknown>, data: Record<string, string> = {}) => ({
    ref: 'n1', kind: 'task', title: 'Untitled', body: '', category: 'Work', due_on: '',
    person: '', priority: 'normal', done: false, data: { ...blankData(), ...data }, ...fields,
  })
  const wire = (items: unknown[]) =>
    sorterWireOutputSchema.parse({ summary: 'You dumped.', items, links: [], new_categories: [] })

  it('turns "" into null and keeps only the item kind data fields', () => {
    const out = fromWire(
      wire([
        wireItem(
          { title: 'Book dentist for Aysegul', category: 'For Aysegul', due_on: '2026-12-15', person: 'Aysegul' },
          { task_effort: 'quick', job_company: 'leaked from another kind' },
        ),
        wireItem(
          { ref: 'n2', kind: 'job', title: 'Data analyst at Acme', priority: 'high' },
          { job_url: 'https://example.com/job', job_company: 'Acme', job_role: 'Data analyst', job_location: 'remote', task_effort: 'big' },
        ),
        wireItem({ ref: 'n3', kind: 'note', title: 'Focus time works', body: '  ' }),
        wireItem(
          { ref: 'n4', kind: 'quote', title: 'The obstacle is the way', category: '' },
          { quote_author: 'Marcus Aurelius', quote_source: 'Meditations' },
        ),
      ]),
    )
    expect(out.items).toEqual([
      {
        ref: 'n1', kind: 'task', title: 'Book dentist for Aysegul', body: null, category: 'For Aysegul',
        due_on: '2026-12-15', person: 'Aysegul', priority: 'normal', done: false,
        data: { effort: 'quick', recurring: null, url: null },
      },
      {
        ref: 'n2', kind: 'job', title: 'Data analyst at Acme', body: null, category: 'Work',
        due_on: null, person: null, priority: 'high', done: false,
        data: { url: 'https://example.com/job', company: 'Acme', role: 'Data analyst', location: 'remote', salary: null },
      },
      {
        ref: 'n3', kind: 'note', title: 'Focus time works', body: null, category: 'Work',
        due_on: null, person: null, priority: 'normal', done: false, data: {},
      },
      {
        ref: 'n4', kind: 'quote', title: 'The obstacle is the way', body: null, category: '',
        due_on: null, person: null, priority: 'normal', done: false,
        data: { author: 'Marcus Aurelius', source: 'Meditations', url: null },
      },
    ])
  })

  it('round-trips every kind through the wire format', () => {
    for (const kind of KINDS) {
      const fields = sorterDataFields(kind)
      const data = Object.fromEntries(fields.map((f) => [wireDataKey(kind.id, f), '']))
      const out = fromWire(wire([wireItem({ kind: kind.id, title: `A ${kind.id}` }, data)]))
      expect(out.items[0].kind).toBe(kind.id)
      expect(Object.keys(out.items[0].data)).toEqual(fields)
      expect(Object.values(out.items[0].data).every((v) => v === null)).toBe(true)
      expect(() => sorterOutputSchema.parse(out)).not.toThrow()
    }
  })

  it('drops a due date that is not a real day', () => {
    const out = fromWire(
      wire([
        wireItem({ due_on: '2026-02-30' }),
        wireItem({ ref: 'n2', due_on: 'next Tuesday' }),
        wireItem({ ref: 'n3', due_on: '2028-02-29' }),
      ]),
    )
    expect(out.items.map((i) => i.due_on)).toEqual([null, null, '2028-02-29'])
  })

  it('keeps the done flag for items ticked off in a pasted list', () => {
    const out = fromWire(wire([wireItem({ title: 'Pay electricity bill', done: true }), wireItem({ ref: 'n2' })]))
    expect(out.items.map((i) => i.done)).toEqual([true, false])
    // The wire format always carries it, so the sorter has to decide for every item.
    const item = ((sorterJsonSchema().properties as Json).items as Json).items as Json
    expect((item.properties as Json).done).toMatchObject({ type: 'boolean' })
    expect(item.required).toContain('done')
  })

  it('passes summary, links and new categories through unchanged', () => {
    const out = fromWire(
      sorterWireOutputSchema.parse({
        summary: 'You planned your week.',
        items: [wireItem({}), wireItem({ ref: 'n2', kind: 'idea', title: 'Newsletter' })],
        links: [{ from: 'n1', to: 'n2', reason: 'Same topic' }],
        new_categories: [{ name: 'Running', scope: 'life', reason: 'Training for a 10k' }],
      }),
    )
    expect(out.summary).toBe('You planned your week.')
    expect(out.links).toEqual([{ from: 'n1', to: 'n2', reason: 'Same topic' }])
    expect(out.new_categories).toEqual([{ name: 'Running', scope: 'life', reason: 'Training for a 10k' }])
  })
})

describe('generated contract for the Edge Functions', () => {
  it('is up to date (run `npm run gen:schema` if this fails)', () => {
    expect(readFileSync(CONTRACT_PATH, 'utf8')).toBe(renderContract())
  })
})
