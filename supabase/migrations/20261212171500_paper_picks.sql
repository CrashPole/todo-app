-- Papers: one research paper picked for the owner each day (PA1).
--
-- The `papers` Edge Function searches OpenAlex and arXiv for recent papers on the
-- research interests in `profiles`, ranks them with the built-in gte-small embeddings,
-- and inserts one row per user per local day, with the caller's JWT (so RLS applies).
-- The owner's save, skip or "more like this" is stored on the row and steers later picks:
-- the function compares new candidates with the embeddings of earlier picks.
--
-- Everything but the feedback columns is written once by the function; the app can only
-- change the feedback (and the reading-list item a saved paper became).

create table public.paper_picks (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The owner's own calendar day, in the time zone from their profile.
  local_date    date not null,
  source        text not null check (source in ('openalex', 'arxiv')),
  -- Stable id at the source (OpenAlex W-id, arXiv id), or the DOI when there is one.
  source_id     text not null check (length(source_id) between 1 and 300),
  title         text not null check (length(btrim(title)) between 1 and 1000),
  authors       text[] not null default '{}' check (coalesce(array_length(authors, 1), 0) <= 20),
  venue         text check (length(venue) <= 300),
  abstract      text check (length(abstract) <= 5000),
  -- Only web links: the app opens this in a new tab.
  url           text not null check (url ~* '^https?://' and length(url) <= 2000),
  published_on  date,
  open_access   boolean not null default false,
  score         real,
  embedding     extensions.vector(384),
  feedback      text check (feedback in ('saved', 'skipped', 'more')),
  feedback_at   timestamptz,
  -- The reading-list item made when the paper was saved.
  item_id       uuid,
  created_at    timestamptz not null default now(),
  unique (user_id, local_date),
  -- The same paper is never picked twice for one person.
  unique (user_id, source_id),
  -- A saved paper can only point at the owner's own item.
  foreign key (item_id, user_id) references public.items (id, user_id) on delete set null (item_id)
);

create index paper_picks_feedback on public.paper_picks (user_id) where feedback is not null;

alter table public.paper_picks enable row level security;

create policy "Own paper picks" on public.paper_picks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.paper_picks from anon, authenticated;
grant select, insert, delete on public.paper_picks to authenticated;
grant update (feedback, feedback_at, item_id) on public.paper_picks to authenticated;
