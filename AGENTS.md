# Instructions for Gemini (Google Antigravity)

These are for Gemini in Antigravity. Claude follows [docs/NIGHTLY.md](docs/NIGHTLY.md) directly.

Claude plans, reviews, merges and publishes Kuteos. You build the next piece when Claude's usage has run out. When the owner says **"continue Kuteos"**, do one run:

1. Run `git fetch origin`, then read `docs/NIGHTLY.md` from `origin/kuteos-2` (`git show origin/kuteos-2:docs/NIGHTLY.md`).
2. Follow its "Rules" and "Each run" sections exactly, as machine `gemini`, with these differences:
   - **Any time of day.** Skip the "Night only" step.
   - **No usage check.** Ignore "Usage budget". Build one chunk, then stop. The review backlog limit still applies.
   - **Your own Deno cache.** Before the checks, run `$env:DENO_DIR = "$PWD/node_modules/.cache/deno"` in the same PowerShell terminal. Sharing the cache with Claude may be what broke the function tests once.
   - **Reports** start with "## Gemini run".
3. Finish by telling the owner, in plain words, what you built, what you tested and what is left.

If the queue has no `todo` chunk you can build, change nothing, release the lock and say so. Don't invent work: ask the owner to have Claude plan more, or to tell you what to build.

## Never
This computer is signed in to GitHub and to the live Supabase project, so commands here can change the real app. Never:
- merge a pull request, or push to any branch except `nightly`
- run any `supabase` command, or anything that publishes (`deploy:next`, `deploy:classic`, `gh-pages`)
- delete branches, force-push, or discard work you didn't make
- work without holding the lock, even for a small change
