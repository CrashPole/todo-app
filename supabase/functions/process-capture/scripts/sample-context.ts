import { CONTRACT } from '../contract.ts'
import type { PromptContext } from '../prompt.ts'
import type { CategoryRow, ContextItem, ItemEventRow } from '../types.ts'

/**
 * A made-up user for reviewing the sorter on samples/*.txt: the default categories, a few
 * corrections and a few open items the samples can link to. Nothing here is real.
 */

export const SAMPLE_NOW = new Date('2026-12-09T08:30:00.000Z')
export const SAMPLE_TIME_ZONE = 'Europe/London'

export const SAMPLE_CATEGORIES: CategoryRow[] = CONTRACT.defaultCategories.map((c, i) => ({
  id: `00000000-0000-4000-8000-0000000000a${i}`,
  name: c.name,
  scope: c.scope,
  status: 'active',
  sort: i,
  colour: c.colour,
  icon: c.icon,
}))

const categoryId = (name: string) => SAMPLE_CATEGORIES.find((c) => c.name === name)!.id
// The web app logs category moves as { id, name }.
const logged = (name: string) => ({ id: categoryId(name), name })

export const SAMPLE_CORRECTIONS: ItemEventRow[] = [
  {
    item_title: 'Pick up dry cleaning for both of us',
    field: 'category_id',
    old_value: logged('Personal errands'),
    new_value: logged('For Aysegul'),
    created_at: '2026-12-08T19:02:00Z',
  },
  {
    item_title: 'Learn Rust',
    field: 'kind',
    old_value: 'task',
    new_value: 'idea',
    created_at: '2026-12-07T21:40:00Z',
  },
  {
    item_title: 'Climbing session with Deniz',
    field: 'category_id',
    old_value: logged('For others'),
    new_value: logged('Personal errands'),
    created_at: '2026-12-06T12:15:00Z',
  },
]

export const SAMPLE_ITEMS: ContextItem[] = [
  {
    id: '6f1c2a40-0000-4000-8000-000000000001',
    kind: 'task',
    title: 'Send Q4 numbers to Hannah',
    category_id: categoryId('Work'),
  },
  {
    id: '6f1c2a40-0000-4000-8000-000000000002',
    kind: 'idea',
    title: 'Weekly newsletter explaining research papers in plain English',
    category_id: categoryId('Business ideas'),
  },
  {
    id: '6f1c2a40-0000-4000-8000-000000000003',
    kind: 'task',
    title: 'Run the ablation without pretraining for reviewer 2',
    category_id: categoryId('Academia'),
  },
  {
    id: '6f1c2a40-0000-4000-8000-000000000004',
    kind: 'task',
    title: 'Book anniversary dinner',
    category_id: categoryId('For Aysegul'),
  },
  {
    id: '6f1c2a40-0000-4000-8000-000000000005',
    kind: 'task',
    title: 'Renew passport before March',
    category_id: categoryId('Personal errands'),
  },
]

export function sampleContext(text: string, now = SAMPLE_NOW): PromptContext {
  return {
    dumpedAt: now,
    timeZone: SAMPLE_TIME_ZONE,
    categories: SAMPLE_CATEGORIES,
    corrections: SAMPLE_CORRECTIONS,
    existingItems: SAMPLE_ITEMS,
    dump: { source: 'text', text, url: null },
  }
}

export interface Sample {
  name: string
  text: string
}

export const SAMPLES_DIR = new URL('../samples/', import.meta.url)

export async function loadSamples(names?: string[]): Promise<Sample[]> {
  const files: string[] = []
  for await (const entry of Deno.readDir(SAMPLES_DIR)) {
    if (entry.isFile && entry.name.endsWith('.txt')) files.push(entry.name)
  }
  files.sort()
  const wanted = names?.length
    ? files.filter((f) => names.some((n) => f === n || f.startsWith(n) || f.replace(/\.txt$/, '') === n))
    : files
  return Promise.all(
    wanted.map(async (name) => ({ name, text: await Deno.readTextFile(new URL(name, SAMPLES_DIR)) })),
  )
}
