# Instructions for Gemini (Google Antigravity)

These are for Gemini in Antigravity. Claude follows [docs/NIGHTLY.md](docs/NIGHTLY.md) directly.

Claude plans, reviews, merges and publishes Kuteos. You build the next piece when Claude's usage has run out. When the owner says **"continue Kuteos"**, do one run:

1. Run `git fetch origin`, then read `docs/NIGHTLY.md` from `origin/kuteos-2` (`git show origin/kuteos-2:docs/NIGHTLY.md`).
2. In its queue, take the first chunk marked `gemini` whose dependencies are done, or else the first `todo` one.
3. Follow its "Rules" and "Each run" sections exactly, as machine `gemini`, with these differences:
   - **Any time of day.** Skip the "Night only" step.
   - **No usage check.** Ignore "Usage budget". Build one chunk, then stop. The review backlog limit still applies.
   - **Your own Deno cache.** Before the checks, run `$env:DENO_DIR = "$PWD/node_modules/.cache/deno"` in the same PowerShell terminal. Sharing the cache with Claude may be what broke the function tests once.
   - **Reports** start with "## Gemini run".
4. Finish by telling the owner, in plain words, what you built, what you tested and what is left.

Design chunks can change `docs/DESIGN.md`, `docs/design/` and, from D3, the app's look. They must not change what the app does.

If the queue has no `gemini` or `todo` chunk you can build, change nothing, release the lock and say so. Don't invent work: ask the owner to have Claude plan more, or to tell you what to build.

## Until 19:20 UTC on 13 Dec 2026: publish your own work
Claude's usage is out until then, and the owner wants your chunks live without waiting for a review. Until that time (check with `date -u`), each run changes like this. The lock still applies: acquire it first, release it last.
1. **Work from `kuteos-2`, not `nightly`.** Instead of steps 3 and 4 of "Each run", start a branch from the live code: `git fetch origin --prune`, then `git checkout -B gemini-<id> origin/kuteos-2`. Skip the review backlog check in step 6.
2. **Build and check** as usual: all four checks must pass (`npm test`, `npm run test:functions`, `npm run check:functions`, `npm run build`).
3. **Set the chunk to `done`** in docs/NIGHTLY.md with one line on what changed, in the same commit, titled `Gemini <id>: <title>`.
4. **Push it live:** `git push origin HEAD:kuteos-2`. Never force. If the push is refused, run `git fetch origin`, `git rebase origin/kuteos-2`, run the checks again, then push.
5. **Publish the site:** `npm run deploy:site`. Then check that kuteos.com serves the `assets/index-*.js` named in `apps/web/dist/index.html`. Settings ends with a version line that shows the commit.
6. **If the chunk changed an Edge Function, deploy that one function:** `npx --yes supabase functions deploy <name> --project-ref yvlkkgaywihcjndfibca --use-api --yes`, adding `--no-verify-jwt` for `spotify` and `push-reminders` only. No other `supabase` command: no `db push`, `secrets`, `link` or `login`. A chunk that needs a migration stops before pushing and says so.
7. **Tell the owner** what is live and what to try. No pull request or PR comment is needed. Claude reviews the pushed commits afterwards.

Everything under "Never" that this section doesn't allow still holds: no force-push, no deleting branches, no merging pull requests, no `sorter:samples`, no secrets. After 19:20 UTC, or as soon as the owner says Claude is back, follow the normal rules again.

## Never
This computer is signed in to GitHub and to the live Supabase project, so commands here can change the real app. Never:
- merge a pull request, or push to any branch except `nightly`
- run any `supabase` command, or anything that publishes (`deploy:site`, `gh-pages`)
- delete branches, force-push, or discard work you didn't make
- work without holding the lock, even for a small change
