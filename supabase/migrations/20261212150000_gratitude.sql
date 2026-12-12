-- Gratitude: the "three good things" entries (GR1).
--
-- One private entry per user per local day, one to three short lines. Never sent to the
-- sorter, to embeddings or to any outside service: nothing reads this table but its owner.
-- Saving an entry logs the built-in Gratitude habit (habit_logs.ref_id = the entry's id).

-- A check constraint can't hold a subquery, so the line rules live in a small function.
create function public.gratitude_lines_ok(lines text[]) returns boolean
  language sql immutable set search_path = '' as $$
  -- An empty array has no dimensions (null), and a check passes on null: so coalesce.
  select coalesce(
    array_ndims(lines) = 1
    and array_length(lines, 1) between 1 and 3
    and not exists (
      select 1 from unnest(lines) as l where l is null or btrim(l) = '' or length(l) > 280
    ),
    false)
$$;
revoke all on function public.gratitude_lines_ok(text[]) from public, anon;
grant execute on function public.gratitude_lines_ok(text[]) to authenticated;

create table public.gratitude_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The owner's own calendar day, so it never depends on the server's time zone.
  local_date  date not null,
  lines       text[] not null check (public.gratitude_lines_ok(lines)),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, local_date)
);

create trigger gratitude_entries_updated_at before update on public.gratitude_entries
  for each row execute function public.set_updated_at();

alter table public.gratitude_entries enable row level security;

create policy "Own gratitude entries" on public.gratitude_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.gratitude_entries to authenticated;
revoke all on public.gratitude_entries from anon;

-- Live updates between devices.
alter publication supabase_realtime add table public.gratitude_entries;
