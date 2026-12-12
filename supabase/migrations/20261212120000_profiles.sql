-- Settings: one row per user with their time zone, morning and evening times,
-- research interests, chosen news feeds and notification choices. The app creates
-- the row on first open with the device's time zone.

create table public.profiles (
  user_id             uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  time_zone           text not null default 'UTC' check (length(btrim(time_zone)) between 1 and 64),
  morning_time        time not null default '07:00',
  evening_time        time not null default '21:00',
  research_interests  text not null default '' check (length(research_interests) <= 4000),
  news_feeds          jsonb not null default '[]'::jsonb check (jsonb_typeof(news_feeds) = 'array'),
  notifications       jsonb not null default '{}'::jsonb check (jsonb_typeof(notifications) = 'object'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;

create policy "Own profile" on public.profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.profiles to authenticated;
revoke all on public.profiles from anon;

-- Live updates between devices (Supabase Realtime respects RLS).
alter publication supabase_realtime add table public.profiles;
