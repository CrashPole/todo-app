# Work log

Kuteos 2 was built in small chunks: Claude in nightly runs on the Windows PC, Gemini in Antigravity when the owner said "continue Kuteos", and the "Kuteos (Windows)" thread reviewing, merging and publishing.

**The nightly runs stopped on 14 Dec 2026** (owner's decision). This file, formerly `docs/NIGHTLY.md`, now only records each chunk: what was planned and how it was built. Nothing takes work from it any more: new work is agreed with the owner in chat, and Gemini follows [AGENTS.md](../AGENTS.md). The `nightly` branch and `scripts/nightly-lock.mjs` are no longer used.

The full product plan is in [PLAN.md](PLAN.md).

## Chunks
Every chunk below is `done` (built and merged) or `skipped` (dropped by the owner). None is waiting to be built.

### Phase 2: voice
Transcription uses the browser's own speech recognition, which is free. It needs a connection while you speak, and isn't available everywhere.

- **V1 · `done` · Voice capture.**
  - A mic button in the dump box.
  - The browser's speech recognition (`SpeechRecognition` / `webkitSpeechRecognition`) writes the words into the dump text live while you speak. Meanwhile `MediaRecorder` keeps the audio for playback, in whatever format the browser records (webm/opus or mp4/aac).
  - The text can be edited before sending.
  - Feature-detect both. Where speech recognition is missing (Firefox, app wrappers, possibly the iPhone home-screen app), still record and say that live text isn't available there.
  - Unit tests for the recorder's state logic.
- **V2 · `done` · after V1 · Offline outbox.**
  - A text or voice dump made offline, or whose upload fails, waits in IndexedDB with its `client_id`.
  - It uploads on reconnect or at the next start. The unique `client_id` index rules out duplicates.
  - A small "waiting to upload" indicator.
- **V3 · `done` · after V2 · Voice upload.**
  - The audio goes to the `voice` bucket at `<user id>/<capture id>.<ext>`.
  - The capture row gets `source = 'voice'`, `audio_path` and `transcript`.
  - `process-capture` already sorts a voice dump that has a transcript, and answers 422 for audio without one. Show that case as "saved as audio only" rather than as a failure.
- **V4 · `done` · after V3 · Dumps history.**
  - Play recordings from signed URLs.
  - Show the transcript and summary.
  - Delete a dump together with its audio, and optionally its unreviewed items.

### Free sorting (replaces the paid Claude sorter)
The owner wants no recurring AI bill, including when family and friends use the app. Sorting moves to the Gemini API, paid from the cloud credit in the owner's Google plan, with a spending cap set on Google's side.

- **G1 · `done` · after L2 · Gemini sorter.**
  - `process-capture` can sort with Gemini or Claude behind one interface. A `SORTER_PROVIDER` secret (`gemini` or `claude`) picks one. Without it: Gemini when `GEMINI_API_KEY` is set, otherwise Claude.
  - **Never fall back from Gemini to Claude by itself:** that would bring the bill back. When Gemini fails or its allowance is used up, the dump stays saved, says so in plain words, and can be sorted later.
  - Model: Gemini 3.8 Flash, changeable with a `SORTER_MODEL` secret. Check the exact model id and the JSON-schema limits in Google's own documentation first.
  - Same prompt, same contract and the same `fromWire()` checks as now. Log ids, models and token counts only, never the dump.
  - `sorter:samples` gets a provider option, so the owner can compare the two. Don't run it.
  - Tests with the network mocked. Update the function's README, PLAN.md and this file where they say Claude sorts.
  - Needs a function deploy and the `GEMINI_API_KEY` secret.
- **G2 · `done` · after G1 · Daily limit per person.**
  - Anyone with an account can sort up to 20 dumps a day (`SORTER_DAILY_LIMIT`). Past that, dumps are still saved and can be sorted the next day, and the app says so.
  - Counted on the server, so deleting a dump doesn't reset the count and nobody can edit their own.
  - Tests for the limit and for the database rules.
  - Needs a migration and a function deploy.

### Phase 3: saved links
- **L1 · `done` · Link reader.** A shared Edge Function module that fetches a URL server-side.
  - **Safety:** time and size limits, http(s) only, private and loopback addresses refused, few redirects.
  - **What it reads:** title, description, image, site and author (Open Graph, meta tags, JSON-LD), plus readable text for articles such as Substack and blogs.
  - **Job pages:** company, role, location and salary where present.
  - **Instagram and Facebook** often block readers. Keep the URL and whatever preview there is.
  - **Tests:** saved HTML fixtures, no network.
- **L2 · `done` · after L1 · Link capture.**
  - A pasted URL, alone or with a note, becomes a `link` dump.
  - `process-capture` reads the page, then the sorter files it as an article or a job.
  - Suggested reading categories can be approved in the app.
  - Needs a function deploy.
- **L3 · `done` · after L2 · Reading view.** Articles grouped by reading category, marked unread, read or archived, each opening the original.
- **L4 · `done` · after L2 · Jobs board.**
  - Columns: saved → applying → applied → interview → offer/closed.
  - Each card shows the deadline and company.
  - A quick way to change a job's stage.

### Phase 4: connections
- **C1 · `done` · Embeddings.**
  - Embed items with Supabase's built-in `gte-small` model (`Supabase.ai` in an Edge Function), after sorting and as a backfill for existing items.
  - Store them in `items.embedding`.
  - Tests with the model mocked.
  - Needs a function deploy.
- **C2 · `done` · after C1 · Related items.**
  - A "Related" panel on each item, using `match_items`.
  - The sorter gets related items as context.
  - Its suggested links show in the app, where the owner can add or remove links.
- **C3 · `done` · after C2 · Idea map.** A simple SVG map of ideas and their links by category, without heavy dependencies.

### Phase 5: app wrappers
- **N1 · `done` · Desktop wrapper (`apps/desktop`, Tauri).**
  - A window, a tray icon, and a global shortcut that opens quick capture.
  - A manually triggered GitHub Actions workflow that builds the Windows and macOS installers.
  - Rust isn't installed on the build PC, so write it without building it locally. The first CI run and install test are `needs-you`.
  - Speech recognition may be missing in the desktop webview; fall back as in V1.
- **N2 · `done` · iPhone app.** Capacitor, a Share Extension and native speech recognition. Needs a Mac with Xcode, so it's done in the daytime. Built on the Mac (`apps/ios`) for a free Apple account and tried on an iPhone: shared links are saved and sorted into Read, and live text uses the iPhone's own speech recognition. Not built: reminders in the app (no push on a free account) and a quick-record shortcut.
- **N3 · `done` (Gemini) · Android app (`apps/android`, Capacitor).** Capacitor wrapper pointing at `https://kuteos.com` with offline fallback (`www/index.html`), native Android share-sheet receiver (`ShareActivity` + `SharedQueue` + `KuteosSharePlugin` feeding `apps/web/src/lib/native.ts`), native Android speech recognition (`KuteosSpeechPlugin` handling pauses and multiple takes), Obsidian & Alabaster Day/Night splash and WebView canvas, dialog-aware Back navigation, camera/mic/location WebView permissions, `scripts/install-android.sh`, Android-specific reminder copy in `push.ts`, and `apps/android/android.workflow.yml` ready to move into `.github/workflows/android.yml` (Mac `gh` token lacks `workflow` scope; pre-staged on local branch `gemini-n3-workflow`).

### Fixes from the review
- **F1 · `done` · Idea map polish.**
  - Titles with wide letters can spill out of their box. Make every title fit, with non-Latin letters too.
  - When an idea is picked, lines show through the faded ideas. Keep faded titles readable.
  - Tests for the title fitting.
- **F2 · `done` · after N1 · Desktop microphone and shortcut.**
  - **Mac microphone:** Tauri turns on the hardened runtime by default, which probably blocks the microphone without an audio-input entitlement. Check Apple's and Tauri's documentation, then add the entitlements file.
  - **Shortcut:** Ctrl+Alt+K is the same as AltGr+K, which types a letter on some keyboards (Serbian Latin among them). Pick one that doesn't clash, and update the README.
  - Written without building it, like N1.

### Gaps found by comparing the plan with the code (12 December)
P1, P2, P3, P5, P6, P7 and P8 are being built in the daytime; they are added here once merged.

- **P4 · `done` · Manage categories.**
  - In Categories: add, rename, recolour and archive a category, and bring back a dismissed or archived one.
  - In Reading: create reading categories by hand (scope `reading`), so articles aren't all "Unfiled" until the AI suggests one. Don't add default reading categories: that changes the core contract and needs the owner.
  - Tests for any new logic.
- **P9 · `done` · Smaller first download.** The app is one 614 kB script. Load the views that aren't the first screen (Ideas, Reading, Jobs, Dumps) on demand, keep the offline app shell working, and check the PWA still precaches what it needs.
- **P10 · `done` · A draft per account.** The unsent dump draft is saved under one key for everyone on the device (`kuteos.draft` in `DumpBox.tsx`). Key it by user, and move an old draft over once.
- **P11 · `done` · Share to Kuteos.** The plan says you can share a link into Kuteos; there is no way to yet. Add a PWA `share_target` (GET, title/text/url) to the manifest in `apps/web/vite.config.ts`, and when the app opens with shared values, put them in the dump box as a link dump (`source` `share`) for the user to send, without sending it on its own. Works signed out too: keep the shared text until sign-in. Unit-test the parsing. Gemini is restyling the app in parallel, so keep layout and CSS changes to the minimum.

### Design overhaul (Gemini)
The owner wants Kuteos to feel like a lifestyle app, not a to-do list: calm, warm and personal, something you open in the morning and at night by choice. Think beyond productivity-app conventions. Constraints that stay: every feature keeps working; phone first, and good on a computer; light and dark; accessible (contrast, focus, screen readers, reduced motion); no heavy UI libraries; the tests keep passing.

- **D1 · `done` · Design directions.**
  - Write `docs/DESIGN.md`: what the app should feel like, who it's for (the owner, family and friends), and three distinct directions. Go beyond colour: how the day is framed (a morning page, an evening wind-down), how life areas are shown (rooms, seasons, a journal), the type, motion and sound of capture.
  - For each direction, a static mockup at phone size of Now, capture and the Idea map: `docs/design/<direction>.html`, self-contained, made from the real app's content shapes.
  - Recommend one. Don't change the app yet.
- **D2 · `done` · Pick a direction.** The owner picked Warm Rooms; see the end of `docs/DESIGN.md`.
- **D3 · `done` · Design system.** Turn Warm Rooms into tokens in `apps/web/src/style.css` (colour, type, spacing, radius, shadow, motion) and the shared components (buttons, chips, cards, fields, tabs). Put the new logo in as the header mark, favicon and PWA icons (`apps/web/public/`, with every size the manifest names). Every view still works.
- **D4 · `done` · after D3 · Views.** Restyle Now, capture and the review tray first, then Categories and the Idea map, then Reading, Jobs and Dumps; one view group per run, checked at 375 px and 1280 px wide, light and dark.
  - Group 1 (`done`): Now, capture and the review tray.
  - Group 2 (`done`): Categories and the Idea map.
  - Group 3 (`done`): Reading, Jobs and Dumps.

### Paper notes: photograph a handwritten list
The owner sometimes writes to-dos on paper. Take a photo in Kuteos and it becomes a dump like any other: read, sorted into tasks, reviewed in the tray. Gemini Flash already sorts dumps and reads handwriting in the same call, so this costs nothing new and counts toward the same daily limit (G2). Lines that are ticked or crossed out on paper come in as done (the `done` flag from P3).

- **PH1 · `done` · Photo capture.**
  - A camera button in the dump box next to the mic: `<input type="file" accept="image/*" capture="environment">` opens the camera on a phone and a file picker on a computer; pasting or dropping an image works too. Up to 4 photos per dump (a list over several pages).
  - Shrink each photo on the device before upload (longest side 2000 px, JPEG about 0.8, EXIF removed, so location never leaves the phone). Show thumbnails with a remove button.
  - Migration: `source` may be `photo`; a private `photos` bucket at `<user id>/<capture id>-<n>.jpg` with the same per-user policies as `voice` (8 MB a file, `image/jpeg`, `image/png`, `image/webp`); `captures.image_paths text[]`. db tests for the policies.
  - Offline: the photos wait in the outbox (V2) and upload on reconnect.
  - Unit tests for the resize and outbox logic. Needs a migration.
- **PH2 · `done` · after PH1 · Read the photo.**
  - `process-capture` loads a photo dump's images from storage (service role, own folder only) and sends them to Gemini as inline image parts with the text prompt, asking it first to write out what the page says, line by line, then to sort it with the usual contract. The transcription is saved as the capture's `transcript`, so search, Dumps history and "related" work as for voice.
  - Prompt rules: one task per line or bullet; a tick, a strike-through or a crossed box means `done`; arrows and indents mean sub-points of the line above; dates written on the page become deadlines; words it can't read are marked `[?]` rather than guessed; a photo with no writing says so in plain words.
  - Check Google's documentation for the current image limits and the inline-data size before choosing sizes.
  - Claude (when chosen with `SORTER_PROVIDER`) gets the same images as image blocks. Never fall back from Gemini to Claude by itself.
  - Log ids, image counts and token counts only, never the image or the text.
  - Tests with the network mocked, including a two-photo dump and an unreadable one. Needs a function deploy.
- **PH3 · `done` · after PH2 (done) · Check it against the paper.**
  - In the tray, a photo dump shows the photo beside the items it made, so a misread word is easy to fix; tap a thumbnail to see it full size (signed URL).
  - Dumps history shows the photos and the transcription; deleting the dump deletes its photos.
  - "Read again" on a dump whose reading went wrong, within the daily limit.
  - On desktop (Tauri) the same button picks a file or uses the webcam where there is one.

### Life organiser
The plan is [LIFE.md](LIFE.md); read it before any of these. A chunk that adds a migration or an Edge Function writes and tests it here; the Claude thread applies or deploys it after merging (runs never run `supabase`). Keep journal and gratitude text away from the AI sorter and any outside service.

- **D5 · `done` · after D4 · Design Today, Practice and Numbers.** Warm Rooms mockups at phone and desktop size, light and dark, of the Today dashboard (every block in LIFE.md), the five-tab bar, Meditate (timer and calendar), Gratitude, Journal and Numbers: `docs/design/life-*.html`, self-contained. Don't change the app.
- **H1 · `done` · Settings.** Migration for `profiles` (one row per user: time zone, morning and evening times, research interests, news feeds, notification choices), RLS like the other tables, database tests. Store functions, and a Settings screen behind the account button; time zone defaults to the device's.
- **H2 · `done` · Habits and streaks.** Migration for `habits` and `habit_logs` as in LIFE.md, with RLS and database tests; the built-in habits (Meditate, Gratitude, Journal, Run, Read) are created for a user on first open. Streak, longest streak, totals and per-day series in `packages/core`, pure, with thorough tests: time zones, daylight saving, weekly targets, rest days, gaps.
- **H3 · `done` · after H1 and H2 · Five tabs and a first Today.** Today, Do, Read, Practice, Numbers as in LIFE.md. Do holds Now, Categories (and the Idea map), Jobs and Dumps; Read holds Reading. Today shows the greeting, capture, the next three things, and today's habits to tick. Every old `#` link still lands somewhere sensible. Use D5's design if it's merged; otherwise the current styles.
- **M1 · `done` · after H3 · Meditate.** Timer (presets, warm-up, interval bells, Web Audio bells, wake lock, counts from the start time), sessions saved to `habit_logs`, a calendar of minutes per day, streak and totals; add a session by hand. Today's meditation streak opens it.
- **GR1 · `done` · after H3 · Gratitude.** "Three good things" card, saved privately, streak; read back past weeks.
- **J1 · `done` · after H3 · Journal.** Forms Diary, Affirmations, Short story, Free write; optional prompt of the day; word count; streak. Private: never sent to the sorter; a "sort this into tasks" button sends one entry only when tapped.
- **R1 · `done` · after M1, GR1 and J1 · Routines and reminders.** Morning and evening routines from the habits; the reminder strip and "2 of 4 done" on Today; evening order as in LIFE.md.
- **Q1 · `done` · after H3 · Quotes.** Kind `quote` in `packages/core` (text, author, source, link) so the sorter files quotes from dumps; a Quotes page in Read with quick paste; quote of the day (same on every device that day, least recently shown first, favourites more often) on Today.
- **PA1 · `done` · after H1 and H3 · Papers.** Edge Function that searches OpenAlex and arXiv for recent papers on the interests in `profiles`, ranks them with the existing embedding model, and stores one pick per day (`paper_picks`); Papers page in Read; save, skip and "more like this" feed back into the ranking. Network mocked in tests.
- **NW1 · `done` · after H1 and H3 · News.** Choose publishers (RSS or Atom URLs, with a few suggestions); an Edge Function reads the feeds a few times a day into a shared cache; headlines on Today and a News page in Read; save a headline to the reading list. Network mocked in tests.
- **WX1 · `done` · Rain and weather.** As in LIFE.md: an Edge Function `weather` (Buienradar five-minute rain for the Netherlands and Belgium, Open-Meteo elsewhere and for temperature, wind and 24 hours; cached; network mocked in tests), the Today tile with the two-hour rain chart and its sentence, and a detail view.
- **E1 · `done` · after R1 and Q1 · Morning picks and encouragement.** Article of the day from the reading list; the encouragement line from real numbers and the owner's quotes (templates); "This week in numbers" on Today.
- **B1 · `done` · after Q1 · Shelf.** Kind `book` (book, podcast, audiobook; want, reading, done); Shelf page in Read; a weekly suggestion with its reason, checked against Open Library or the Apple Podcasts directory so it's always a real title.
- **ST1 · `skipped` (owner decided not to use Strava) · Strava app.** The owner creates an API application at strava.com/settings/api and gives Claude the client id and secret for Supabase secrets.
- **ST2 · `skipped` (owner decided not to use Strava) · after ST1 and H2 · Strava.** Connect with Strava (OAuth through an Edge Function; tokens only on the server), sync runs into an `activities` table and `habit_logs`, weekly streak and km on Today, Strava's required button and mark.
- **K1 · `done` · after M1 · Numbers.** The Numbers tab: a chart per habit and area, 7 days, 30 days, 12 months, plain SVG; CSV export of every log.
- **K2 · `done` · after K1 and J1 · Weekly review.** On Sundays: the week's numbers and a short journal prompt.
- **W1 · `done` · after R1 · Notifications.** Morning reminder at the owner's time: web push (VAPID keys as secrets, subscriptions table, a scheduled Edge Function) and desktop notifications.

### Phase 6
- **S1 · `done` · Switch-over.** The new app moves to the root and the old app to `/classic/`.

### From using the live app (12 December)
Claude went through every screen signed in, at desktop and phone width, after the switch-over. These are in order of how much they get in the way. Don't change what the sorter does or the database unless the chunk says so.

- **U1 · `done` · Tasks count straight away.** The owner has 34 tasks waiting in "Just sorted" and none kept. `todoSections` and `isUrgent` (`lib/logic.ts`) only take reviewed items, so To do says "Nothing here yet" under Urgent and Today's "Next" says "Nothing pressing", while the real list sits unreviewed. Reviewing is optional from now on:
  - Open, unarchived tasks count whether reviewed or not: in Urgent, in the category groups, in Today's "Next" and in the category views. An unreviewed one has a small "New" mark and its Keep button stays on the row; editing it, ticking it done or moving it keeps it too.
  - The tray becomes a compact strip at the top of To do: "34 new from your dumps", the newest five with Keep and Remove, "Show all" and "Keep all". Ideas, notes, articles, quotes, books and jobs still wait there as now, since they don't belong in the task list.
  - On a phone a tray row is about 260 px tall (category, kind and details each on their own line); make the strip's rows one line plus a details toggle.
  - Tests in `apps/web/test/logic.test.ts` for the new rules (an unreviewed overdue task is urgent; an unreviewed idea is not in the groups).
- **PA2 · `done` · after PA1 · Papers finds nothing on the server.** Today's paper says "No new papers on your interests in the last month" every day, and `paper_picks` has never had a row. The same code run on the Windows PC with the owner's four interests finds 32 papers, all on topic (for example "Agentic AI red teaming framework in the military domain"). So on the Edge Function every OpenAlex request fails, arXiv's answer parses to nothing, and `searchPapers` returns an empty list instead of throwing, which reads as "none found".
  - Log per source and term: HTTP status or error name, and how many papers parsed. Counts and codes only, never the interests or titles.
  - Send a `User-Agent` naming Kuteos. Allow 12 s, and retry once after a 429 or 5xx (not after OpenAlex's `daily_budget` refusal, which lasts until midnight UTC).
  - arXiv: the query puts each whole interest in quotes, which matches almost nothing. Use the key words of each interest joined with AND, the interests joined with OR.
  - When every request failed, answer "Couldn't reach the paper sources right now" (a new status), not "none found". When the last 30 days find nothing, try the last 180 before giving up.
  - Tests with the network mocked, including OpenAlex failing while arXiv answers empty. Needs a function deploy, then check the logs.
  - Found while building it: since 13 February 2026 OpenAlex wants a free API key. Without one it allows a network about $0.10 of searches a day, and an Edge Function shares its network with every other Supabase project, so every OpenAlex search was refused. The key goes in the `OPENALEX_API_KEY` secret and is sent as a bearer token, never in a link. `mailto` is gone from OpenAlex's docs and from the code.
  - Also found live: once the searches worked, ranking hit the free plan's CPU limit (546 WORKER_RESOURCE_LIMIT) embedding ten whole abstracts. Now six papers, title and the first 600 characters, and embedding stops after 1 s with the best so far.
  - **Owner, once:** make a free account at https://openalex.org/signup, copy the key from https://openalex.org/settings/api-key, then run `npx supabase secrets set OPENALEX_API_KEY=<key> --project-ref yvlkkgaywihcjndfibca`. Until then Papers picks from arXiv alone.
- **PW1 · `done` (Gemini) · Phone width: no window wider than the screen.** Three times on 13 Dec a box ran off the iPhone screen: the Spotify card (#73) and the + window after two voice takes (#76, where Dump it and the close button were out of reach). Each time a `display: grid` box with no `grid-template-columns` grew to fit a one-line (`white-space: nowrap`) label, and a centred window then spilled off both edges.
  - At 390 px and 320 px wide, open every page and every window: search (⌘K), the item editor, New dump with a long pasted link and with the "2 takes added · last one 0:05" chip (in a browser without a mic, put that text in the chip with dev tools), the Idea map sheet, Jobs, Settings, Vakitler, Kaza, Read's sub-tabs. Nothing may be wider than the screen and every button must be reachable.
  - Quick check in the page: `[...document.querySelectorAll('main *, [role=dialog] *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1)`. The category and news chip rows (`.cat-tab`) scroll sideways on purpose; leave them.
  - Fix the same way: `grid-template-columns: minmax(0, 1fr)` on the grid, and an ellipsis or wrapping on the label. Layout only; nothing the app does changes. Site publish only.
  - Constrained single-column grids (`minmax(0, 1fr)`) across dialogs, Today, Vakitler/Kaza, Settings, Ideas, Jobs, and item editors; capped/ellipsized `.wx-chip`, `.voice-kept`, `.link-hint`, and `.namaz-place-name`; tightened `.subtabs` at `<= 360px` so all five Read sub-tabs fit at 320 px. Verified in headless Chrome across every route and modal at 390 px and 320 px with zero overflow.
- **GS1 · `done` (Gemini) · Spotify podcast picks that match the interest.** Live on 13 Dec, "Military psychology and decision-making under stress" brought up a productivity podcast. A long interest is also searched by its first three, then two, key words (`topicQueries` in `supabase/functions/spotify/spotify.ts`), and `listen` in `index.ts` keeps every show the shorter search returns.
  - Keep a show only if its name or description contains at least two of the interest's key words (one when the interest has only one), compared folded (lower case, no accents), as whole words or with a trailing "s". If a query's shows all fail, try the next shorter query; if none pass, show none for that interest. Fewer good picks beat unrelated ones.
  - Export the key-word list `topicQueries` already builds (for example `keyWords(topic)`) and use it for both.
  - Deno tests in `supabase/functions/spotify/tests/spotify_test.ts`: the productivity show is dropped, a military psychology show is kept, a one-word interest still works.
  - Needs the `spotify` function deployed, with `--no-verify-jwt` (see AGENTS.md).
  - Exported `keyWords` and added `matchesTopic` in `supabase/functions/spotify/spotify.ts` so `pickShows` keeps only podcasts matching at least two interest key words (one for single-word interests, folded whole word or trailing "s"), falling through to shorter queries or none when all fail; covered by Deno tests and deployed `spotify` (`--no-verify-jwt`).
- **B2 · `done` (Gemini) · after B1 · Better shelf suggestions.** This week's suggestion is "Treaty Occupationay Toxicology" (a misspelt Open Library record) "on Artificial intelligence in military and defence". The subject search in `shelf-suggest/suggest.ts` takes the first Open Library hit.
  - A book found by subject must share at least two of the interest's main words with its title or subjects, be in English, and have more than one edition or some ratings. Prefer books the AI names by title and author; fall back to a subject search only when that fails, and say nothing rather than suggest a poor match.
  - Tests with mocked Open Library answers, including the junk record above. Needs the `shelf-suggest` function deployed (the normal way, without `--no-verify-jwt`).
  - Added `topicWords` and `matchesSubjectBook` in `supabase/functions/shelf-suggest/suggest.ts` (requesting English + `subject,language,edition_count,ratings_count` from Open Library) so subject-search books must match at least two interest main words in title/subjects, be in English, and have `edition_count > 1` or `ratings_count > 0`; ranked AI title+author picks first and returned null rather than a poor match; added mocked Open Library tests and deployed `shelf-suggest`.
- **T2 · `done` (Gemini, on the Mac) · after U1 · A shorter Today.** On a phone the dump box is the fifth thing down. The evening practices show four times: the "0 of 2 evening practices" pill, the Gratitude and Journal cards, the streak chips, and the "Habits today" list. "Today in numbers" and "This week in numbers" sit apart with overlapping figures.
  - Order: greeting, dump box, Next (with "34 new to check" when there are some), the routine's open practices as cards (streak on each card), then one numbers row with today and this week together.
  - Drop the separate streak chip row; the "Habits today" list moves to Practice, which already has it. Rename "All of Now" to "All of To do".
  - Keep every block's data as it is; this is layout only. Update the Today tests that look for removed text.
  - Already done by Gemini's Today design pass (merged with #53): the streak chips are gone, the link reads "All to-dos", and Weather with the quote, Next with Habits, and the article with News sit in pairs on wide screens. Still to do: the dump box near the top on a phone (in the evening it comes after the practice cards and "Today in numbers"); the new-items tray now shows on Today too, so keep it to the short strip there or link to To do instead; one numbers row; Habits today off Today.
- **VF1 · `done` (Gemini, on the Mac) · Small visual fixes.** The look only, nothing the app does:
  - The Do tab's count badge sits on top of its icon and label in the desktop header.
  - Jobs and the Idea map use a wider page than the other screens, so the header jumps sideways when you open them.
  - The Quotes and Shelf add forms are indented from their heading and narrower than the list below.
  - Rain's place field is a plain grey box in dark mode; style it like the other fields, and make "Use my location" look like a button.
  - At 390 px the Read sub-tabs run off the right edge ("Shelf" is hidden) with no hint they scroll. Make all five fit, or fade the edge.
  - Weekly review opens on last week; on the last day of a week, or once this week has some numbers, open on this week.
- **SR1 · `done` (Gemini, unasked, merged after review) · Quick search.** ⌘K or Ctrl K, `/`, or the search button in the header opens a search across tasks, categories, dumps and pages, all on the device (`lib/search.ts`, `SearchModal.tsx`). Journal and gratitude entries are left out on purpose.
- **GM1 · `done` (Gemini on the Mac, pushed and published straight to kuteos-2, reviewed after) · Editorial Today and a black and white theme.** Today is a quote line, the greeting with a weather chip, urgent to-dos, news with thumbnails (the news function fetches them) and the paper of the day; capture moved to a floating + that opens a New dump window. Every habit can be ticked by hand. Meditate has five synthesized bells, interval modes and ambient sound, and plays on with the iPhone screen locked. Review fixes: the + is hidden on To do and Meditate, short labels no longer break on a phone, the weather chip never sticks on "Checking rain…", and Today waits half an hour after a day with no paper before searching again.
- **OW1 · `done` (owner's list, 13 Dec) · To do first, calmer Meditate, fewer tabs.** To do opens with an "Add a to-do" bar: the task is saved at once, already kept, with an optional category, due date and urgent flag; dumping is the link under it and opens the New dump window. Shared text kept for the dump box opens that window too. After a recording, the dump box shows a small "voice note kept" tag instead of an audio player. Today shows the quote under the greeting. Numbers moved behind the account button, as a sub-tab of Settings (`#numbers` still works). The Gratitude page is gone: its habit is ticked by hand, and `#gratitude` opens Practice; past entries stay in the database and in Numbers. Meditate is now a dial with length presets and one Begin button, bells and sounds folded away, breathing rings while sitting, a stats strip and a round-day calendar.
- **OW2 · `done` (owner's list, 13 Dec) · Gratitude tab, in Turkish.** A fifth tab, Gratitude, opens on Vakitler: the time left to Ramadan (or the day of Ramadan with sahur and iftar), the next prayer with a live countdown, the Gregorian and Hijri date, the six times with the next one lit, and the kıble saati. The place is chosen on the page: a Diyanet city (country, province, district) gives Diyanet's official times, read by the new `namaz` function from namazvakitleri.diyanet.gov.tr and kept on the device for the year; or "Konumumu kullan" / a city search works the times out on the device with Diyanet's method (`lib/namaz.ts`, checked against Diyanet's İstanbul and Bruksel tables). Each time can be moved by up to 30 minutes. Kıble has a compass that turns with the phone and goes green when facing the Kaaba, and an OpenStreetMap map with the qibla line. Dini Günler lists Diyanet's religious days for 2026–2029 (`lib/diniGunler.ts`) and adds them to a calendar: `kuteos.com/dini-gunler.ics` is built from the same table for webcal, Google and Outlook subscriptions, or shared as a file. The pages and their sub-tabs are in Turkish; the rest of the app stays English.
- **OW3 · `done` (owner's list, 13 Dec) · Kaza takibi and kerahat vakitleri.** Gratitude gets a fourth sub-tab, Kaza: the missed prayers still to make up for Sabah, Öğle, İkindi, Akşam and Yatsı, with − and +, a typed number, "Tümünü 1 Azalt/Artır", the total and the last change. The counts are one private row per user (`kaza_counts`), changed only by adding through `kaza_add` so taps on two devices both count, never below 0; the device keeps a copy. Vakitler lists the day's kerahat vakitleri as Diyanet's fatwa gives them (45 minutes after sunrise, 10 before öğle, 45 before akşam) and says when now is one.
- **OW4 · `done` (owner's list, 13 Dec) · To do, Practice, idea map, jobs feed, faster tabs.** To do: the tray of new items from dumps moved to the bottom; the add bar shows its category, date and urgent chips as soon as it is tapped, with a quiet "AI sort" switch (kept per device) that sends the to-do through the sorter instead; each open row has an Urgent button where Keep was (it pins, so the row shows on Today), and the editor says "Move to Urgent". Practice opens on Meditate, Habits last (`#habits`). Tabs: every page loads while idle after start (`lib/lazyView.tsx`), so the first open of a tab no longer shows "Loading…" for React's ~300 ms reveal throttle. Idea map rebuilt with cards in category groups, lines measured from the cards (dashed for suggested links), search, "New idea" (`addIdea`), and a side panel or phone sheet. Jobs: "From your job search" shows roles the owner's daily job search routine sends with a feed key (`job_leads`, `job_feed_keys`, `job_feed_import`; only the key's hash is stored), each one tap from the board or "not for me". Shelf: Spotify links on books and the weekly pick (a search link; no API yet, Spotify's dev mode now needs Premium).
- **OW5 · `done` (owner's list, 13 Dec) · Spotify on the Shelf; new-window links in the desktop app.** Read → Shelf gets "On Spotify" (`components/Listen.tsx`): audiobooks of the Want and Reading books, episodes about them, podcasts for the interests in Settings, from the owner's own account. Sign-in is PKCE through the `spotify` function (deployed `--no-verify-jwt`; tokens in `spotify_tokens`, service role only), ending on `/spotify-done.html`. Client ID set, migration and function live 13 Dec (owner connected). Searches send no `market` (from_token gave 403 on every search); long interests are searched by their first three, then two, key words. The ID goes in `supabase/functions/spotify/spotify.ts` and the function and migration are live (see its README). Desktop: `on_new_window` hands target=_blank and window.open links to the browser; Tauri's default dropped them (found by the Mac session). Needs new installers.
- **OW6 · `done` (owner's report, 13 Dec) · Second voice take, and the + window's old dump.** A second voice take on the iPhone wrote nothing: the speech plugin keeps one engine and request for all sessions, and the first take's last result (after stop) reset the second's. `appSpeech.ts` now ends a stopped session only on the plugin's own last "stopped" (keeping the last words; 1.8 s backstop) and starts a session only after the one before has ended. A take that adds no words now says so (`NO_WORDS`), since the sorter reads only the words in the box; the kept tag counts takes. The + window showed the last saved dump again: it closes in the same update as the save, so the draft effect never ran; `submit` now clears the draft itself.
- **OW7 · `done` (owner's report, 13 Dec) · One link, one place; each page its own new items.** A saved product link became a to-do and an article, because a task had nowhere to keep a link. Tasks now have `url` (`task_url` in the sorter's wire format; contract regenerated), the sorter's link rule says one link is one item in the one place it belongs unless the owner's words ask for more, and to-do rows show an open-link button. "New from your dumps" is now per page (`Tray kinds`, `KIND_PLACES` in logic.ts): To do lists only new to-dos plus one line saying where the rest are waiting (Read, Quotes, Shelf, Jobs, Ideas, Categories), so a quote no longer shows on To do and deleting there can't remove it from Quotes. Today's "new to check" counts to-dos only. Needs `process-capture` redeployed for the sorter part.
- **OW8 · `done` (owner's list, 13 Dec) · Pull to refresh, sync catch-up, tighter Spotify picks, voice backup.** On a touch screen, pulling down at the top of any page refreshes the app (`PullToRefresh.tsx`, `lib/pull.ts`): it looks for a new version, then reloads; never while a window is open, in a field or on a sideways swipe. The habit, gratitude and journal channels refresh when they rejoin after a drop. A Spotify pick must mention the interest's first key word (GS1 let a productivity show through on "decision making" and "stress"). Voice dumps without words are written out by Gemini in `process-capture` (`transcribe.ts`; audio type, then the same container as video) and the words kept on the dump; in the app a take without words is saved as its own voice dump instead of being dropped. Security check of the Spotify sign-in and the job feed found nothing to fix. Needs `process-capture` and `spotify` deployed.
- **GY1 · `done` (14 Dec, needs `20261213220000_gym.sql` applied) · Gym: a weekly routine and today's workout.** Built as `views/GymView.tsx`, `components/GymTile.tsx`, `lib/gym.ts` (sums) and `lib/gymSync.ts` (synced like Kaza: fetched on use and on return, kept on the device). The routine is one jsonb row per user (`gym_routines.days`, seven sessions) rather than two tables; sets are `gym_sets`, unique per day, exercise and set. Kilograms only. For gym goers. Practice gets a Gym sub-tab (after Meditate; Habits stays last).
  - **Routine:** each weekday is a session (Push, Pull, Legs, Rest…) made of exercises with target sets × reps and a weight. Start from a template (Push/Pull/Legs, Upper/Lower, Full body three times a week) and edit anything.
  - **Today's workout:** today's session as a list of exercises and their sets. Tap a set to log reps and weight, filled in from last time; a rest timer between sets with Meditate's bells; Finish ends the session. Each exercise shows last time's numbers and its best.
  - **Elsewhere:** Today shows "Today: Push · 5 exercises" (or "Rest day") linking to Gym; finishing a session ticks a habit named Gym if there is one; Numbers gets each lift's best over time.
  - **Data:** a migration with `workout_days` (user, weekday, name), `workout_exercises` (day, order, name, sets, reps, weight) and `workout_sets` (user, date, exercise, set, reps, weight), each its owner's only (RLS as for habits), synced like habits. Tests for the migration's privacy and for the logic: today's session in the profile's time zone, filling in from last time, the best lift.
  - **Logged by dump (done 14 Dec):** a dump such as "legs today, squats 3×5 at 80" comes back from the sorter as `gym_sets` (exercise, sets, reps, weight_kg, done_on; named as in the routine, which is in the context as `<gym_routine>`) and is saved to `gym_sets` after the dump, numbered after that day's sets; the app shows "Logged N sets on the Gym page". Needs `process-capture` deployed.
- **WE1 · `done` (Gemini) · A Weekend tab: parties and culture near you.** A new top tab, Weekend, with two lists for the coming Friday to Sunday: **Parties** (club nights, DJ sets, concerts, festivals) and **Culture** (exhibitions, museums, theatre, film, talks, classical).
  - Each event: name, venue, day and time, price if known, why it matches, and a link to its page. **Save** makes a to-do with the date and link (task `url`); **Not for me** hides it.
  - The city is typed on the page (the device's location never leaves it), with short interest chips for each list (techno, jazz, contemporary art, theatre in English…).
  - Found by a new `weekend` function and kept in a table, so the tab opens at once: a fresh look each Thursday morning and with "Look again". Only the city and the interests go out; links must be https; past events drop off.
  - The header gets a sixth tab: check it at 320 px (PW1); on a phone the Gratitude tab may need to show its icon only.
  - **Source (owner's choice, 13 Dec): Gemini with Google Search grounding**, using the existing `GEMINI_API_KEY` and the sorter's model. Ask for events as JSON (name, venue, start, price, link, why it matches); keep only events whose link came from the grounding sources or is https on the venue's or a ticket site's domain, dated within the weekend in the profile's time zone. One look per list per week (Thursday morning) and on "Look again", at most a few a day; mock Gemini in the Deno tests. Needs the `weekend` function deployed and a migration applied.
  - Added migration `20261214000000_weekend.sql` (`weekend_prefs`, `weekend_events`, `weekend_looks`, `weekend_usage`, `take_weekend_slot`, RLS + PGlite tests), `supabase/functions/weekend` (Gemini with `google_search` grounding, grounded/venue/ticket `https://` link check, Thursday-morning local auto-refresh, daily cap, mocked Deno tests), the `Weekend` tab (`#weekend` / `#culture`, `WeekendView.tsx`, `lib/weekend.ts`, localStorage instant cache, typed-only city & interest chips, Save to To do with `due_on` + `data.url`, Not for me with Undo), and 6-tab bar layout (Gratitude icon-only on phones/narrow widths, full labels at 860 px+; verified in headless Chrome at 320 px, 390 px, 720 px, 860 px, and 1024 px with zero overflow). Needs migration `20261214000000_weekend.sql` applied and `weekend` function deployed.
  - **Overview** (the owner's ask, by Claude): the tab opens on an Overview of saved events from both lists, by day. Saving an event adds a to-do, "Buy tickets: …" ("Get tickets" when free), due the day before; the Overview ticks it off and Remove deletes it if still open.
  - **Today card** (owner's ask, by Claude, 14 Dec): "This weekend" on Today lists the saved events (up to three, then "+N more"), with "2 saved · 1 ticket to get" and each one's ticket state; nothing shows until something is saved. It reads the saved events from the server; no event search runs from Today.
  - **Links that work** (owner's report, by Claude, 14 Dec): 7 of 16 links led to "page not found", because Gemini only sees Google's redirect links and writes the right site with a made-up path. `weekend/links.ts` now fetches every link (plain GETs, no paid API). A broken one (404/410, a "not found" title, a deep link bounced to the front page, a site that doesn't resolve) is replaced by the real page Google found, a matching link on the site's home page, or the home page; else the event is dropped. Bot walls and timeouts keep their link. Once a weekend per device, opening Weekend rechecks the stored links the same way (`check_links`), and a saved event's to-do gets the repaired link.
  - **Right page, wrong event** (14 Dec): a saved Candlelight concert linked to a real Fever page for a dinner in Porto (a made-up id). A deep link whose title, og:title and first heading share no word with the event's name, yet name three other things, now counts as broken and is repaired the same way.
- **SB1 · `done` (Gemini, reviewed by Claude, 14 Dec) · Newsletters.** Settings takes a bare Substack address (made into its `/feed`) and imports an OPML list; up to 40 feeds. Read → News gets All, News and Newsletters chips when both kinds are followed, and a saved headline keeps its summary. `papers`, `shelf-suggest` and `spotify` share one interest parser (`_shared/interests.ts`) that drops ORCID iDs, so they are never sent to Gemini or Spotify. Review fix: a leading number such as "1.5 degree warming" is no longer read as a list number.
