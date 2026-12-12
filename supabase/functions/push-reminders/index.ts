// push-reminders: the morning and evening reminders, sent as web push.
//
// Called by Supabase cron every 15 minutes (see README.md), never by the app. The caller
// must send the shared secret in the `x-cron-secret` header; it is compared in constant time.
// For each person whose morning or evening time falls in this run's window (in their own
// time zone) and who turned that reminder on for a device, it counts the routine's open
// practices and sends that count to the device. Subscriptions the push service says are gone
// (404 or 410) are removed.
//
// Secrets: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (and the usual
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).
//
// 200 { slot, people, due, sent, nothingOpen, gone, failed }   (counts only)
// 401 / 405 / 500 { error }

import { createClient } from '@supabase/supabase-js'
import { type ReminderStore, runReminders, sameSecret, type Sender } from './reminders.ts'
import { readVapid, sendPush, type VapidKeys } from './webpush.ts'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405)
  if (!(await sameSecret(req.headers.get('x-cron-secret') ?? '', Deno.env.get('CRON_SECRET') ?? ''))) {
    return json({ error: 'Not allowed.' }, 401)
  }
  const vapid: VapidKeys = {
    publicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? '',
    privateKey: Deno.env.get('VAPID_PRIVATE_KEY') ?? '',
    subject: Deno.env.get('VAPID_SUBJECT') ?? '',
  }
  try {
    readVapid(vapid)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'push-reminders', error: String(error) }))
    return json({ error: 'Push is not set up: the VAPID secrets are missing or wrong.' }, 500)
  }
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const store: ReminderStore = {
      async subscriptions() {
        const { data, error } = await db.from('push_subscriptions')
          .select('id, user_id, endpoint, p256dh, auth, morning, evening, last_sent')
          .or('morning.eq.true,evening.eq.true')
        if (error) throw error
        return data ?? []
      },
      async profiles(userIds) {
        const { data, error } = await db.from('profiles')
          .select('user_id, time_zone, morning_time, evening_time').in('user_id', userIds)
        if (error) throw error
        return data ?? []
      },
      async practice(userId, from, to) {
        const [habits, logs] = await Promise.all([
          db.from('habits').select('id, cadence, weekly_target, weekly_measure, routine, archived_at')
            .eq('user_id', userId).is('archived_at', null),
          db.from('habit_logs').select('habit_id, local_date, value, source')
            .eq('user_id', userId).gte('local_date', from).lte('local_date', to),
        ])
        if (habits.error) throw habits.error
        if (logs.error) throw logs.error
        return { habits: habits.data ?? [], logs: logs.data ?? [] }
      },
      async sent(id, key, at) {
        const { error } = await db.from('push_subscriptions')
          .update({ last_sent: key, last_ok_at: at.toISOString() }).eq('id', id)
        if (error) throw error
      },
      async remove(ids) {
        const { error } = await db.from('push_subscriptions').delete().in('id', ids)
        if (error) throw error
      },
    }
    const send: Sender = (s, payload) =>
      sendPush(s, JSON.stringify(payload), vapid, { ttl: 2 * 3600, topic: payload.tag, urgency: 'normal' })
    const summary = await runReminders(store, send, Date.now())
    console.log(JSON.stringify({ fn: 'push-reminders', ...summary }))
    return json(summary, 200)
  } catch (error) {
    console.error(JSON.stringify({ fn: 'push-reminders', error: String(error) }))
    return json({ error: "Couldn't send the reminders." }, 500)
  }
})

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
