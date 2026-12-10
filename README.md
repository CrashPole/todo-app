# Kuteos

A brain-dump life organiser, live at [kuteos.com](https://kuteos.com). Type or speak everything on
your mind; Kuteos saves it, sorts it into tasks, ideas, notes, articles and jobs across your life
categories (Work, Business ideas, Academia, Personal errands, For Aysegul, For others), and shows how
ideas connect. Runs in the browser, and later as iPhone, Mac and Windows apps, all synced.

**Status:** Kuteos 2 is being built on the `kuteos-2` branch. Its preview will run at
`kuteos.com/next/`. kuteos.com itself still serves the classic app (`classic/`) until switch-over.
The full plan, phase by phase, is in [docs/PLAN.md](docs/PLAN.md). Phases 2 onwards are built in nightly chunks; see [docs/NIGHTLY.md](docs/NIGHTLY.md). Gemini can carry on with them too; see [AGENTS.md](AGENTS.md).

## Layout

| Path | What it is |
| --- | --- |
| `apps/web/` | The Kuteos 2 app: Vite + React + TypeScript. The same code is wrapped for iOS and desktop later. |
| `apps/desktop/` | The Mac and Windows app: a Tauri wrapper around `apps/web`. Its [README](apps/desktop/README.md) explains how to build the installers. |
| `packages/core/` | The shared contract: item kinds (`src/kinds/`), default categories, row types, and the AI sorter's output schema. |
| `supabase/migrations/` | Database tables, Row Level Security and the private `voice` bucket. |
| `supabase/functions/` | Edge Functions (the AI sorter comes in phase 1). `_shared/sorter-contract.json` is generated from `packages/core`; `_shared/link-reader/` reads web pages for saved links; `embed/` and `_shared/embedding/` prepare items for "related" search with Supabase's free built-in model. |
| `supabase/tests/` | Applies the migrations to an in-memory Postgres and checks that users only see their own data. |
| `supabase/policies/` | SQL for the classic app's shared grocery and guest lists. |
| `classic/` | The classic Kuteos app (plain JS), unchanged. |

## Commands

```bash
npm install
npm run dev              # Kuteos 2 dev server
npm run build            # Kuteos 2 production build (apps/web/dist)
npm test                 # core tests + database tests
npm run gen:schema       # regenerate the sorter contract after changing a kind
npm run deploy:next      # publish Kuteos 2 to kuteos.com/next/
npm run classic:dev      # classic app dev server
npm run deploy:classic   # publish the classic app to kuteos.com (keeps /next/)
```

## Adding a new kind of item

1. Add `packages/core/src/kinds/<kind>.ts` (copy `task.ts`) and list it in `kinds/index.ts`.
2. Run `npm run gen:schema` and `npm test`.
3. Give it a card in the app. No database migration is needed: `items.kind` is free text and the
   kind's fields live in `items.data`.

## Supabase

Project `yvlkkgaywihcjndfibca` (shared with the classic app, which uses the `todos`,
`grocery_shares` and `guest_shares` tables). Kuteos 2 adds `categories`, `captures`, `items`,
`item_links`, `item_events`, the `match_items` search function and the `voice` storage bucket.

## History

The source for the April 2026 version was lost; it was rebuilt on 9 December 2026 from the compiled
site and now lives in `classic/`. Kuteos 2 was started the same day.
