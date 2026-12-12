# push-reminders

The morning and evening reminders, sent as web push. Supabase cron calls it every 15 minutes;
the app never does.

On each run it takes the quarter hour nearest to now and, for every device in
`push_subscriptions` with a reminder on, checks whether the owner's morning or evening time
(`profiles`, in their own time zone) fell since the last run. If it did, it counts the
routine's practices still open today and pushes that count: "2 of 4 morning practices still to
do". Nothing is sent when everything is done. No habit names, and never journal or gratitude
text, go into a message. Tapping the reminder opens Today (`public/push-sw.js` in the web app).

- `reminders.ts`: the time window maths (time zones and daylight saving), the open-practice
  count (a copy of `packages/core/src/routines.ts`; `packages/core/test/push-reminders.test.ts`
  checks they agree), one run, and the constant-time secret check.
- `webpush.ts`: Web Push with Web Crypto only: the VAPID ES256 token (RFC 8292) and aes128gcm
  payload encryption (RFC 8291).
- `index.ts`: the handler. Devices the push service reports as gone (404 or 410) are deleted.
  `last_sent` keeps a reminder from being sent twice (a retried run, or the hour that repeats
  when the clocks go back).

Tests: `npm run test:functions` (network mocked). Type check: `npm run check:functions`.

## Set-up (for the Claude thread, after merging)

Runs never do this; it needs the `supabase` CLI and the dashboard.

1. Apply the migration `20261212181000_push_subscriptions.sql`.

2. Make a VAPID key pair once, on your own computer, and keep the private key secret:

   ```bash
   npx web-push@3.6.7 generate-vapid-keys --json
   ```

3. Set the function's secrets (pick a long random `CRON_SECRET`, for example `openssl rand -hex 32`):

   ```bash
   npx supabase secrets set VAPID_PUBLIC_KEY=<publicKey> VAPID_PRIVATE_KEY=<privateKey> \
     VAPID_SUBJECT=mailto:<owner's email> CRON_SECRET=<random>
   ```

4. Deploy it. The caller is cron, not a signed-in user, so it checks `x-cron-secret`
   rather than a user's session:

   ```bash
   npx supabase functions deploy push-reminders --no-verify-jwt
   ```

5. Build the web app with the **public** key, so Settings can turn reminders on:
   `VITE_VAPID_PUBLIC_KEY=<publicKey> npm run deploy:site` (or put it in `apps/web/.env.local`).
   Without it, Settings says reminders aren't set up yet.

6. Schedule it. The repository doesn't use `pg_cron` or `pg_net` yet, so this is not in a
   migration. Turn both on (Dashboard → Database → Extensions, or the SQL below), keep the
   secret in Vault, and schedule the call, in the SQL editor:

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;

   -- The same value as the CRON_SECRET function secret.
   select vault.create_secret('<random>', 'push_reminders_cron_secret');

   select cron.schedule(
     'push-reminders',
     '*/15 * * * *',
     $$
     select net.http_post(
       url     := 'https://yvlkkgaywihcjndfibca.supabase.co/functions/v1/push-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets
                           where name = 'push_reminders_cron_secret')
       ),
       body    := '{}'::jsonb,
       timeout_milliseconds := 20000
     );
     $$
   );
   ```

   To check it: `select * from cron.job_run_details order by start_time desc limit 5;` and
   `select status_code, content from net._http_response order by created desc limit 5;`
   (the answer has counts only). To stop it: `select cron.unschedule('push-reminders');`.

If the function is deployed with JWT checks left on, add
`'Authorization', 'Bearer <anon key>'` to the headers as well.
