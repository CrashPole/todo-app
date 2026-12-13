-- Roles from the owner's daily job search (a Claude routine that keeps a job tracker), shown on
-- the Jobs page under "From your job search" (OW4).
--
-- The routine has no Kuteos sign-in, so each user can make one feed key in the app. Only its
-- SHA-256 is stored. The routine sends its rows with that key to job_feed_import, which files
-- them for the key's owner and can do nothing else. A key can be replaced or removed at any time.

create table public.job_feed_keys (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  key_hash    text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz not null default now(),
  last_used   timestamptz
);

alter table public.job_feed_keys enable row level security;

create policy "Own job feed key" on public.job_feed_keys for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Supabase grants new tables to everyone by default: take that back, then allow only this.
revoke all on public.job_feed_keys from anon, authenticated;
grant select, delete on public.job_feed_keys to authenticated;

create table public.job_leads (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  -- One row per role: its link, or its title and organisation when it has none.
  key           text not null check (char_length(key) between 1 and 2100),
  title         text not null check (char_length(title) between 1 and 300),
  organisation  text check (char_length(organisation) <= 200),
  location      text check (char_length(location) <= 200),
  deadline      date,
  link          text check (link ~* '^https?://' and char_length(link) <= 2000),
  fit           numeric check (fit between 0 and 100),
  reason        text check (char_length(reason) <= 1000),
  status        text check (char_length(status) <= 60),
  found_on      date,
  notes         text check (char_length(notes) <= 2000),
  -- What the owner did with it in Kuteos: nothing yet, put it on the Jobs board, or passed.
  decision      text not null default 'new' check (decision in ('new', 'added', 'dismissed')),
  item_id       uuid references public.items (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (user_id, key)
);

create index job_leads_user_decision on public.job_leads (user_id, decision);

create trigger job_leads_updated_at before update on public.job_leads
  for each row execute function public.set_updated_at();

alter table public.job_leads enable row level security;

create policy "Own job leads" on public.job_leads for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Rows arrive only through job_feed_import; the owner reads them, decides and can delete.
revoke all on public.job_leads from anon, authenticated;
grant select, delete on public.job_leads to authenticated;
grant update (decision, item_id) on public.job_leads to authenticated;

-- Makes (or replaces) the signed-in user's feed key and returns it. This is the only time the
-- key itself exists; afterwards only its hash is kept.
create function public.job_feed_key_new()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  k  text;
begin
  if me is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  k := 'kjf_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.job_feed_keys as f (user_id, key_hash)
  values (me, encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (user_id) do update set key_hash = excluded.key_hash, created_at = now(), last_used = null;
  return k;
end;
$$;

revoke all on function public.job_feed_key_new() from public, anon;
grant execute on function public.job_feed_key_new() to authenticated;

-- A YYYY-MM-DD date, or null for anything else (31 February too).
create function public.job_lead_date(p text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p is null or p !~ '^\d{4}-\d{2}-\d{2}$' then
    return null;
  end if;
  return pg_catalog.to_date(p, 'YYYY-MM-DD');
exception when others then
  return null;
end;
$$;

revoke all on function public.job_lead_date(text) from public, anon, authenticated;

-- Files the roles a job search sends for the owner of the key. Fields: title (required),
-- organisation, location, deadline (YYYY-MM-DD), link, fit (0-100), reason, status, found
-- (YYYY-MM-DD) and notes. Anything else, or of the wrong shape, is left out; a role is
-- matched to one sent before by its link (or title and organisation) and updated.
create function public.job_feed_import(p_key text, p_roles jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner  uuid;
  r      jsonb;
  saved  integer := 0;
  t      text;
  org    text;
  lnk    text;
  dl     text;
  fd     text;
  ft     numeric;
begin
  if p_key is null or char_length(p_key) not between 20 and 200 then
    raise exception 'Send the Kuteos feed key.' using errcode = '28000';
  end if;
  select user_id into owner from public.job_feed_keys
   where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if owner is null then
    raise exception 'That feed key is not known. Make a new one on the Kuteos Jobs page.' using errcode = '28000';
  end if;
  if jsonb_typeof(p_roles) is distinct from 'array' then
    raise exception 'Send the roles as a list.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_roles) > 300 then
    raise exception 'Send at most 300 roles at a time.' using errcode = '22023';
  end if;

  for r in select value from jsonb_array_elements(p_roles) loop
    if jsonb_typeof(r) <> 'object' then continue; end if;
    t := left(btrim(regexp_replace(coalesce(r ->> 'title', ''), '\s+', ' ', 'g')), 300);
    if t = '' then continue; end if;
    org := nullif(left(btrim(coalesce(r ->> 'organisation', r ->> 'organization', r ->> 'org', '')), 200), '');
    lnk := btrim(coalesce(r ->> 'link', r ->> 'url', ''));
    lnk := case when lnk ~* '^https?://\S+$' and char_length(lnk) <= 2000 then lnk end;
    dl := r ->> 'deadline';
    fd := coalesce(r ->> 'found', r ->> 'found_on');
    ft := case when (r ->> 'fit') ~ '^\s*\d{1,3}(\.\d+)?\s*$' then least(100, (r ->> 'fit')::numeric) end;

    insert into public.job_leads as j
      (user_id, key, title, organisation, location, deadline, link, fit, reason, status, found_on, notes)
    values (
      owner,
      coalesce(lnk, lower(t || ' @ ' || coalesce(org, ''))),
      t,
      org,
      nullif(left(btrim(coalesce(r ->> 'location', '')), 200), ''),
      public.job_lead_date(dl),
      lnk,
      ft,
      nullif(left(btrim(coalesce(r ->> 'reason', r ->> 'fit_reason', '')), 1000), ''),
      nullif(left(btrim(coalesce(r ->> 'status', '')), 60), ''),
      public.job_lead_date(fd),
      nullif(left(btrim(coalesce(r ->> 'notes', '')), 2000), '')
    )
    on conflict (user_id, key) do update set
      title = excluded.title,
      organisation = coalesce(excluded.organisation, j.organisation),
      location = coalesce(excluded.location, j.location),
      deadline = coalesce(excluded.deadline, j.deadline),
      fit = coalesce(excluded.fit, j.fit),
      reason = coalesce(excluded.reason, j.reason),
      status = coalesce(excluded.status, j.status),
      found_on = coalesce(j.found_on, excluded.found_on),
      notes = coalesce(excluded.notes, j.notes);
    saved := saved + 1;
  end loop;

  update public.job_feed_keys set last_used = now() where user_id = owner;
  return jsonb_build_object('received', jsonb_array_length(p_roles), 'saved', saved);
end;
$$;

revoke all on function public.job_feed_import(text, jsonb) from public;
grant execute on function public.job_feed_import(text, jsonb) to anon, authenticated;
