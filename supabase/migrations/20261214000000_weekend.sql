-- Weekend tab: parties and culture near you for the coming Friday–Sunday (WE1).
--
-- The city is typed on the page (the device's location never leaves it), with short interest chips
-- for each list. The `weekend` Edge Function finds events with Gemini + Google Search grounding and
-- stores them here (with the caller's JWT, under RLS), so the tab opens straight away. A fresh look
-- runs on Thursday mornings and on "Look again", capped per user per day by `take_weekend_slot`.

create table public.weekend_prefs (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  city              text not null default '' check (char_length(city) <= 120),
  parties_interests text[] not null default '{}' check (coalesce(array_length(parties_interests, 1), 0) <= 20),
  culture_interests text[] not null default '{}' check (coalesce(array_length(culture_interests, 1), 0) <= 20),
  updated_at        timestamptz not null default now()
);

create trigger weekend_prefs_updated_at before update on public.weekend_prefs
  for each row execute function public.set_updated_at();

alter table public.weekend_prefs enable row level security;

create policy "Own weekend prefs" on public.weekend_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.weekend_prefs from anon, authenticated;
grant select, insert, update, delete on public.weekend_prefs to authenticated;

create table public.weekend_events (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- The Friday the weekend starts (ISO weekday 5).
  weekend_start date not null check (extract(isodow from weekend_start) = 5),
  category      text not null check (category in ('parties', 'culture')),
  city          text not null check (char_length(btrim(city)) between 1 and 120),
  name          text not null check (char_length(btrim(name)) between 1 and 300),
  venue         text not null check (char_length(btrim(venue)) between 1 and 200),
  starts_on     date not null check (starts_on between weekend_start and weekend_start + 2),
  start_time    text check (start_time is null or start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  price         text check (price is null or char_length(price) <= 100),
  reason        text not null check (char_length(btrim(reason)) between 1 and 500),
  -- Only https links: the app opens this in a new tab.
  link          text not null check (link ~ '^https://' and char_length(link) <= 1000),
  decision      text not null default 'new' check (decision in ('new', 'saved', 'dismissed')),
  -- The to-do made when the event was saved.
  item_id       uuid,
  fetched_at    timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  unique (user_id, weekend_start, category, link),
  -- A saved event can only point at the owner's own item.
  foreign key (item_id, user_id) references public.items (id, user_id) on delete set null (item_id)
);

create index weekend_events_user_weekend on public.weekend_events (user_id, weekend_start, category);

alter table public.weekend_events enable row level security;

create policy "Own weekend events" on public.weekend_events for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.weekend_events from anon, authenticated;
grant select, insert, delete on public.weekend_events to authenticated;
grant update (decision, item_id) on public.weekend_events to authenticated;

-- Tracks when each list was last looked up, so opening the tab never re-searches on its own
-- (even when a look found nothing) until Thursday morning, a settings change, or "Look again".
create table public.weekend_looks (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  weekend_start date not null check (extract(isodow from weekend_start) = 5),
  category      text not null check (category in ('parties', 'culture')),
  city          text not null check (char_length(btrim(city)) between 1 and 120),
  interests     text[] not null default '{}',
  looked_at     timestamptz not null default now(),
  primary key (user_id, weekend_start, category)
);

alter table public.weekend_looks enable row level security;

create policy "Own weekend looks" on public.weekend_looks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.weekend_looks from anon, authenticated;
grant select, insert, update, delete on public.weekend_looks to authenticated;

-- Daily cap on Gemini Search looks per person, mirroring sorter_usage / take_sort_slot.
create table public.weekend_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  looks   integer not null check (looks > 0),
  primary key (user_id, day)
);

alter table public.weekend_usage enable row level security;
revoke all on public.weekend_usage from anon, authenticated;

create or replace function public.take_weekend_slot(daily_limit integer) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  taken  integer;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if daily_limit is null or daily_limit < 1 then
    return false;
  end if;
  insert into public.weekend_usage as u (user_id, day, looks)
  values (caller, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set looks = u.looks + 1 where u.looks < daily_limit
  returning u.looks into taken;
  return taken is not null;
end;
$$;

revoke execute on function public.take_weekend_slot(integer) from public, anon;
grant execute on function public.take_weekend_slot(integer) to authenticated;
