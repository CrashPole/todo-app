# Instructions for Gemini (Google Antigravity)

**The nightly runs have stopped** (owner's decision, 14 Dec 2026). Don't use any part of the old nightly flow:
- no "continue Kuteos" runs taken from a queue;
- no `nightly` branch, no lock script (`scripts/nightly-lock.mjs`), no run reports or draft pull requests from runs;
- the old plan file is now [docs/WORKLOG.md](docs/WORKLOG.md), a record of what was built. Don't take work from it.

If the owner says "continue Kuteos", tell them the nightly runs have stopped and ask what they want built.

## Working on Kuteos now
Build only what the owner asks for in the chat. Claude, in the "Kuteos (Windows)" thread, reviews, merges and publishes.

1. **Start from the live code:** `git fetch origin --prune`, then `git checkout -B gemini/<short-name> origin/kuteos-2`.
2. **Build it with tests.** Before the checks, set your own Deno cache in the same terminal: `$env:DENO_DIR = "$PWD/node_modules/.cache/deno"` in PowerShell on Windows, or `export DENO_DIR="$PWD/node_modules/.cache/deno"` in zsh on the Mac, so you don't share Claude's Deno cache. All four must pass: `npm test`, `npm run test:functions`, `npm run check:functions`, `npm run build`.
3. **Push your branch** (`git push -u origin HEAD`) and open a pull request into `kuteos-2`, titled `Gemini: <what it does>`.
4. **Tell the owner** in plain words what you built, what you tested and what is left, including any function to deploy or migration to apply.

## Never
This computer is signed in to GitHub and to the live Supabase project, so commands here can change the real app. Never:
- merge a pull request, or push to any branch except your own `gemini/…` branches
- run any `supabase` command, or anything that publishes (`deploy:site`, `gh-pages`)
- delete branches, force-push, or discard work you didn't make
- run `sorter:samples` or anything else that calls a paid API, or commit secrets: the repository is public
