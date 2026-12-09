-- Shared grocery lists and guest lists: a list can only be read or changed by someone
-- who has its link. The app sends the link token in an `x-share-token` header
-- (src/state.js), and these rules only match the row with that token, so nobody can
-- list or download other people's shared lists.
-- Run in the Supabase SQL editor. Safe to run again.

create or replace function public.request_share_token() returns text
language sql stable
as $$
  select nullif(current_setting('request.headers', true)::json ->> 'x-share-token', '')
$$;

-- grocery_shares: anyone with the link can view and edit that one list.
alter table public.grocery_shares enable row level security;
drop policy if exists "Public read"   on public.grocery_shares;
drop policy if exists "Public insert" on public.grocery_shares;
drop policy if exists "Public update" on public.grocery_shares;
drop policy if exists "Token read"    on public.grocery_shares;
drop policy if exists "Token update"  on public.grocery_shares;
drop policy if exists "Auth insert"   on public.grocery_shares;
drop policy if exists "Link read"     on public.grocery_shares;
drop policy if exists "Link insert"   on public.grocery_shares;
drop policy if exists "Link update"   on public.grocery_shares;

create policy "Link read" on public.grocery_shares
  for select using (token = public.request_share_token());
create policy "Link insert" on public.grocery_shares
  for insert with check (token = public.request_share_token());
create policy "Link update" on public.grocery_shares
  for update using (token = public.request_share_token())
  with check (token = public.request_share_token());

-- guest_shares: the owner keeps full control; anyone with the link can only view it.
alter table public.guest_shares enable row level security;
drop policy if exists "Public read" on public.guest_shares;
drop policy if exists "Link read"   on public.guest_shares;
create policy "Link read" on public.guest_shares
  for select using (token = public.request_share_token());
-- "Owner write" (all actions where auth.uid() = owner_id) stays as it is.
