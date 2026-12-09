import { z } from 'zod'
import { KINDS } from './kinds/index.ts'
import type { KindDefinition } from './kinds/types.ts'

/**
 * The contract between a brain dump and the AI sorter (`process-capture`).
 * The sorter must return exactly this shape; it is sent to Claude as a structured
 * output schema, so the response is guaranteed to parse.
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

const itemSchemaFor = (kind: KindDefinition) =>
  z.object({ ...itemFields, kind: z.literal(kind.id), data: kind.data }).describe(kind.aiHint)

const itemSchemas = KINDS.map((k) => itemSchemaFor(k))

export const sorterItemSchema = z.discriminatedUnion(
  'kind',
  itemSchemas as unknown as [ReturnType<typeof itemSchemaFor>, ...ReturnType<typeof itemSchemaFor>[]],
)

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
})

export type SorterItem = z.infer<typeof sorterItemSchema>
export type SorterOutput = z.infer<typeof sorterOutputSchema>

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

/** JSON Schema for `output_config.format` on the Claude Messages API. */
export function sorterJsonSchema(): Json {
  const raw = z.toJSONSchema(sorterOutputSchema, { target: 'draft-2020-12', io: 'output' })
  return sanitize(raw) as Json
}
