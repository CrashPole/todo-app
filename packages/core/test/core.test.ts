import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CONTRACT_PATH, renderContract } from '../scripts/gen-schema.ts'
import {
  DEFAULT_CATEGORIES,
  getKind,
  isDoneStatus,
  KIND_IDS,
  KINDS,
  sorterJsonSchema,
  sorterOutputSchema,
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

  it('offers one item shape per kind', () => {
    const items = (schema.properties as Json).items as Json
    const variants = (items.items as Json).anyOf as Json[]
    const kinds = variants.map((v) => ((v.properties as Json).kind as Json).const)
    expect(kinds).toEqual(KIND_IDS)
  })

  it('parses a realistic sorter result and rejects a wrong one', () => {
    const good = {
      summary: 'You planned your week and had an idea for a newsletter.',
      items: [
        {
          ref: 'n1', kind: 'task', title: 'Book dentist for Aysegul', body: null,
          category: 'For Aysegul', due_on: '2026-12-15', person: 'Aysegul', priority: 'normal',
          data: { effort: 'quick', recurring: null },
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

describe('generated contract for the Edge Functions', () => {
  it('is up to date (run `npm run gen:schema` if this fails)', () => {
    expect(readFileSync(CONTRACT_PATH, 'utf8')).toBe(renderContract())
  })
})
