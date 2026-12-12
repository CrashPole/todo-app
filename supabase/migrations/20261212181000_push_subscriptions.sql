-- Notifications (W1): web push subscriptions, one row per device (browser) that turned
-- reminders on in Settings.
--
-- The push service's endpoint, and the browser's p256dh and auth keys that encrypt each
-- message, come from PushSubscription.toJSON(). `morning` and `evening` are this device's
-- own choices. The `push-reminders` Edge Function reads every row with the service role,
-- sends the reminders that are due, stamps last_ok_at and last_sent, and removes rows whose
-- endpoint the push service says is gone (404 or 410).
--
-- An endpoint belongs to one browser. If someone else signs in on that browser and turns
-- reminders on, save_push_subscription moves the row to them, so the endpoint stays unique
-- and the first person stops getting that browser's reminders.

create table public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint    text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 2000),
  -- Base64url, as the browser gives them: a 65-byte P-256 key and a 16-byte secret.
  p256dh      text not null check (p256dh ~ '^[A-Za-z0-9_-]+=*$' and length(p256dh) between 80 and 100),
  auth        text not null check (auth ~ '^[A-Za-z0-9_-]+=*$' and length(auth) between 16 and 32),
  -- "Safari on iPhone", "Chrome on Windows": so Settings can say which devices get reminders.
  label       text check (label is null or length(label) <= 100),
  morning     boolean not null default true,
  evening     boolean not null default true,
  -- The last reminder sent, "2026-12-12/morning" (the owner's local date), so a run that is
  -- repeated, or the hour that repeats when the clocks go back, never sends it twice.
  last_sent   text check (last_sent is null or length(last_sent) <= 40),
  last_ok_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index push_subscriptions_user_id on public.push_subscriptions (user_id);

create trigger push_subscriptions_updated_at before update on public.push_subscriptions
  for each row execute function public.set_updated_at();

alter table public.push_subscriptions enable row level security;

create policy "Own push subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
-- Users change their own device's choices; the keys arrive through save_push_subscription.
grant update (morning, evening, label) on public.push_subscriptions to authenticated;
grant select, insert, update, delete on public.push_subscriptions to service_role;

-- Saves this browser's subscription for the signed-in user (insert or update by endpoint),
-- taking it over from another user who signed in on the same browser before.
create or replace function public.save_push_subscription(
  p_endpoint text,
  p_p256dh   text,
  p_auth     text,
  p_label    text,
  p_morning  boolean,
  p_evening  boolean
) returns public.push_subscriptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  saved public.push_subscriptions;
begin
  if caller is null then
    raise exception 'Sign in first.' using errcode = '42501';
  end if;
  insert into public.push_subscriptions as s (user_id, endpoint, p256dh, auth, label, morning, evening)
  values (caller, p_endpoint, p_p256dh, p_auth, nullif(btrim(left(p_label, 100)), ''),
          coalesce(p_morning, true), coalesce(p_evening, true))
  on conflict (endpoint) do update set
    user_id   = caller,
    p256dh    = excluded.p256dh,
    auth      = excluded.auth,
    label     = excluded.label,
    morning   = excluded.morning,
    evening   = excluded.evening,
    last_sent = case when s.user_id = caller then s.last_sent end
  returning * into saved;
  return saved;
end;
$$;
revoke execute on function public.save_push_subscription(text, text, text, text, boolean, boolean) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text, boolean, boolean) to authenticated;
