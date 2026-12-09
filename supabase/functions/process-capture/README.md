# process-capture

Sorts one brain dump into items with Claude Opus 5.5. The web app inserts a `captures` row, then calls:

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
   - the 30 newest open items, which the sorter can link to instead of duplicating
   - for a `link` dump, the title, metadata and readable text fetched by `../_shared/link-reader`
   On the first dump it creates the default categories.
4. Calls `claude-opus-5-5` with structured outputs, adaptive thinking, effort `medium`, a cached system prompt and server-side refusal fallback (`fallbacks: "default"`).
   - The schema is the contract's `outputSchema`, a flat "wire" format with no unions, because structured outputs allow at most 16 union-typed parameters.
   - In it, "" means none and kind fields are keyed `<kind>_<field>`.
   - `result.ts` converts the answer back to `SorterOutput`, as `fromWire()` does in `packages/core`.
5. Saves the result:
   - suggested categories for `new_categories`
   - items with the kind's first status and `reviewed = false`
   - links, which must touch at least one new item and may only point at items the sorter was shown
   - the capture's summary, status `done` and `processed_at`
   On any error the capture gets status `failed` and a readable `error`. Calling again retries it and replaces the unreviewed items a failed attempt left behind.

**Response:**
- 200: `{ capture_id, status: "done", already_done, summary, items, links, new_categories }`
- otherwise: `{ error, code, capture_id }`. `code` is one of `bad_request`, `unauthorized`, `not_found`, `busy`, `not_supported`, `sorter_failed`, `save_failed`, `internal`.

**Hooks for later phases:**
- Voice (phase 2): `TranscribeFn` in `pipeline.ts`. Until then, a voice dump without a transcript fails with `not_supported`.
- Embedding search (phase 4): `SupabaseStore.relatedItems` in `store.ts` should call `match_items`. Until then it returns nothing and the newest open items are used.

## Files
| File | |
|---|---|
| `index.ts` | HTTP handler: CORS, auth, request parsing |
| `pipeline.ts` | claim → context → sort → save, behind a `Store` interface |
| `prompt.ts` | system prompt (cached) and per-dump user message |
| `sorter.ts` | the Claude call and API error messages |
| `result.ts` | reads and checks Claude's answer |
| `plan.ts` | maps the answer to category, item and link rows |
| `store.ts` | the `Store` on Supabase |
| `samples/*.txt` | made-up brain dumps for reviewing the sorter |

The output schema, kinds and default categories come from `../_shared/sorter-contract.json`, generated from `packages/core` by `npm run gen:schema`.

## Test and review
```bash
npm run test:functions     # unit tests, no network calls (Deno via npx)
npm run check:functions    # type-check
```

`npm run sorter:samples` runs the samples through the real API and prints what would be saved. It costs about 5-10 cents per dump (14 samples). It asks before sending anything. It uses `ANTHROPIC_API_KEY`, or the profile from `ant auth login`.

```bash
npm run sorter:samples -- 07 09                  # only some samples
npm run sorter:samples -- --effort high --out /tmp/sorted
```

## Deploy
The Kuteos 2 migration must be applied first (`npx supabase db push`).

```bash
npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref yvlkkgaywihcjndfibca
npx supabase functions deploy process-capture --project-ref yvlkkgaywihcjndfibca
```

**Optional secrets:**
- `SORTER_EFFORT`: `low` to `max`; the default is `medium`.
- `SORTER_DEADLINE_MS`: the default is 140000. That fits the 150-second limit of the free plan; on a paid plan you can raise it toward 400 s.
