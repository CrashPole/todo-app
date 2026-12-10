-- An item's embedding describes its title and body. When either changes, clear it, so the
-- next embedding run (the `embed` Edge Function) makes a new one.
create or replace function public.clear_stale_embedding() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.embedding := null;
  return new;
end;
$$;

create trigger items_clear_stale_embedding before update of title, body on public.items
  for each row
  when (old.embedding is not null and (old.title, old.body) is distinct from (new.title, new.body))
  execute function public.clear_stale_embedding();
