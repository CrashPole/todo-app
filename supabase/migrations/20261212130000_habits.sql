-- Habits and the log of each time one was done (H2).
--
-- A habit is daily, or weekly with a target (3 runs, 20 km). Each tick, meditation
-- session, journal entry or Strava run is one row in habit_logs, dated by the owner's
-- own calendar day (local_date), so streaks never depend on the server's time zone.
-- The streak and totals logic lives in packages/core (habits.ts).

-- ---------------------------------------------------------------------------
-- habits: the five built-ins (key set) and the owner's own (key null).
-- ---------------------------------------------------------------------------
create table public.habits (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Built-ins only; Postgres treats nulls as distinct, so the owner's own habits never clash.
  key            text check (key in ('meditate', 'gratitude', 'journal', 'run', 'read')),
  name           text not null check (length(btrim(name)) between 1 and 60),
  cadence        text not null default 'daily' check (cadence in ('daily', 'weekly')),
  -- Weekly habits: how much makes a week (3 runs, 20 km). Null means once.
  weekly_target  numeric check (weekly_target is null or weekly_target > 0),
  -- Whether weekly_target counts logs (3 runs) or adds up their values (20 km).
  weekly_measure text not null default 'count' check (weekly_measure in ('count', 'sum')),
  unit           text check (unit is null or length(btrim(unit)) between 1 and 20),
  routine        text not null default 'any' check (routine in ('morning', 'evening', 'any')),
  source         text not null default 'manual' check (source in ('manual', 'auto')),
  sort           integer not null default 0,
  archived_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, key)
);
create index habits_by_user on public.habits (user_id, sort);

-- ---------------------------------------------------------------------------
-- habit_logs: one row per time a habit was done (or a rest day, source 'rest').
-- ---------------------------------------------------------------------------
create table public.habit_logs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id    uuid not null,
  local_date  date not null,
  value       numeric not null default 1 check (value >= 0),
  -- manual, rest, meditation, gratitude, journal, strava, reading ...
  source      text not null default 'manual' check (source ~ '^[a-z][a-z0-9_]*$'),
  -- The session, entry or activity this log came from, if any.
  ref_id      uuid,
  note        text check (note is null or length(note) <= 500),
  created_at  timestamptz not null default now(),
  -- The composite key stops a log pointing at another user's habit.
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade,
  -- An automatic log is written once per session or activity, however often it syncs.
  unique (habit_id, ref_id)
);
create index habit_logs_by_day on public.habit_logs (user_id, habit_id, local_date);

create trigger habits_updated_at before update on public.habits
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security: each user only ever sees and changes their own rows.
-- ---------------------------------------------------------------------------
alter table public.habits     enable row level security;
alter table public.habit_logs enable row level security;

create policy "Own habits" on public.habits for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own habit logs" on public.habit_logs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.habits, public.habit_logs to authenticated;
revoke all on public.habits, public.habit_logs from anon;

-- Live updates between devices.
alter publication supabase_realtime add table public.habits, public.habit_logs;
