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
apps/ios        Capacitor wrapper + Swift Share Extension (phase 5)
apps/desktop    Tauri wrapper for Mac + Windows (phase 5)
packages/core   shared types, item-kind registry, data-access helpers
supabase/       SQL migrations, RLS policies, Edge Functions
classic/        today's app (current src/), rebuilt to serve at kuteos.com/classic/
```
React + TypeScript replaces plain JS because the new app is much bigger, is shared by three wrappers, and depends on typed item kinds. Capacitor and Tauri can both wrap any web app.

**Backend:** the same Supabase project (`yvlkkgaywihcjndfibca`) and the same sign-in accounts. New tables sit next to the old `todos` table, which stays untouched so the classic app keeps working.

**Data model (the contract every part builds on):**
- `categories`: id, user_id, name, colour, icon, scope (`life` or `reading`), status (`active`, `suggested`, `archived`), sort
- `captures` (raw dumps): id, user_id, source (`text`, `voice`, `link`, `share`), raw_text, audio_path, transcript, summary, status (`queued`, `transcribing`, `sorting`, `done`, `failed`), error, created_at
- `items`: id, user_id, capture_id, kind, title, body, category_id, status, due_on, person, priority, `data` jsonb (fields specific to each kind, e.g. url, company), `embedding` vector(384), timestamps, done_at
- `item_links`: from_item, to_item, reason, source (`ai` or `user`)
- `item_events`: a log of user corrections (moved category, changed kind), fed back to the AI
- RLS on every table: `user_id = auth.uid()`. A private Storage bucket `voice/` with one folder per user.

**Item-kind registry (what makes it extensible):** `packages/core/kinds/<kind>.ts` holds one file per kind: task, idea, note, article, job. Each file declares:
- label and icon
- a zod schema for its `data` fields
- its card component
- an AI hint saying when to use this kind and what to extract

The AI's output schema is generated from the registry. Adding a feature later therefore means adding one kind file, plus a view if needed, with no rewiring.

**Edge Functions (TypeScript; API keys stay server-side as Supabase secrets):**
- `process-capture`:
  1. For voice, send the audio to a speech-to-text service to get the transcript. Claude doesn't transcribe audio; the default pick is OpenAI's transcription API, with the final choice and price checked in phase 2.
  2. Gather the user's categories, recent corrections, and existing items related to the dump (found by embedding search).
  3. Call the configured sorter — Gemini 3.8 Flash by default (via `SORTER_PROVIDER` / `GEMINI_API_KEY`), or Claude Opus 5.5 when selected — with structured outputs and effort set explicitly. It returns the summary, the items, suggested links and suggested categories. Never falls back from Gemini to Claude automatically.
  4. Write the rows. The app then calls `embed` for the new items.
- `fetch-link`: reads a page's preview data (title, description, image, site) and its text where readable (Substack and blogs). Instagram and Facebook often block this, so the app keeps the link, any preview it can get, and the user's note. The result then goes through the sorter, which decides between article and job and extracts the fields.
- `embed`: Supabase's built-in `gte-small` model (free, runs inside Edge Functions) stored with pgvector. It powers "related items".

**Sync:**
- Supabase is the source of truth.
- The app keeps a local copy in the browser's storage (IndexedDB), so it opens instantly and can be read offline.
- Supabase Realtime pushes changes between devices.
- Dumps made offline, text or audio, wait in a local outbox and upload when the device is back online.
- Full offline editing of items can come later if needed.

**Hosting:**
- GitHub Pages, as today.
- During the build, the new app runs as a preview at `kuteos.com/next/`. Deploys use `gh-pages --dest next --add` so they don't wipe the live site.
- At switch-over, the new app moves to the root and the old app moves to `/classic/`. The new app redirects old `?grocery=` and `?guests=` share links to `/classic/`, so they keep working.

## Phases (each one ends with something usable)
0. **Groundwork:**
   - create the branch and monorepo scaffold, and move the old `src/` into `classic/`
   - install the Supabase CLI
   - write migrations and RLS, and create the storage bucket
   - write the kinds registry in `packages/core`
   - add secrets (Anthropic key, speech-to-text key)
   - with the user's OK, change GitHub's default branch from `gh-pages` to `main`
1. **Text brain-dump MVP (web):**
   - sign in, dump box, `process-capture` (text only), review tray
   - category views, Now view, edit/move/done, dump history with summaries
   - installable as an app (PWA)
   - deployed to `/next/`

   After phase 0, two parts can be built in parallel, because they touch separate files and share only the phase-0 contract: **1a** the web UI (`apps/web`) and **1b** the sorter function plus its sample dumps and tests (`supabase/functions/process-capture`).
2. **Voice:** record in the app, offline outbox, upload, transcript and summary, playback.
3. **Saved links:** paste or share a link; it becomes an article (Reading view with reading categories) or a job (Jobs board with stages and deadline).
4. **Connections:** embeddings, a "related" panel on each item, AI-suggested links, idea map view.
5. **Native apps:**
   - iOS through Capacitor: Share Extension so Instagram/Substack/Safari can share into Kuteos, quick-record shortcut, installed through TestFlight
   - Mac and Windows through Tauri: global shortcut for quick capture, tray icon
   - the Windows installer is built by GitHub Actions
6. **Switch-over:** the new app goes to the kuteos.com root and the old app to `/classic/` with redirects.

## What the user needs to set up (with costs)
- **Gemini API key**, from Google AI Studio / Google Cloud (default sorter, `gemini-3.8-flash`, covered by Google plan cloud credit with a spending cap). An **Anthropic API key** is optional and only needed if switching `SORTER_PROVIDER=claude` (Opus 5.5 costs about 5–10¢ per dump).
- **Speech-to-text API key** (OpenAI by default): about half a cent per minute of audio. Needed in phase 2.
- **Apple Developer Program** ($99/yr) and **Xcode**: Xcode is not installed on this Mac yet (free from the App Store, but a large download). Needed in phase 5.
- **Rust**, for the Tauri desktop build: not installed yet. Needed in phase 5.
- **Supabase:** the free plan is fine to start. Free projects pause after about a week with no use, and storage is 1 GB. Move to Pro ($25/mo) if either becomes a problem.

## Files
- **New:**
  - `apps/web/src/**`
  - `packages/core/kinds/*.ts`, `packages/core/schema.ts` (builds the AI output schema from the registry)
  - `supabase/migrations/0001_kuteos2.sql`
  - `supabase/functions/process-capture/index.ts`, `fetch-link/`, `embed/`
  - `supabase/functions/process-capture/samples/*.txt` (realistic messy dumps for testing the sorter)
- **Reused:**
  - the Supabase URL and anon key from `src/lib/supabase.js`
  - the sign-in flow from `src/views/auth.js` (rewritten in React)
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
