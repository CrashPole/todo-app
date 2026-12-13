# spotify

The Shelf's "On Spotify" section (apps/web/src/components/Listen.tsx): audiobooks of the books on
the Want and Reading lists, podcast episodes about them, and podcasts for the interests in
Settings, found with the owner's own Spotify account.

## Set-up (once)

1. On https://developer.spotify.com/dashboard, create an app (the owner's account needs Spotify
   Premium for Development Mode). APIs used: Web API. Redirect URI, exactly:
   `https://yvlkkgaywihcjndfibca.supabase.co/functions/v1/spotify`
2. Put the app's **Client ID** in `SPOTIFY_CLIENT_ID` in `spotify.ts` (done, 13 Dec). It is public (it shows in
   every sign-in link). There is no client secret: sign-in uses PKCE.
3. Apply the migration (`spotify_auth_states`, `spotify_tokens`) and deploy without the gateway's
   JWT check, because Spotify's redirect is a plain GET:

   ```sh
   npx supabase db push
   npx supabase functions deploy spotify --no-verify-jwt
   ```

Until the Client ID is set, the function answers `configured: false` and the app shows nothing.

## What goes to Spotify

The titles and authors of up to six books (Reading first, then Want) and up to four topics from
the interests in Settings. Tokens stay in `spotify_tokens`, which only this function can read.
Disconnect deletes them; so does Spotify taking access back.
