-- A daily limit on sorting per person, so nobody can run up the AI bill.
--
-- process-capture calls take_sort_slot() as the signed-in user just before each call to
-- the AI. Users can't read or change the count themselves, and it isn't tied to dumps, so
-- deleting or re-queuing a dump doesn't give a slot back.

create table public.sorter_usage (
  user_id  uuid not null references auth.users (id) on delete cascade,
  day      date not null,
  sorts    integer not null check (sorts > 0),
  primary key (user_id, day)
);
-- No policies and no grants: only take_sort_slot() touches this table.
alter table public.sorter_usage enable row level security;
revoke all on public.sorter_usage from anon, authenticated;

-- Uses one of the caller's sorts for today (UTC). False when they have none left. The
-- count and the check are one statement, so calls at the same moment can't slip past it.
-- The limit comes from the caller, but the call only ever adds to the caller's own count,
-- so calling it directly with another limit gains nothing.
create or replace function public.take_sort_slot(daily_limit integer) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  taken integer;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  if daily_limit is null or daily_limit < 1 then
    return false;
  end if;
  insert into public.sorter_usage as u (user_id, day, sorts)
  values (caller, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set sorts = u.sorts + 1 where u.sorts < daily_limit
  returning u.sorts into taken;
  return taken is not null;
end;
$$;
revoke execute on function public.take_sort_slot(integer) from public, anon;
grant execute on function public.take_sort_slot(integer) to authenticated;
