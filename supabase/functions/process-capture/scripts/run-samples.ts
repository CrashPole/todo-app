// Runs the sorter on samples/*.txt against the real Gemini or Claude API and prints what
// it would save, for review. Nothing is written to the database.
//
//   GEMINI_API_KEY=... npm run sorter:samples                     # Gemini (default when key set)
//   npm run sorter:samples -- --provider gemini 07 09 --yes       # some samples, no question
//   npm run sorter:samples -- --provider claude --out /tmp/claude # compare against Claude
//
// Options: --provider gemini|claude, --model ID, --effort low|medium|high|xhigh|max,
// --parallel N (default 3), --out DIR (writes one JSON file per sample),
// --today YYYY-MM-DD (default 2026-12-09), --yes.

import { CONTRACT } from '../contract.ts'
import type { SortFn, SortResult } from '../pipeline.ts'
import { planSave, type SavePlan } from '../plan.ts'
import { buildSystemPrompt, buildUserMessage } from '../prompt.ts'
import {
  createSorter,
  DEFAULT_EFFORT,
  parseEffort,
  parseProvider,
  resolveSorterConfig,
  type SorterProvider,
} from '../sorter.ts'
import type { CategoryRow, ContextItem } from '../types.ts'
import { loadSamples, type Sample, SAMPLE_NOW, sampleContext } from './sample-context.ts'

// Dollars per million tokens (standard rates).
const CLAUDE_PRICE = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }
const GEMINI_PRICE = { input: 1.5, output: 7.5, cacheRead: 0.15 }

interface Options {
  yes: boolean
  provider?: SorterProvider
  model?: string
  effort?: ReturnType<typeof parseEffort>
  parallel: number
  out?: string
  now: Date
  names: string[]
}

function parseArgs(args: string[]): Options {
  const options: Options = { yes: false, parallel: 3, now: SAMPLE_NOW, names: [] }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    const value = () => {
      const next = args[++i]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      return next
    }
    if (arg === '--yes' || arg === '-y') options.yes = true
    else if (arg === '--provider') {
      const raw = value()
      options.provider = parseProvider(raw)
      if (!options.provider) throw new Error(`Unknown provider "${raw}" (use "gemini" or "claude")`)
    } else if (arg === '--model') options.model = value()
    else if (arg === '--effort') {
      const raw = value()
      options.effort = parseEffort(raw)
      if (!options.effort) throw new Error(`Unknown effort "${raw}"`)
    } else if (arg === '--parallel') options.parallel = Math.max(1, Number(value()) || 1)
    else if (arg === '--out') options.out = value()
    else if (arg === '--today') options.now = new Date(`${value()}T08:30:00Z`)
    else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}`)
    else options.names.push(arg)
  }
  return options
}

async function main() {
  const options = parseArgs(Deno.args)
  const samples = await loadSamples(options.names)
  if (samples.length === 0) throw new Error('No samples matched.')

  const config = resolveSorterConfig((name) => Deno.env.get(name), {
    provider: options.provider,
    model: options.model,
    effort: options.effort ?? DEFAULT_EFFORT,
    deadlineMs: 600_000,
    // For Claude, the SDK can also read credentials from `ant auth login`.
    allowMissingClaudeKey: true,
  })
  const providerName = config.provider === 'gemini' ? 'Gemini' : 'Claude'
  const perDump = config.provider === 'gemini' ? [0.005, 0.02] : [0.05, 0.1]

  console.log(
    `${samples.length} dump(s) to sort with ${providerName} (${config.model}) at effort "${config.effort}", ` +
      `about $${(samples.length * perDump[0]).toFixed(2)}-$${(samples.length * perDump[1]).toFixed(2)}.`,
  )
  if (!options.yes && !confirm(`Call the ${providerName} API now?`)) {
    console.log('Nothing sent.')
    return
  }

  const sort = createSorter({ ...config, contract: CONTRACT })
  const system = buildSystemPrompt(CONTRACT)
  if (options.out) await Deno.mkdir(options.out, { recursive: true })

  let total = 0
  const queue = [...samples]
  const worker = async () => {
    for (let sample = queue.shift(); sample; sample = queue.shift()) {
      total += await runOne(sample, system, sort, config.provider, options)
    }
  }
  await Promise.all(Array.from({ length: Math.min(options.parallel, samples.length) }, worker))
  console.log(`\nDone. Estimated total: $${total.toFixed(3)}`)
}

async function runOne(
  sample: Sample,
  system: string,
  sort: SortFn,
  provider: SorterProvider,
  options: Options,
): Promise<number> {
  const ctx = sampleContext(sample.text, options.now)
  const user = buildUserMessage(ctx, CONTRACT)
  const started = performance.now()
  let result: SortResult
  try {
    result = await sort({ system, user })
  } catch (error) {
    console.log(`\n━━ ${sample.name} ━━ FAILED: ${error instanceof Error ? error.message : error}`)
    return 0
  }
  const seconds = (performance.now() - started) / 1000

  let n = 0
  const plan = planSave(
    {
      output: result.output,
      userId: 'sample-user',
      captureId: 'sample-capture',
      categories: ctx.categories,
      knownItemIds: new Set(ctx.existingItems.map((i) => i.id)),
      newId: () => `new-${++n}`,
    },
    CONTRACT,
  )
  const cost = estimateCost(provider, result.usage)
  console.log(report(sample, result, plan, ctx.categories, ctx.existingItems, provider, seconds, cost))

  if (options.out) {
    const file = `${options.out}/${sample.name.replace(/\.txt$/, '')}.json`
    await Deno.writeTextFile(
      file,
      JSON.stringify(
        { sample: sample.name, provider, model: result.model, seconds, usage: result.usage, output: result.output, plan },
        null,
        2,
      ),
    )
  }
  return cost
}

function estimateCost(provider: SorterProvider, usage: Record<string, unknown>): number {
  const n = (key: string) => (typeof usage[key] === 'number' ? (usage[key] as number) : 0)
  if (provider === 'gemini') {
    const cached = n('cachedContentTokenCount')
    const uncached = Math.max(0, n('promptTokenCount') - cached)
    const output = n('candidatesTokenCount') + n('thoughtsTokenCount')
    return (uncached * GEMINI_PRICE.input + cached * GEMINI_PRICE.cacheRead + output * GEMINI_PRICE.output) / 1_000_000
  }
  return (
    (n('input_tokens') * CLAUDE_PRICE.input +
      n('cache_creation_input_tokens') * CLAUDE_PRICE.cacheWrite +
      n('cache_read_input_tokens') * CLAUDE_PRICE.cacheRead +
      n('output_tokens') * CLAUDE_PRICE.output) /
    1_000_000
  )
}

function usageLine(provider: SorterProvider, usage: Record<string, unknown>): string {
  const u = usage as Record<string, number | undefined>
  if (provider === 'gemini') {
    return (
      `in ${u.promptTokenCount ?? 0} (cached ${u.cachedContentTokenCount ?? 0})` +
      ` · out ${u.candidatesTokenCount ?? 0} (thoughts ${u.thoughtsTokenCount ?? 0})`
    )
  }
  return (
    `in ${u.input_tokens ?? 0} (cache read ${u.cache_read_input_tokens ?? 0}, write ${u.cache_creation_input_tokens ?? 0})` +
    ` · out ${u.output_tokens ?? 0}`
  )
}

function report(
  sample: Sample,
  result: SortResult,
  plan: SavePlan,
  categories: CategoryRow[],
  existing: ContextItem[],
  provider: SorterProvider,
  seconds: number,
  cost: number,
): string {
  const lines: string[] = [
    '',
    `━━ ${sample.name} ━━ ${result.model} · ${seconds.toFixed(1)}s · ${usageLine(provider, result.usage)} · ≈ $${cost.toFixed(3)}`,
    result.output.summary,
  ]

  const names = new Map<string, string>([
    ...categories.map((c) => [c.id, c.name] as [string, string]),
    ...plan.newCategories.map((c) => [c.id, `${c.name} (new, ${c.scope})`] as [string, string]),
  ])
  const groups = new Map<string, typeof plan.items>()
  for (const item of plan.items) {
    const key = item.category_id ? names.get(item.category_id) ?? item.category_id : '(no category)'
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  for (const [name, items] of groups) {
    lines.push('', name)
    for (const item of items) {
      const meta = [
        item.due_on && `due ${item.due_on}`,
        item.priority !== 'normal' && item.priority,
        item.person && `for/with ${item.person}`,
      ].filter(Boolean)
      lines.push(`  • [${item.kind}] ${item.title}${meta.length ? `  (${meta.join(', ')})` : ''}`)
      if (item.body) lines.push(`      ${item.body.replace(/\n/g, '\n      ')}`)
      const data = Object.entries(item.data).filter(([, v]) => v !== null)
      if (data.length) lines.push(`      ${data.map(([k, v]) => `${k}: ${v}`).join(' · ')}`)
    }
  }

  if (plan.newCategories.length) {
    lines.push('', 'New categories (suggested):')
    for (const c of result.output.new_categories) lines.push(`  + ${c.name} (${c.scope}): ${c.reason}`)
  }

  const titles = new Map<string, string>([
    ...plan.items.map((i) => [i.id, i.title] as [string, string]),
    ...existing.map((i) => [i.id, `existing: ${i.title}`] as [string, string]),
  ])
  if (plan.links.length) {
    lines.push('', 'Links:')
    for (const l of plan.links) {
      lines.push(`  ${titles.get(l.from_item)} ↔ ${titles.get(l.to_item)}: ${l.reason ?? ''}`)
    }
  }
  if (plan.droppedLinks.length) {
    lines.push('', 'Dropped links:')
    for (const l of plan.droppedLinks) lines.push(`  ${l.from} ↔ ${l.to} (${l.why})`)
  }
  return lines.join('\n')
}

if (import.meta.main) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    Deno.exit(1)
  }
}
