-- News (NW1): a shared cache of the RSS and Atom feeds people follow.
--
-- One row per feed address, shared by everyone who follows it, so a feed is read at most every
-- few hours however many people follow it. Only the `news` Edge Function writes here, with the
-- service role. A signed-in user can read the rows of feeds on their own profile
-- (profiles.news_feeds) and nothing else.

create table public.news_feed_cache (
  url         text primary key check (url ~* '^https?://' and length(url) <= 2000),
  title       text check (title is null or length(title) <= 300),
  site        text check (site is null or (site ~* '^https?://' and length(site) <= 2000)),
  -- [{ title, url, published, summary }], newest as the feed gives them, at most a few dozen.
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  fetched_at  timestamptz not null default now(),
  -- Why the last read failed, in words the user can see; the last good items stay.
  error       text check (error is null or length(error) <= 300),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger news_feed_cache_updated_at before update on public.news_feed_cache
  for each row execute function public.set_updated_at();

alter table public.news_feed_cache enable row level security;

create policy "Feeds I follow" on public.news_feed_cache for select to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.user_id = (select auth.uid()) and p.news_feeds ? news_feed_cache.url
  ));

revoke all on public.news_feed_cache from anon, authenticated;
grant select on public.news_feed_cache to authenticated;
grant select, insert, update, delete on public.news_feed_cache to service_role;
