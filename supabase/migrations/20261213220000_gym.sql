-- Gym (GY1): a weekly routine and the sets done in each workout.
--
-- gym_routines: one private row per user, shared by their devices. `days` holds seven
-- sessions, Monday first; a session with no exercises is a rest day. The app checks the
-- shape (apps/web/src/lib/gym.ts); the database only keeps it a 7-day array of sane size.
-- gym_sets: one row per set done, dated by the owner's own calendar day, so "today's
-- workout" never depends on the server's time zone. A set is saved again (not twice) when
-- it is changed, on whichever device.

create table public.gym_routines (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  days        jsonb not null check (
                jsonb_typeof(days) = 'array'
                and jsonb_array_length(days) = 7
                and octet_length(days::text) <= 30000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger gym_routines_updated_at before update on public.gym_routines
  for each row execute function public.set_updated_at();

create table public.gym_sets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  local_date  date not null,
  exercise    text not null check (length(btrim(exercise)) between 1 and 60),
  set_no      smallint not null check (set_no between 1 and 20),
  reps        smallint not null check (reps between 0 and 1000),
  -- Kilograms; null for a bodyweight set.
  weight      numeric check (weight is null or (weight >= 0 and weight <= 2000)),
  created_at  timestamptz not null default now(),
  unique (user_id, local_date, exercise, set_no)
);
create index gym_sets_by_day on public.gym_sets (user_id, local_date desc);

alter table public.gym_routines enable row level security;
alter table public.gym_sets     enable row level security;

create policy "Own gym routine" on public.gym_routines for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own gym sets" on public.gym_sets for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.gym_routines, public.gym_sets to authenticated;
revoke all on public.gym_routines, public.gym_sets from anon;
