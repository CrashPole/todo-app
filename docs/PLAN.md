# Kuteos 2: a brain-dump life organiser

## Context
The classic Kuteos (kuteos.com) is a plain-JS to-do and lists app whose whole state sits in one JSON blob per user (`todos.state`). Kuteos 2 replaces it with an app built around brain dumps. You dump everything at once, typed or spoken (tasks, project ideas, errands, whatever comes to mind), and the app turns that into an organised view by life category. Ideas connect a lot, so the app should capture with no friction, sort automatically, and show links between ideas. It also stores saved articles (Substack, Facebook, Instagram) and job postings. It must run on iPhone, Mac and Windows, all synced, and be easy to extend later.

**Decisions**
- One web app, wrapped: a single codebase that works in the browser and as an installed app, later wrapped as a real iPhone app and Mac/Windows apps.
- Start completely fresh. The old app stays reachable at a side address, unchanged.
- Gemini 3.8 Flash does the AI sorting by default (paid from Google cloud credit with a spending cap); Claude Opus 5.5 remains available as an explicit provider option.
- Dumps are in English.

## What the app does
- **Capture:** one big box and a mic button. Type, talk, or paste/share a link. The raw dump is always saved first, so nothing is ever lost, and sorted afterwards.
- **Sorting:** the AI splits each dump into items. Each item gets a kind (task, idea, note, article, job), a category, and, where it fits, a due date, a person and a priority. Every dump gets a summary; voice dumps also get a transcript.
- **Review tray ("Just sorted"):** after each dump, a list of the new items that can be accepted, edited or moved with one tap. The AI sees the user's recent corrections, so it learns their habits.
- **Categories:** Work, Business ideas, Academia, Personal errands, For Aysegul, For others. The AI can suggest a new category when one keeps coming up naturally; it only appears after the user approves it.
- **Views:**
  - **Now:** a short "next things" list rather than a wall of overdue red.
  - **Categories.**
  - **Ideas & connections:** related items and a simple idea map.
  - **Reading:** saved articles with their own reading categories.
  - **Jobs:** a board with stages saved → applying → applied → interview → offer/closed.
  - **Dumps:** history of every dump with its raw text or audio, transcript and summary.
- **Old tasks:** since the new app starts fresh, the user can paste old tasks in as a brain dump and the sorter files them.

## Architecture
**Repo:** this repo (CrashPole/todo-app), new long-lived branch `kuteos-2`, turned into a small monorepo:
```
apps/web        Vite + React + TypeScript: the only UI (used by browser, iOS and desktop)
apps/ios        Capacitor wrapper + Swift Share Extension (phase 5, not started)
apps/desktop    Tauri wrapper for Mac + Windows (phase 5, written; first installer build still to try)
packages/core   shared types, item-kind registry, the sorter's output schema
supabase/       SQL migrations, RLS policies, Edge Functions
classic/        today's app (current src/), rebuilt to serve at kuteos.com/classic/
```
React + TypeScript replaces plain JS because the new app is much bigger, is shared by three wrappers, and depends on typed item kinds. Capacitor and Tauri can both wrap any web app.

**Backend:** the same Supabase project (`yvlkkgaywihcjndfibca`) and the same sign-in accounts. New tables sit next to the old `todos` table, which stays untouched so the classic app keeps working.

**Data model (the contract every part builds on):**
- `categories`: id, user_id, name, colour, icon, scope (`life` or `reading`), status (`active`, `suggested`, `archived`), sort
- `captures` (raw dumps): id, user_id, client_id, source (`text`, `voice`, `link`, `share`), raw_text, url, audio_path, transcript, summary, status (`queued`, `transcribing`, `sorting`, `done`, `failed`), error, created_at
- `items`: id, user_id, capture_id, kind, title, body, category_id, status, due_on, person, priority, `data` jsonb (fields specific to each kind, e.g. url, company), reviewed, pinned, `embedding` vector(384), timestamps, done_at
- `item_links`: from_item, to_item, reason, source (`ai` or `user`)
- `item_events`: a log of user corrections (moved category, changed kind), fed back to the AI
- RLS on every table: `user_id = auth.uid()`. A private Storage bucket `voice/` with one folder per user.

**Item-kind registry (what makes it extensible):** `packages/core/src/kinds/<kind>.ts` holds one file per kind: task, idea, note, article, job. Each file declares:
- label and icon
- its statuses, and which of them count as done
- a zod schema for its `data` fields
- an AI hint saying when to use this kind and what to extract

The AI's output schema is generated from the registry. Adding a feature later therefore means adding one kind file, plus a card and a view in the app if needed, with no database migration.

**Edge Functions (TypeScript; API keys stay server-side as Supabase secrets):**
- `process-capture`:
  1. Voice dumps arrive with their transcript already: the app turns speech into text on the device with the browser's own speech recognition (free), so the function sends no audio anywhere. A voice dump with audio but no words is kept as audio only and not sorted.
  2. For a link dump, read the page with the shared link reader (`_shared/link-reader`).
  3. Gather the user's categories, recent corrections, and existing items related to the dump (found by embedding search).
  4. Check the person's daily sort limit (20 a day by default), then call the configured sorter — Gemini 3.8 Flash by default (via `SORTER_PROVIDER` / `GEMINI_API_KEY`), or Claude Opus 5.5 when selected — with structured outputs and effort set explicitly. It returns the summary, the items, suggested links and suggested categories. Never falls back from Gemini to Claude automatically.
  5. Write the rows. The app then calls `embed` for the new items.
- Link reading is not a function of its own: the shared module `supabase/functions/_shared/link-reader/` reads a page's preview data (title, description, image, site) and its text where readable (Substack and blogs), and `process-capture` calls it for link dumps. Instagram and Facebook often block this, so the app keeps the link, any preview it can get, and the user's note. The result then goes through the sorter, which decides between article and job and extracts the fields.
- `embed`: Supabase's built-in `gte-small` model (free, runs inside Edge Functions) stored with pgvector. It powers "related items".

**Sync:**
- Supabase is the source of truth.
- The app keeps a local copy in the browser's storage (IndexedDB), so it opens instantly and can be read offline.
- Supabase Realtime pushes changes between devices.
- Dumps made offline, text or audio, wait in a local outbox and upload when the device is back online.
- Full offline editing of items can come later if needed.

**Hosting:**
- GitHub Pages, as today.
- During the build, the new app ran as a preview at `kuteos.com/next/`. Since the switch-over, `npm run deploy:site` publishes the whole site at once; `/next/` redirects to the root.
- At switch-over, the new app moves to the root and the old app moves to `/classic/`. The new app redirects old `?grocery=` and `?guests=` share links to `/classic/`, so they keep working.

## Phases (each one ends with something usable)
0. **Groundwork** (done, except the GitHub default-branch change, which needs the user's OK):
   - create the branch and monorepo scaffold, and move the old `src/` into `classic/`
   - install the Supabase CLI
   - write migrations and RLS, and create the storage bucket
   - write the kinds registry in `packages/core`
   - add secrets (the Gemini key; an Anthropic key is optional)
   - with the user's OK, change GitHub's default branch from `gh-pages` to `main`
1. **Text brain-dump MVP (web)** (done, live at `/next/`):
   - sign in, dump box, `process-capture` (text only), review tray
   - category views, Now view, edit/move/done, dump history with summaries
   - installable as an app (PWA)
   - deployed to `/next/`

   After phase 0, two parts can be built in parallel, because they touch separate files and share only the phase-0 contract: **1a** the web UI (`apps/web`) and **1b** the sorter function plus its sample dumps and tests (`supabase/functions/process-capture`).
2. **Voice** (done): record in the app, offline outbox, upload, transcript and summary, playback. The transcript comes from the browser's speech recognition, not a paid service.
3. **Saved links** (done): paste or share a link; it becomes an article (Reading view with reading categories) or a job (Jobs board with stages and deadline).
4. **Connections** (done): embeddings, a "related" panel on each item, AI-suggested links, idea map view.
5. **Native apps** (Mac and Windows written, not yet tried; iPhone not started):
   - iOS through Capacitor: Share Extension so Instagram/Substack/Safari can share into Kuteos, quick-record shortcut, installed through TestFlight
   - Mac and Windows through Tauri: global shortcut for quick capture, tray icon
   - the Windows installer is built by GitHub Actions
6. **Switch-over** (done, 12 December 2026): the new app goes to the kuteos.com root and the old app to `/classic/` with redirects.
2b. **Paper notes** (planned): photograph a handwritten list; Gemini reads it, ticked lines come in as done, and the photo sits beside the items in the tray. See PH1 to PH3 in [WORKLOG.md](WORKLOG.md).
7. **Life organiser** (planned): a Today dashboard, practices with streaks (meditation, gratitude, journal, habits), quotes, news, research papers, a shelf of books and podcasts, Strava, and numbers. See [LIFE.md](LIFE.md).

## What the user needs to set up (with costs)
- **Gemini API key**, from Google AI Studio / Google Cloud (default sorter, `gemini-3.8-flash`, covered by Google plan cloud credit with a spending cap). An **Anthropic API key** is optional and only needed if switching `SORTER_PROVIDER=claude` (Opus 5.5 costs about 5–10¢ per dump).
- **Speech-to-text:** no key or cost. Voice dumps use the browser's own speech recognition, so it needs a connection while you speak and isn't available in every browser.
- **Apple Developer Program** ($99/yr) and **Xcode**: Xcode is not installed on this Mac yet (free from the App Store, but a large download). Needed in phase 5.
- **Rust**, for the Tauri desktop build: not installed yet. Needed in phase 5.
- **Supabase:** the free plan is fine to start. Free projects pause after about a week with no use, and storage is 1 GB. Move to Pro ($25/mo) if either becomes a problem.

## Files
- **New:**
  - `apps/web/src/**`
  - `packages/core/src/kinds/*.ts`, `packages/core/src/sorter.ts` (builds the AI output schema from the registry)
  - `supabase/migrations/*.sql` (the first is `20261209180000_kuteos2.sql`)
  - `supabase/functions/process-capture/`, `embed/`, `_shared/link-reader/`, `_shared/embedding/`
  - `supabase/functions/process-capture/samples/*.txt` (realistic messy dumps for testing the sorter)
- **Reused:**
  - the Supabase URL and anon key from `classic/src/lib/supabase.js`
  - the sign-in flow from `classic/src/views/auth.js` (rewritten in React)
  - the token-locked RLS pattern in `supabase/policies/share-links.sql` (still used by the classic app)
  - the `gh-pages` deploy package
- **Moved:** current `src/`, `index.html`, `public/` → `classic/`, built with `base: '/classic/'`.

## Verification
- **Phase 0:**
  - migrations apply cleanly on Supabase
  - an RLS test shows a second test user cannot read the first user's rows
  - the classic build runs at `/classic/` locally, with `?grocery=` links working
- **Phase 1:**
  - `npm run dev` in `apps/web`, sign in with a test account, submit each sample dump
  - check that items land in sensible categories and kinds, and adjust the prompt until they do
  - unit tests for the registry → AI-schema generation
  - `npm run build` passes
  - deploy to `/next/` and open it on the iPhone (Add to Home Screen), the MacBook and the Windows PC
  - add an item on one device and confirm it appears live on another
- **Phase 2:** record on iPhone Safari and on Mac. Turn airplane mode on mid-dump, confirm the dump waits in the outbox, then uploads and gets sorted once back online.
- **Phase 3:** save a Substack post, a LinkedIn job and an Instagram post. Check what each one captures.
- **Phase 5:** TestFlight build on the iPhone (share from Instagram into Kuteos), Mac app with the hotkey, Windows installer from CI on the PC.
