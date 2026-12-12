-- Journal: private entries in four forms (J1).
--
-- Many entries per user per local day. Never sent to the sorter, to embeddings or to any
-- outside service: nothing reads this table but its owner. The "sort this into tasks"
-- button copies one entry's text into a normal dump only when the owner taps it.
-- Saving an entry logs the built-in Journal habit for that day (habit_logs.ref_id = the
-- first entry's id).

create table public.journal_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The owner's own calendar day, so it never depends on the server's time zone.
  local_date  date not null,
  form        text not null check (form in ('diary', 'affirmations', 'story', 'free')),
  title       text check (title is null or length(title) <= 200),
  body        text not null check (body ~ '\S' and length(body) <= 50000),
  prompt      text check (prompt is null or length(prompt) <= 500),
  word_count  integer not null default 0 check (word_count >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index journal_entries_user_date_idx on public.journal_entries (user_id, local_date desc);

create trigger journal_entries_updated_at before update on public.journal_entries
  for each row execute function public.set_updated_at();

alter table public.journal_entries enable row level security;

create policy "Own journal entries" on public.journal_entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.journal_entries to authenticated;
revoke all on public.journal_entries from anon;

-- Live updates between devices.
alter publication supabase_realtime add table public.journal_entries;
