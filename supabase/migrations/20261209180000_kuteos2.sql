-- Kuteos 2: brain dumps (captures), the items sorted out of them, categories,
-- links between items, and a log of the user's corrections.
--
-- Lives next to the classic app's tables (todos, grocery_shares, guest_shares),
-- which this migration does not touch. Every row belongs to one user and Row Level
-- Security only lets that user see or change it.

create extension if not exists vector with schema extensions;

-- Keeps updated_at current on every update.
create or replace function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- categories: Work, Business ideas, ... plus reading categories for articles.
-- ---------------------------------------------------------------------------
create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 60),
  colour      text,
  icon        text,
  scope       text not null default 'life' check (scope in ('life', 'reading')),
  status      text not null default 'active' check (status in ('active', 'suggested', 'archived')),
  sort        integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, user_id)
);
create unique index categories_unique_name on public.categories (user_id, scope, lower(btrim(name)));

-- ---------------------------------------------------------------------------
-- captures: one row per brain dump (typed, spoken, or a shared link). The raw
-- input is always stored first; the sorter fills in transcript/summary later.
-- ---------------------------------------------------------------------------
create table public.captures (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id     uuid,
  source        text not null check (source in ('text', 'voice', 'link', 'share')),
  raw_text      text,
  url           text,
  audio_path    text,
  transcript    text,
  summary       text,
  status        text not null default 'queued'
                check (status in ('queued', 'transcribing', 'sorting', 'done', 'failed')),
  error         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  processed_at  timestamptz,
  unique (id, user_id),
  -- An offline device retrying an upload reuses its client_id, so it can't create a duplicate.
  unique (user_id, client_id),
  check (raw_text is not null or url is not null or audio_path is not null)
);
create index captures_recent on public.captures (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- items: tasks, ideas, notes, articles, jobs ... (kinds live in packages/core,
-- not in a database enum, so adding a kind needs no migration).
-- ---------------------------------------------------------------------------
create table public.items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  capture_id   uuid,
  kind         text not null check (kind ~ '^[a-z][a-z0-9_]*$'),
  title        text not null check (length(btrim(title)) > 0),
  body         text,
  category_id  uuid,
  status       text not null,
  due_on       date,
  person       text,
  priority     text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  data         jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  reviewed     boolean not null default false,
  pinned       boolean not null default false,
  embedding    extensions.vector(384),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  done_at      timestamptz,
  unique (id, user_id),
  -- The composite keys stop an item pointing at another user's capture or category.
  foreign key (capture_id, user_id)  references public.captures (id, user_id)   on delete set null (capture_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id)
);
create index items_by_status   on public.items (user_id, status);
create index items_by_category on public.items (user_id, category_id);
create index items_by_kind     on public.items (user_id, kind);
create index items_unreviewed  on public.items (user_id, created_at desc) where not reviewed;
create index items_by_capture  on public.items (capture_id);
create index items_embedding   on public.items using hnsw (embedding extensions.vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- item_links: connections between items, suggested by the sorter or made by hand.
-- ---------------------------------------------------------------------------
create table public.item_links (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  from_item   uuid not null,
  to_item     uuid not null,
  reason      text,
  source      text not null default 'user' check (source in ('ai', 'user')),
  created_at  timestamptz not null default now(),
  check (from_item <> to_item),
  foreign key (from_item, user_id) references public.items (id, user_id) on delete cascade,
  foreign key (to_item, user_id)   references public.items (id, user_id) on delete cascade
);
-- One link per pair, whichever way round it was made.
create unique index item_links_pair
  on public.item_links (user_id, least(from_item, to_item), greatest(from_item, to_item));
create index item_links_to on public.item_links (to_item);

-- ---------------------------------------------------------------------------
-- item_events: the user's corrections (moved category, changed kind, ...). The
-- sorter reads recent ones so it learns the user's habits.
-- ---------------------------------------------------------------------------
create table public.item_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  item_id     uuid,
  item_title  text,
  field       text not null,
  old_value   jsonb,
  new_value   jsonb,
  created_at  timestamptz not null default now(),
  foreign key (item_id, user_id) references public.items (id, user_id) on delete set null (item_id)
);
create index item_events_recent on public.item_events (user_id, created_at desc);

create trigger categories_updated_at before update on public.categories
  for each row execute function public.set_updated_at();
create trigger captures_updated_at before update on public.captures
  for each row execute function public.set_updated_at();
create trigger items_updated_at before update on public.items
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: each user only ever sees and changes their own rows.
-- ---------------------------------------------------------------------------
alter table public.categories  enable row level security;
alter table public.captures    enable row level security;
alter table public.items       enable row level security;
alter table public.item_links  enable row level security;
alter table public.item_events enable row level security;

create policy "Own categories" on public.categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own captures" on public.captures for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own items" on public.items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own links" on public.item_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own events" on public.item_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on
  public.categories, public.captures, public.items, public.item_links, public.item_events
  to authenticated;
revoke all on
  public.categories, public.captures, public.items, public.item_links, public.item_events
  from anon;

-- ---------------------------------------------------------------------------
-- Related-item search for the sorter and the "related" panel. Runs as the
-- calling user, so RLS limits it to their own items.
-- ---------------------------------------------------------------------------
create or replace function public.match_items(
  query_embedding extensions.vector(384),
  match_count integer default 12,
  min_similarity double precision default 0.3
)
returns table (id uuid, kind text, title text, category_id uuid, similarity double precision)
language sql stable
security invoker
set search_path = public, extensions
as $$
  select i.id, i.kind, i.title, i.category_id, 1 - (i.embedding <=> query_embedding) as similarity
  from public.items i
  where i.embedding is not null
    and 1 - (i.embedding <=> query_embedding) >= min_similarity
  order by i.embedding <=> query_embedding
  limit least(match_count, 50)
$$;
revoke execute on function public.match_items(extensions.vector, integer, double precision) from anon, public;
grant execute on function public.match_items(extensions.vector, integer, double precision) to authenticated;

-- ---------------------------------------------------------------------------
-- Live updates between devices (Supabase Realtime respects RLS).
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.categories, public.captures, public.items, public.item_links;

-- ---------------------------------------------------------------------------
-- Voice dumps: private bucket, one folder per user ("<user id>/<file>").
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice', 'voice', false, 52428800,
        array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav', 'audio/x-m4a', 'audio/aac'])
on conflict (id) do nothing;

create policy "Own voice files: read" on storage.objects for select to authenticated
  using (bucket_id = 'voice' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own voice files: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'voice' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own voice files: change" on storage.objects for update to authenticated
  using (bucket_id = 'voice' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own voice files: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'voice' and (storage.foldername(name))[1] = (select auth.uid())::text);
