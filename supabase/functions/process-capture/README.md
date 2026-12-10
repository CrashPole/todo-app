# process-capture

Sorts one brain dump into items with Gemini (`gemini-3.8-flash`, default when `GEMINI_API_KEY` is set) or Claude (`claude-opus-5-5`). The web app inserts a `captures` row, then calls:

```ts
const { data, error } = await supabase.functions.invoke('process-capture', {
  body: { capture_id, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
})
```

`timezone` is optional (default UTC). It is used to resolve "tomorrow", "Friday" and so on against the time the dump was made.

## What it does
1. Checks the caller's session. Every query runs as that user, so Row Level Security applies.
2. Loads the capture. If it is already `done`, it returns its items and does nothing else, so calling twice is safe. Otherwise it sets status `sorting`. A capture already `sorting` is left alone (409), unless it has been stuck there for 10 minutes.
3. Builds the prompt:
   - the user's active and suggested categories, with the default-category hints
   - the last 20 corrections from `item_events`
   - today's date
   - up to 12 open items closest in meaning to the dump (the `embed` function embeds it, `match_items` searches), then the 30 newest open items; the sorter can link to these instead of duplicating them. If the search fails, the dump is sorted without it
   - for a `link` dump, the title, metadata and readable text fetched by `../_shared/link-reader`
   On the first dump it creates the default categories.
4. Uses up one of the user's sorts for the day (`take_sort_slot` in the database; 20 a day, UTC). Every attempt counts, retries included. Past the limit the sorter isn't called: the capture goes back to `queued` with a note, and the answer is 429 `daily_limit`.
5. Calls the configured sorter provider (`SORTER_PROVIDER`: `gemini` or `claude`; without it, Gemini when `GEMINI_API_KEY` is set, otherwise Claude) with structured outputs and effort `medium`:
   - **Gemini** (`gemini-3.8-flash` by default, `gemini.ts`): `generateContent` with `responseMimeType: "application/json"`, `responseJsonSchema`, and `thinkingConfig.thinkingLevel` (`LOW` / `MEDIUM` / `HIGH`). Never falls back to Claude if Gemini fails or hits its allowance.
   - **Claude** (`claude-opus-5-5` by default, `sorter.ts`): Messages API with structured outputs, adaptive thinking, a cached system prompt, and server-side refusal fallback (`fallbacks: "default"`).
   - Both use the contract's `outputSchema`, a flat "wire" format with no unions, where "" means none and kind fields are keyed `<kind>_<field>`.
   - `result.ts` converts the answer back to `SorterOutput`, as `fromWire()` does in `packages/core`.
6. Saves the result:
   - suggested categories for `new_categories`
   - items with the kind's first status and `reviewed = false`
   - links, which must touch at least one new item and may only point at items the sorter was shown
   - the capture's summary, status `done` and `processed_at`
   On any error the capture gets status `failed` and a readable `error`. Calling again retries it and replaces the unreviewed items a failed attempt left behind.

It doesn't embed anything itself: it asks the separate `embed` function for the dump's embedding, and the app calls `embed` for the new items once a dump is sorted. Embedding is heavy on computing time, and running out of it here could stop another dump halfway through sorting.

**Response:**
- 200: `{ capture_id, status: "done", already_done, summary, items, links, new_categories }`
- otherwise: `{ error, code, capture_id }`. `code` is one of `bad_request`, `unauthorized`, `not_found`, `busy`, `daily_limit`, `not_supported`, `sorter_failed`, `save_failed`, `internal`.

**Hooks for later phases:**
- Voice (phase 2): `TranscribeFn` in `pipeline.ts`. Until then, a voice dump without a transcript fails with `not_supported`.

## Files
| File | |
|---|---|
| `index.ts` | HTTP handler: CORS, auth, request parsing |
| `pipeline.ts` | claim → context → sort → save, behind a `Store` interface |
| `prompt.ts` | system prompt (cached) and per-dump user message |
| `limit.ts` | reads the daily limit |
| `sorter.ts` | provider selection, the Claude call and API error messages |
| `gemini.ts` | the Gemini REST call, response checks and error messages |
| `result.ts` | reads and checks the sorter's wire-format answer |
| `plan.ts` | maps the answer to category, item and link rows |
| `store.ts` | the `Store` on Supabase |
| `samples/*.txt` | made-up brain dumps for reviewing the sorter |

The output schema, kinds and default categories come from `../_shared/sorter-contract.json`, generated from `packages/core` by `npm run gen:schema`.

## Test and review
```bash
npm run test:functions     # unit tests, no network calls (Deno via npx)
npm run check:functions    # type-check
```

`npm run sorter:samples` runs the samples through the real Gemini or Claude API and prints what would be saved. It asks before sending anything. Use `--provider gemini` or `--provider claude` to compare the two (defaults to Gemini when `GEMINI_API_KEY` is set, otherwise Claude with `ANTHROPIC_API_KEY` or `ant auth login`).

```bash
npm run sorter:samples -- --provider gemini 07 09            # only some samples on Gemini
npm run sorter:samples -- --provider claude --out /tmp/claude # compare against Claude
npm run sorter:samples -- --effort high --out /tmp/sorted
```

## Deploy
The migrations must be applied first (`npx supabase db push`).

```bash
npx supabase secrets set GEMINI_API_KEY=... --project-ref yvlkkgaywihcjndfibca
npx supabase functions deploy process-capture embed --project-ref yvlkkgaywihcjndfibca
```

**Optional secrets:**
- `SORTER_PROVIDER`: `gemini` or `claude`. Without it: `gemini` when `GEMINI_API_KEY` is set, otherwise `claude`. Never falls back from Gemini to Claude.
- `SORTER_MODEL`: overrides the default model (`gemini-3.8-flash` for Gemini, `claude-opus-5-5` for Claude).
- `SORTER_EFFORT`: `low` to `max`; the default is `medium` (mapped to `LOW` / `MEDIUM` / `HIGH` on Gemini).
- `SORTER_DAILY_LIMIT`: sorts per person per day; the default is 20, and 0 stops all sorting.
- `SORTER_DEADLINE_MS`: the default is 140000. That fits the 150-second limit of the free plan; on a paid plan you can raise it toward 400 s.
- `ANTHROPIC_API_KEY`: only needed when using `SORTER_PROVIDER=claude` (or without `GEMINI_API_KEY`).
