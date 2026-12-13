# Kuteos

A brain-dump life organiser, live at [kuteos.com](https://kuteos.com). Type or speak everything on
your mind; Kuteos saves it, sorts it into tasks, ideas, notes, articles and jobs across your life
categories (Work, Business ideas, Academia, Personal errands, For Aysegul, For others), and shows how
ideas connect. Runs in the browser and, once built, as Mac and Windows apps (`apps/desktop`),
an iPhone app (`apps/ios`) and an Android app (`apps/android`). All synced.

**Status:** Kuteos 2 is built on the `kuteos-2` branch and serves kuteos.com. The classic app
(`classic/`) is at `kuteos.com/classic/`, where old grocery and guest list links are sent.
The full plan, phase by phase, is in [docs/PLAN.md](docs/PLAN.md), with what is done and what is left.
Phases 2 onwards were built in chunks, recorded in [docs/WORKLOG.md](docs/WORKLOG.md). The nightly runs stopped on 14 Dec 2026; Gemini works from [AGENTS.md](AGENTS.md).

## Layout

| Path | What it is |
| --- | --- |
| `apps/web/` | The Kuteos 2 app: Vite + React + TypeScript. The same code is wrapped for iOS and desktop later. |
| `apps/desktop/` | The Mac and Windows app: a Tauri wrapper around `apps/web`. Its [README](apps/desktop/README.md) explains how to build the installers. |
| `apps/ios/` | The iPhone app: a Capacitor wrapper around `apps/web` with a Share Extension. Its [README](apps/ios/README.md) explains how to install it from a Mac with a free Apple account. |
| `apps/android/` | The Android app: a Capacitor wrapper around `apps/web` with Share to Kuteos and native speech recognition. Its [README](apps/android/README.md) explains how to install the APK from GitHub Actions or over USB. |
| `packages/core/` | The shared contract: item kinds (`src/kinds/`), default categories, row types, and the AI sorter's output schema. |
| `supabase/migrations/` | Database tables, Row Level Security, the private `voice` bucket, the daily sorting limit and the "related items" search. |
| `supabase/functions/` | Edge Functions. `process-capture/` is the AI sorter (see its [README](supabase/functions/process-capture/README.md)); `embed/` prepares items for "related" search with Supabase's free built-in model; `weather/` gives the Today weather tile; `papers/` picks the day's research paper from OpenAlex (needs the free `OPENALEX_API_KEY` secret) and arXiv; `shelf-suggest/` finds the Shelf's suggestion of the week, checked in Open Library or Apple Podcasts. Shared code in `_shared/`: `sorter-contract.json` (generated from `packages/core`), `link-reader/` (reads web pages for saved links) and `embedding/`. |
| `supabase/tests/` | Applies the migrations to an in-memory Postgres and checks that users only see their own data. |
| `supabase/policies/` | SQL for the classic app's shared grocery and guest lists. |
| `classic/` | The classic Kuteos app (plain JS), unchanged. |
| `docs/` | The plan ([PLAN.md](docs/PLAN.md)) and the record of what was built ([WORKLOG.md](docs/WORKLOG.md)). |
| `scripts/` | `nightly-lock.mjs`, the lock that lets only one build run work at a time. |
| `.github/workflows/` | `desktop.yml` (Mac and Windows installers); `apps/android/android.workflow.yml` is ready to move here for Android APK builds once pushed with `workflow` scope. |

## Commands

```bash
npm install
npm run dev              # Kuteos 2 dev server
npm run build            # Kuteos 2 production build (apps/web/dist)
npm test                 # core tests + web tests + database tests
npm run test:functions   # Edge Function tests (Deno, fetched through npx; no network calls to AI)
npm run check:functions  # type-check the Edge Functions
npm run sorter:samples   # runs the sample dumps through the real sorter (calls a paid API; asks first)
npm run gen:schema       # regenerate the sorter contract after changing a kind
npm run deploy:site      # publish kuteos.com: Kuteos 2 at /, classic at /classic/, /next/ redirects
npm run classic:dev      # classic app dev server
```

## Adding a new kind of item

1. Add `packages/core/src/kinds/<kind>.ts` (copy `task.ts`) and list it in `kinds/index.ts`.
2. Run `npm run gen:schema` and `npm test`.
3. Give it a card in the app. No database migration is needed: `items.kind` is free text and the
   kind's fields live in `items.data`.

## Supabase

Project `yvlkkgaywihcjndfibca` (shared with the classic app, which uses the `todos`,
`grocery_shares` and `guest_shares` tables). Kuteos 2 adds `categories`, `captures`, `items`,
`item_links`, `item_events`, `sorter_usage` (the daily sorting count, used by `take_sort_slot`), the
`match_items` search function and the `voice` storage bucket.

## History

The source for the April 2026 version was lost; it was rebuilt on 9 December 2026 from the compiled
site and now lives in `classic/`. Kuteos 2 was started the same day.
