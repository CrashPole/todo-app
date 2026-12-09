# Kuteos

Personal life organiser — tasks, lists (grocery, reading, guests), notes, calendar, news — live at [kuteos.com](https://kuteos.com).

Plain JavaScript (no framework), built with Vite, data synced through Supabase.

## Run it

```bash
npm install
npm run dev       # local dev server
npm run build     # production build in dist/
npm run deploy    # build and publish dist/ to the gh-pages branch (kuteos.com)
```

## Layout

| Path | What it is |
| --- | --- |
| `src/main.js` | App shell: start-up, sign-in state, sidebar, saving and sync, plugins, focus mode |
| `src/state.js` | Data shape, local storage, Supabase load/save, shared-list storage |
| `src/views/` | One file per page (`home`, `todo`, `lists` → `grocery`/`books`/`guests`, `notes`, `calendar`, `archive`, `news`, `settings`, `auth`) |
| `src/bulk-import.js` | "Bulk import" dialog and its keyword sorter |
| `src/lib/` | Small helpers (Supabase client, ids, dates, confirm dialog, logo) |
| `src/style.css` | All styles |
| `public/` | Icons and `CNAME` (keeps the kuteos.com domain on deploy) |

## Supabase tables

- `todos` — one row per user: `user_id`, `state` (the whole app state as JSON), `updated_at`
- `grocery_shares` — shared grocery lists by link: `token`, `name`, `items`, `updated_at`
- `guest_shares` — shared guest lists by link: `token`, `owner_id`, `event_name`, `guests`, `updated_at`
- Edge Function `rss-proxy` — fetches RSS feeds for the News page

## History

The source for the April 2026 version was lost; `src/` was rebuilt on 9 December 2026 from the
compiled site on the `gh-pages` branch. It behaves the same as that version.
