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
2. Loads the capture. If it is already `done`, it returns its items and does nothing else, so calling twice is safe. Otherwise it sets status `sorting`, if the capture is `queued` or `failed`. A capture already `sorting` is left alone (409), unless it has been stuck there (or in `transcribing`) for 10 minutes.
3. Works out what to sort: the transcript, else the raw text. A link dump may be just the link. A dump with audio but no words fails here with `not_supported` (the app shows it as "Saved as audio only"), and an empty one with `bad_request`. Neither uses up a sort. A photo dump (`image_paths`) is read from its photos every time, with any typed words as context; see **Photos** below.
4. Uses up one of the user's sorts for the day (`take_sort_slot` in the database; 20 a day, UTC). Every attempt counts, retries included. Past the limit the sorter isn't called: the capture goes back to `queued` with a note, and the answer is 429 `daily_limit`.
5. Builds the prompt:
   - the user's active and suggested categories, with the default-category hints
   - the last 20 corrections from `item_events`
   - today's date
   - up to 12 open items closest in meaning to the dump, or for a link, to the dump plus the page's title and description (the `embed` function embeds it, `match_items` searches, and clearly unrelated matches are left out), then the 30 newest open items; the sorter can link to these instead of duplicating them. If the search fails, the dump is sorted without it
   - for a `link` dump, the title, metadata and readable text fetched by `../_shared/link-reader`
   On the first dump it creates the default categories.
6. Calls the configured sorter provider (`SORTER_PROVIDER`: `gemini` or `claude`; without it, Gemini when `GEMINI_API_KEY` is set, otherwise Claude) with structured outputs and effort `medium`:
   - **Gemini** (`gemini-3.8-flash` by default, `gemini.ts`): `generateContent` with `responseMimeType: "application/json"`, `responseJsonSchema`, and `thinkingConfig.thinkingLevel` (`LOW` / `MEDIUM` / `HIGH`). Never falls back to Claude if Gemini fails or hits its allowance.
   - **Claude** (`claude-opus-5-5` by default, `sorter.ts`): Messages API with structured outputs, adaptive thinking, a cached system prompt, and server-side refusal fallback (`fallbacks: "default"`).
   - Both use the contract's `outputSchema`, a flat "wire" format with no unions, where "" means none and kind fields are keyed `<kind>_<field>`.
   - `result.ts` converts the answer back to `SorterOutput`, as `fromWire()` does in `packages/core`.
7. Saves the result:
   - suggested categories for `new_categories`
   - items with the kind's first status and `reviewed = false`
   - links, which must touch at least one new item and may only point at items the sorter was shown
   - the capture's summary, status `done` and `processed_at`
   On any error the capture gets status `failed` and a readable `error`. Calling again retries it and replaces the unreviewed items a failed attempt left behind.

It doesn't embed anything itself: it asks the separate `embed` function for the dump's embedding, and the app calls `embed` for the new items once a dump is sorted. Embedding is heavy on computing time, and running out of it here could stop another dump halfway through sorting.

**Response:**
- 200: `{ capture_id, status: "done", already_done, summary, items, links, new_categories }`
- otherwise: `{ error, code, capture_id }`. `code` is one of `bad_request`, `unauthorized`, `not_found`, `busy`, `daily_limit`, `not_supported`, `sorter_failed`, `save_failed`, `internal`.

**Voice:** the function never hears audio. The app turns speech into text in the browser and saves it as the capture's `transcript`, so a voice dump is sorted like a typed one. A voice dump with audio but no words (`audio_path` only) fails with 422 `not_supported`, and the app shows it as "Saved as audio only". `pipeline.ts` still has an optional `TranscribeFn` hook for sending audio to a speech-to-text service, but `index.ts` doesn't pass one.

**Photos:** a photo dump's 1 to 4 photos are downloaded from the private `photos` bucket as the signed-in user (so the bucket's own-folder policy applies), after checking every path is `<the dump owner's id>/<file>`; any other path turns the dump away (403) before anything is downloaded. Each photo must be a JPEG, PNG or WebP by its bytes, and together under 13 MB: Gemini takes at most 20 MB of inline data per request, prompt and base64 included. All of this happens before the daily sort is used. Gemini gets the photos as `inlineData` parts before the text; Claude gets them as base64 image blocks (5 MB each at most). The answer's schema gains a `transcript` field, first, so the model writes the pages out line by line before sorting them; it is saved as the capture's `transcript`. The prompt's "Photos of handwritten pages" section covers ticks and crossings-out (`done`), indents and arrows (sub-points), written dates (`due_on`), unreadable words (`[?]`) and a photo with no writing (no items, said plainly in the summary). A photo dump is one sort however many pages it has. Logs carry ids, the image count and token counts only.

## Files
| File | |
|---|---|
| `photos.ts` | path checks, loading and size limits for photo dumps |
| `index.ts` | HTTP handler: CORS, auth, request parsing |
| `pipeline.ts` | claim → daily limit → context → sort → save, behind a `Store` interface |
| `contract.ts` | loads `../_shared/sorter-contract.json` and the helpers that read it |
| `types.ts` | row and contract types |
| `errors.ts` | `ProcessError`: the messages and codes the app sees |
| `prompt.ts` | system prompt (cached) and per-dump user message |
| `limit.ts` | reads `SORTER_DAILY_LIMIT` |
| `sorter.ts` | provider selection, the Claude call and API error messages |
| `gemini.ts` | the Gemini REST call, response checks and error messages |
| `result.ts` | reads and checks the sorter's wire-format answer |
| `plan.ts` | maps the answer to category, item and link rows |
| `store.ts` | the `Store` on Supabase, including the search for related items through `embed` |
| `samples/*.txt` | made-up brain dumps for reviewing the sorter |
| `scripts/` | `run-samples.ts`, behind `npm run sorter:samples` |
| `tests/` | Deno tests, with the sorter, the database and the network faked |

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
