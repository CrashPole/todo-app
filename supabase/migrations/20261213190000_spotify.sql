-- Spotify for the Shelf (OW5): audiobooks of the owner's books, podcast episodes about them and
-- podcasts for their interests, found with their own Spotify account.
--
-- Sign-in runs through the `spotify` function (Authorization Code with PKCE, no client secret):
-- it keeps the one-time state and verifier here for a few minutes, then the account's tokens.
-- Both tables are for that function alone (the service role); the app only asks it whether
-- Spotify is connected. Disconnecting deletes the tokens; deleting the account deletes both.

create table public.spotify_auth_states (
  state       text primary key check (char_length(state) between 32 and 128),
  user_id     uuid not null references auth.users (id) on delete cascade,
  verifier    text not null check (char_length(verifier) between 43 and 128),
  created_at  timestamptz not null default now()
);

create index spotify_auth_states_user on public.spotify_auth_states (user_id);

create table public.spotify_tokens (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  refresh_token  text not null,
  access_token   text,
  expires_at     timestamptz,
  scope          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger spotify_tokens_updated_at before update on public.spotify_tokens
  for each row execute function public.set_updated_at();

-- No policies: with row level security on and every grant taken back, only the service role
-- (which bypasses both) can read or write these.
alter table public.spotify_auth_states enable row level security;
alter table public.spotify_tokens enable row level security;
revoke all on public.spotify_auth_states from anon, authenticated;
revoke all on public.spotify_tokens from anon, authenticated;
