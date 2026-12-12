-- Shelf: the suggestion of the week (B1).
--
-- One pick per user per week (the Monday it starts, in the owner's time zone): a book,
-- podcast or audiobook with the reason it was picked. The shelf-suggest Edge Function
-- writes it, as the signed-in user, only after finding the title in Open Library or the
-- Apple Podcasts directory, so `url` always points at the real thing. The books
-- themselves are ordinary items of kind `book`; this table holds only the suggestion.

create table public.shelf_picks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The Monday the week starts.
  week        date not null check (extract(isodow from week) = 1),
  format      text not null check (format in ('book', 'podcast', 'audiobook')),
  title       text not null check (length(btrim(title)) between 1 and 300),
  creator     text check (creator is null or length(creator) <= 300),
  reason      text not null check (length(btrim(reason)) between 1 and 500),
  -- Where it was found, so the owner can check it.
  source      text not null check (source in ('openlibrary', 'itunes')),
  url         text not null check (url ~ '^https://' and length(url) <= 1000),
  cover_url   text check (cover_url is null or (cover_url ~ '^https://' and length(cover_url) <= 1000)),
  created_at  timestamptz not null default now(),
  unique (user_id, week)
);

alter table public.shelf_picks enable row level security;

-- No updates: a new suggestion replaces the old one (delete, then insert).
create policy "Own shelf picks" on public.shelf_picks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.shelf_picks from anon, authenticated;
grant select, insert, delete on public.shelf_picks to authenticated;
