import { z } from 'zod'
import { getKind, KIND_IDS, KINDS } from './kinds/index.ts'
import type { KindDefinition } from './kinds/types.ts'

/**
 * The contract between a brain dump and the AI sorter (`process-capture`).
 *
 * Two shapes:
 * - `sorterOutputSchema` / `SorterOutput`: what the rest of Kuteos works with. One item
 *   shape per kind, nullable fields, `data` holding only that kind's fields.
 * - `sorterWireOutputSchema`: what Claude is asked to return. It is flat and has no unions
 *   at all, because structured outputs limit how many union-typed (nullable or anyOf)
 *   parameters a schema may have. Text fields use "" for "none", and every kind's data
 *   fields sit side by side as `<kind>_<field>`. `fromWire()` turns it into a SorterOutput.
 */

const itemFields = {
  ref: z
    .string()
    .describe('Temporary id for this new item: "n1", "n2", ... Used by `links`.'),
  title: z
    .string()
    .describe("Short and clear, in the user's own words where possible (aim for under 12 words)."),
  body: z
    .string()
    .nullable()
    .describe('Extra detail from the dump worth keeping; null if the title says it all.'),
  category: z
    .string()
    .describe(
      'Exact name of one of the user\'s categories, or a new name that is also listed in `new_categories`.',
    ),
  due_on: z.iso.date().nullable().describe('YYYY-MM-DD, only if the dump implies a date.'),
  person: z
    .string()
    .nullable()
    .describe('Who it is for or with, e.g. "Aysegul"; null if nobody in particular.'),
  priority: z.enum(['low', 'normal', 'high']),
}

/** Pasted to-do lists from other apps keep their ticked items; those are imported as finished. */
const doneDescription =
  'True only when the dump marks this item as already finished, such as a ticked box ("[x]", "☑", "✓") or "done" in a pasted list. The item is saved as finished. False otherwise.'

const itemSchemaFor = (kind: KindDefinition) =>
  z
    .object({
      ...itemFields,
      done: z.boolean().default(false).describe(doneDescription),
      kind: z.literal(kind.id),
      data: kind.data,
    })
    .describe(kind.aiHint)

const itemSchemas = KINDS.map((k) => itemSchemaFor(k))

export const sorterItemSchema = z.discriminatedUnion(
  'kind',
  itemSchemas as unknown as [ReturnType<typeof itemSchemaFor>, ...ReturnType<typeof itemSchemaFor>[]],
)

/** One line of a workout the user logged in a dump: "squats 3x5 at 80" is 3 sets of 5 reps at 80 kg. */
export const sorterGymSetSchema = z.object({
  exercise: z
    .string()
    .describe(
      "The exercise. When it is one in the user's gym routine (listed in the context), use that name exactly; otherwise a short plain name such as \"Squat\" or \"Pull-up\".",
    ),
  sets: z
    .number()
    .int()
    .describe('How many sets were done with these reps and this weight: 3 for "3x5" or "three sets of five", 1 for a single set.'),
  reps: z.number().int().describe('Reps in each of those sets.'),
  weight_kg: z
    .number()
    .describe('Weight in kilograms (1 lb = 0.4536 kg); 0 for bodyweight, or when no weight is said.'),
  done_on: z.string().describe('YYYY-MM-DD when the dump says it was another day ("yesterday"); "" for today.'),
})

export const sorterOutputSchema = z.object({
  summary: z
    .string()
    .describe('Two or three sentences on what this dump was about, written to the user ("You ...").'),
  items: z.array(sorterItemSchema).describe('Everything worth keeping from the dump, one entry per item.'),
  links: z
    .array(
      z.object({
        from: z.string().describe('`ref` of a new item, or the id of an existing item.'),
        to: z.string().describe('`ref` of a new item, or the id of an existing item.'),
        reason: z.string().describe('One short line on how they connect.'),
      }),
    )
    .describe('Meaningful connections between ideas or tasks, new or existing. Leave empty if none.'),
  new_categories: z
    .array(
      z.object({
        name: z.string(),
        scope: z.enum(['life', 'reading']),
        reason: z.string().describe('Why the existing categories do not fit.'),
      }),
    )
    .describe(
      'Only when a theme clearly does not fit any existing category. The user approves these first.',
    ),
  gym_sets: z
    .array(sorterGymSetSchema)
    .default([])
    .describe(
      'Sets the user says they did in a workout (exercise, sets, reps, weight), logged on their Gym page. A workout logged here is not also an item. Leave empty if none.',
    ),
})

export type SorterItem = z.infer<typeof sorterItemSchema>
export type SorterOutput = z.infer<typeof sorterOutputSchema>

// ---------------------------------------------------------------------------
// Wire format: what Claude returns. No nullable fields and no anyOf, so adding kinds or
// fields never runs into the structured-output limit on union-typed parameters.
// ---------------------------------------------------------------------------

/** Key of a kind's data field in the wire format, e.g. "task_effort". */
export const wireDataKey = (kindId: string, field: string) => `${kindId}_${field}`

const unwrap = (schema: z.ZodType): z.ZodType => {
  let inner = schema
  while (inner instanceof z.ZodNullable || inner instanceof z.ZodOptional) inner = inner.unwrap() as z.ZodType
  return inner
}

/**
 * The data fields the sorter fills for a kind. Boolean fields (such as a quote's
 * `favourite`) are set in the app only, so they are left out of the wire format.
 */
export function sorterDataFields(kind: KindDefinition): string[] {
  return Object.entries(kind.data.shape)
    .filter(([, schema]) => !(unwrap(schema as z.ZodType) instanceof z.ZodBoolean))
    .map(([field]) => field)
}

function wireDataField(kind: KindDefinition, field: string, schema: z.ZodType): z.ZodType {
  const inner = unwrap(schema)
  // The kind's own description talks about null; on the wire, "" means none.
  const what = (schema.description ?? inner.description ?? field.replace(/_/g, ' '))
    .replace(/\.$/, '')
    .replace(/\bnull\b/g, '""')
  const description = `Only for ${kind.id} items: ${what}. "" for other kinds, or when not known.`
  if (inner instanceof z.ZodString) return z.string().describe(description)
  if (inner instanceof z.ZodEnum) {
    const values = [...(inner.options as string[]), '']
    return z.enum(values as [string, ...string[]]).describe(description)
  }
  throw new Error(
    `Kind "${kind.id}", data field "${field}": the sorter's wire format supports only text and enum fields.`,
  )
}

const wireDataShape = Object.fromEntries(
  KINDS.flatMap((kind) =>
    sorterDataFields(kind).map((field) => [
      wireDataKey(kind.id, field),
      wireDataField(kind, field, (kind.data.shape as Record<string, z.ZodType>)[field]),
    ]),
  ),
)

export const sorterWireItemSchema = z.object({
  ref: itemFields.ref,
  kind: z
    .enum(KIND_IDS)
    .describe(`What this item is. ${KINDS.map((k) => `"${k.id}": ${k.aiHint}`).join(' ')}`),
  title: itemFields.title,
  body: z
    .string()
    .describe('Extra detail from the dump worth keeping; "" if the title says it all.'),
  category: itemFields.category,
  due_on: z
    .string()
    .describe('YYYY-MM-DD, only if the dump implies a date; "" otherwise.'),
  person: z
    .string()
    .describe('Who it is for or with, e.g. "Aysegul"; "" if nobody in particular.'),
  priority: itemFields.priority,
  done: z.boolean().describe(doneDescription),
  data: z
    .object(wireDataShape)
    .describe(
      "Fields for particular kinds. Fill only the ones that start with this item's kind " +
        '(for example `task_effort` for a task) and leave every other one "".',
    ),
})

export const sorterWireOutputSchema = sorterOutputSchema.extend({
  items: z.array(sorterWireItemSchema).describe('Everything worth keeping from the dump, one entry per item.'),
})

export type SorterWireItem = z.infer<typeof sorterWireItemSchema>
export type SorterWireOutput = z.infer<typeof sorterWireOutputSchema>

/** "" (or only spaces) means none. */
const noneToNull = (value: string | undefined): string | null => {
  const text = (value ?? '').trim()
  return text ? text : null
}

/** A real calendar date in YYYY-MM-DD form, or null. */
const calendarDate = (value: string | null): string | null => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null
}

/**
 * Turns Claude's wire-format answer into a SorterOutput: "" becomes null, a date that isn't
 * a real day is dropped, and each item keeps only its own kind's data fields (the ones the
 * sorter fills: app-only fields are left out).
 */
export function fromWire(wire: SorterWireOutput): SorterOutput {
  return sorterOutputSchema.parse({
    summary: wire.summary,
    items: wire.items.map((item) => {
      const kind = getKind(item.kind)
      if (!kind) throw new Error(`Unknown kind "${item.kind}"`)
      const wireData = item.data as Record<string, string | undefined>
      return {
        ref: item.ref,
        kind: item.kind,
        title: item.title.trim(),
        body: noneToNull(item.body),
        category: item.category.trim(),
        due_on: calendarDate(noneToNull(item.due_on)),
        person: noneToNull(item.person),
        priority: item.priority,
        done: item.done,
        data: Object.fromEntries(
          sorterDataFields(kind).map((field) => [field, noneToNull(wireData[wireDataKey(kind.id, field)])]),
        ),
      }
    }),
    links: wire.links,
    new_categories: wire.new_categories,
    gym_sets: wire.gym_sets,
  })
}

// Keywords Claude's structured outputs accept. Everything else is removed; zod still
// validates the dropped constraints (e.g. the date pattern) when the result is parsed.
const KEEP_KEYS = new Set([
  'type',
  'properties',
  'required',
  'items',
  'enum',
  'const',
  'anyOf',
  'allOf',
  '$ref',
  '$defs',
  'description',
  'format',
  'additionalProperties',
])
const SUPPORTED_FORMATS = new Set([
  'date-time',
  'time',
  'date',
  'duration',
  'email',
  'hostname',
  'uri',
  'ipv4',
  'ipv6',
  'uuid',
])

type Json = { [key: string]: unknown }

function sanitize(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sanitize)
  if (!node || typeof node !== 'object') return node
  const input = node as Json
  const out: Json = {}
  for (const [key, value] of Object.entries(input)) {
    if (key === 'oneOf') {
      out.anyOf = sanitize(value)
      continue
    }
    if (!KEEP_KEYS.has(key)) continue
    if (key === 'format' && !SUPPORTED_FORMATS.has(String(value))) continue
    if (key === 'properties' || key === '$defs') {
      out[key] = Object.fromEntries(
        Object.entries(value as Json).map(([name, child]) => [name, sanitize(child)]),
      )
      continue
    }
    out[key] = sanitize(value)
  }
  // `type: ["string", "null"]` becomes `anyOf: [{type: "string"}, {type: "null"}]`, the
  // nullable form documented for structured outputs.
  if (Array.isArray(out.type)) {
    const variants = (out.type as string[]).map((type) => ({ type }))
    delete out.type
    out.anyOf = variants
  }
  if (out.type === 'object') {
    const props = (out.properties ?? {}) as Json
    out.properties = props
    out.required = Object.keys(props)
    out.additionalProperties = false
  }
  return out
}

/** JSON Schema for `output_config.format` on the Claude Messages API (the wire format). */
export function sorterJsonSchema(): Json {
  const raw = z.toJSONSchema(sorterWireOutputSchema, { target: 'draft-2020-12', io: 'output' })
  return sanitize(raw) as Json
}
