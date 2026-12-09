import { supabase } from './supabase.js'

// Live updates for a shared grocery list. Whoever changes the list sends the new items on
// a Realtime broadcast channel named after the list's link token; everyone else with the
// list open (the owner's app or the shared page) receives them. Only people who have the
// link know the channel name, and nothing goes through the database, so the link-only
// table rules (supabase/policies/share-links.sql) stay in place.
//
// Returns { send(items), leave() }. The sender does not receive its own messages.
export function joinGroceryLive(token, onItems) {
  const topic = 'grocery-live-' + token
  let channel = null
  let left = false

  const ready = (async () => {
    // A channel for this list that is still closing would be handed back by
    // supabase.channel() and refuse to subscribe again, so wait for it to finish.
    const old = supabase.getChannels().find((c) => c.topic === 'realtime:' + topic)
    if (old) await supabase.removeChannel(old)
    if (left) return
    channel = supabase.channel(topic, { config: { broadcast: { self: false } } })
    channel
      .on('broadcast', { event: 'items' }, ({ payload }) => {
        if (!left && Array.isArray(payload?.items)) onItems(payload.items)
      })
      .subscribe()
  })().catch(() => {})

  return {
    send(items) {
      ready.then(() => {
        if (!left && channel) channel.send({ type: 'broadcast', event: 'items', payload: { items } }).catch(() => {})
      })
    },
    leave() {
      if (left) return
      left = true
      ready.then(() => channel && supabase.removeChannel(channel))
    },
  }
}
