-- Kaza takibi: how many missed prayers each user still has to make up, per prayer (OW3).
--
-- One private row per user, shared by their devices. Nothing reads it but its owner, and it
-- is never sent to the sorter, to embeddings or to any outside service. Devices change the
-- counts with kaza_add, which adds to what is stored (so taps on two devices both count)
-- and never lets a count go below 0.

create table public.kaza_counts (
  user_id     uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  sabah       integer not null default 0 check (sabah between 0 and 100000),
  ogle        integer not null default 0 check (ogle between 0 and 100000),
  ikindi      integer not null default 0 check (ikindi between 0 and 100000),
  aksam       integer not null default 0 check (aksam between 0 and 100000),
  yatsi       integer not null default 0 check (yatsi between 0 and 100000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger kaza_counts_updated_at before update on public.kaza_counts
  for each row execute function public.set_updated_at();

alter table public.kaza_counts enable row level security;

create policy "Own kaza counts" on public.kaza_counts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.kaza_counts to authenticated;
revoke all on public.kaza_counts from anon;

-- Adds to the signed-in user's counts (a negative number takes away), each kept within
-- 0 to 100000, making the row on first use. Runs as the caller, so the policy above applies.
create function public.kaza_add(
  d_sabah integer default 0,
  d_ogle integer default 0,
  d_ikindi integer default 0,
  d_aksam integer default 0,
  d_yatsi integer default 0
) returns public.kaza_counts
  language sql security invoker set search_path = '' as $$
  insert into public.kaza_counts as k (user_id, sabah, ogle, ikindi, aksam, yatsi)
  values (
    (select auth.uid()),
    least(100000, greatest(0, d_sabah)),
    least(100000, greatest(0, d_ogle)),
    least(100000, greatest(0, d_ikindi)),
    least(100000, greatest(0, d_aksam)),
    least(100000, greatest(0, d_yatsi))
  )
  on conflict (user_id) do update set
    sabah = least(100000, greatest(0, k.sabah::bigint + d_sabah)),
    ogle = least(100000, greatest(0, k.ogle::bigint + d_ogle)),
    ikindi = least(100000, greatest(0, k.ikindi::bigint + d_ikindi)),
    aksam = least(100000, greatest(0, k.aksam::bigint + d_aksam)),
    yatsi = least(100000, greatest(0, k.yatsi::bigint + d_yatsi))
  returning k.*
$$;
revoke all on function public.kaza_add(integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.kaza_add(integer, integer, integer, integer, integer) to authenticated;
