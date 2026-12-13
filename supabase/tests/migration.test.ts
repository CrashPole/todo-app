// Applies the Kuteos 2 migration to an in-memory Postgres (PGlite) with small stand-ins
// for Supabase's auth, storage and realtime pieces, then checks the safety rules:
// each user only sees and changes their own rows. Run with: npm run test:db
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite-pgvector'
import { beforeAll, describe, expect, it } from 'vitest'

const MIGRATIONS = fileURLToPath(new URL('../migrations/', import.meta.url))

const SUPABASE_STANDINS = `
  create schema extensions;
  create schema auth;
  create schema storage;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (
    id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (
    id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  create publication supabase_realtime;
  -- Supabase grants new tables and functions to both roles; migrations must take that back.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  grant usage on schema public, auth, extensions, storage to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects to authenticated;
`

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'

let db: PGlite

/** Runs `sql` as a signed-in user (or anon), the way PostgREST would. */
async function as<T = Record<string, unknown>>(user: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ''}', false);`)
  await db.exec(`set role ${user ? 'authenticated' : 'anon'}`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role')
  }
}

const vec = (hot: number) => `[${Array.from({ length: 384 }, (_, i) => (i === hot ? 1 : 0.01)).join(',')}]`

beforeAll(async () => {
  db = new PGlite({ extensions: { vector } })
  await db.exec(SUPABASE_STANDINS)
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(MIGRATIONS + file, 'utf8'))
  }
  await db.exec(`insert into auth.users (id) values ('${A}'), ('${B}')`)
})

describe('Kuteos 2 migration', () => {
  let workId: string
  let itemId: string

  it('lets a user create categories, captures and items that default to them', async () => {
    const [cat] = await as<{ id: string; user_id: string }>(A,
      `insert into categories (name) values ('Work') returning id, user_id`)
    expect(cat.user_id).toBe(A)
    workId = cat.id

    const [cap] = await as<{ id: string; status: string }>(A,
      `insert into captures (source, raw_text, client_id)
       values ('text', 'call the bank, idea: newsletter', gen_random_uuid()) returning id, status`)
    expect(cap.status).toBe('queued')

    const [item] = await as<{ id: string }>(A,
      `insert into items (capture_id, kind, title, category_id, status, embedding)
       values ($1, 'task', 'Call the bank', $2, 'open', $3) returning id`,
      [cap.id, workId, vec(1)])
    itemId = item.id
    expect(await as(A, 'select id from items')).toHaveLength(1)
  })

  it('hides one user\'s rows from another user and from anon', async () => {
    for (const table of ['categories', 'captures', 'items']) {
      expect(await as(B, `select * from ${table}`), table).toHaveLength(0)
    }
    await expect(as(null, 'select * from items')).rejects.toThrow(/permission denied/)
  })

  it('stops another user changing or stealing rows', async () => {
    const updated = await as(B, `update items set title = 'hacked' where id = $1 returning id`, [itemId])
    expect(updated).toHaveLength(0)
    const deleted = await as(B, `delete from categories where id = $1 returning id`, [workId])
    expect(deleted).toHaveLength(0)
    await expect(
      as(B, `insert into items (user_id, kind, title, status) values ($1, 'task', 'x', 'open')`, [A]),
    ).rejects.toThrow(/row-level security/)
  })

  it("won't let an item point at another user's category", async () => {
    await expect(
      as(B, `insert into items (kind, title, status, category_id) values ('task', 'x', 'open', $1)`, [workId]),
    ).rejects.toThrow(/foreign key/)
  })

  it('ignores a repeated upload from the offline outbox', async () => {
    const client = '11111111-1111-4111-8111-111111111111'
    await as(A, `insert into captures (source, raw_text, client_id) values ('text', 'x', $1)`, [client])
    await expect(
      as(A, `insert into captures (source, raw_text, client_id) values ('text', 'x', $1)`, [client]),
    ).rejects.toThrow(/duplicate key/)
  })

  it('keeps one link per pair of items, whichever way round', async () => {
    const [other] = await as<{ id: string }>(A,
      `insert into items (kind, title, status, embedding) values ('idea', 'Newsletter', 'new', $1) returning id`,
      [vec(2)])
    await as(A, `insert into item_links (from_item, to_item, source) values ($1, $2, 'ai')`, [itemId, other.id])
    await expect(
      as(A, `insert into item_links (from_item, to_item) values ($1, $2)`, [other.id, itemId]),
    ).rejects.toThrow(/duplicate key/)
  })

  it('finds related items for their owner only', async () => {
    const mine = await as<{ title: string }>(A, `select title from match_items($1, 5, 0.5)`, [vec(1)])
    expect(mine.map((r) => r.title)).toEqual(['Call the bank'])
    expect(await as(B, `select * from match_items($1, 5, 0)`, [vec(1)])).toHaveLength(0)
  })

  it('keeps items when their category is deleted, and stamps updated_at', async () => {
    await db.exec(`update items set updated_at = '2000-01-01' where id = '${itemId}'`)
    await as(A, `delete from categories where id = $1`, [workId])
    const [row] = await as<{ category_id: string | null; user_id: string; updated_at: Date }>(A,
      `select category_id, user_id, updated_at from items where id = $1`, [itemId])
    expect(row.category_id).toBeNull()
    expect(row.user_id).toBe(A)
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })

  it('clears an embedding when the words change, and only then', async () => {
    const [{ id }] = await as<{ id: string }>(A,
      `insert into items (kind, title, status, embedding) values ('note', 'Before', 'open', $1) returning id`, [vec(3)])
    const embedded = async () =>
      (await as<{ yes: boolean }>(A, 'select embedding is not null as yes from items where id = $1', [id]))[0].yes
    await as(A, `update items set status = 'done', title = 'Before' where id = $1`, [id])
    expect(await embedded()).toBe(true)
    await as(A, `update items set body = 'More' where id = $1`, [id])
    expect(await embedded()).toBe(false)
    await as(A, `update items set embedding = $2 where id = $1`, [id, vec(3)])
    expect(await embedded()).toBe(true)
    await as(A, `update items set title = 'After' where id = $1`, [id])
    expect(await embedded()).toBe(false)
  })

  it('creates the private voice bucket with per-user folders', async () => {
    const [bucket] = (await db.query<{ public: boolean }>(`select public from storage.buckets where id = 'voice'`)).rows
    expect(bucket.public).toBe(false)
    await as(A, `insert into storage.objects (bucket_id, name) values ('voice', '${A}/dump.webm')`)
    await expect(
      as(A, `insert into storage.objects (bucket_id, name) values ('voice', '${B}/dump.webm')`),
    ).rejects.toThrow(/row-level security/)
    expect(await as(B, `select * from storage.objects`)).toHaveLength(0)
  })

  it('publishes the live tables to Realtime', async () => {
    const rows = (await db.query<{ tablename: string }>(
      `select tablename from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)).rows
    expect(rows.map((r) => r.tablename)).toEqual(
      ['captures', 'categories', 'gratitude_entries', 'habit_logs', 'habits', 'item_links', 'items', 'journal_entries', 'profiles'])
  })
})

describe('daily sorting limit', () => {
  const take = async (user: string | null, limit: number) =>
    (await as<{ ok: boolean }>(user, 'select take_sort_slot($1) as ok', [limit]))[0].ok

  it('allows sorts up to the limit, then refuses', async () => {
    expect(await take(A, 2)).toBe(true)
    expect(await take(A, 2)).toBe(true)
    expect(await take(A, 2)).toBe(false)
    expect(await take(A, 0)).toBe(false)
  })

  it('counts each person separately, and not for signed-out visitors', async () => {
    expect(await take(B, 2)).toBe(true)
    await expect(take(null, 2)).rejects.toThrow(/permission denied/)
  })

  it('does not give sorts back when dumps are deleted', async () => {
    await as(A, 'delete from captures')
    expect(await take(A, 2)).toBe(false)
  })

  it("can't be read or changed by users", async () => {
    for (const sql of [
      'select * from sorter_usage',
      'update sorter_usage set sorts = 1',
      'delete from sorter_usage',
      'truncate sorter_usage',
      `insert into sorter_usage values ('${A}', current_date + 1, 1)`,
    ]) {
      await expect(as(A, sql), sql).rejects.toThrow(/permission denied/)
      await expect(as(null, sql), sql).rejects.toThrow(/permission denied/)
    }
  })

  it('starts again the next day', async () => {
    await db.exec('update sorter_usage set day = day - 1')
    expect(await take(A, 2)).toBe(true)
  })
})

describe('habits and habit logs', () => {
  let meditate: string

  it('lets a user add habits and log them, defaulting to them', async () => {
    const [habit] = await as<{ id: string; user_id: string; cadence: string; routine: string; source: string }>(A,
      `insert into habits (key, name, unit, routine, source) values ('meditate', 'Meditate', 'minutes', 'morning', 'auto')
       returning id, user_id, cadence, routine, source`)
    expect(habit).toMatchObject({ user_id: A, cadence: 'daily', routine: 'morning', source: 'auto' })
    meditate = habit.id
    const [log] = await as<{ user_id: string; value: string; source: string }>(A,
      `insert into habit_logs (habit_id, local_date, value) values ($1, '2026-12-12', 10) returning user_id, value, source`,
      [meditate])
    expect(log.user_id).toBe(A)
    expect(Number(log.value)).toBe(10)
    expect(log.source).toBe('manual')
    const [{ value }] = await as<{ value: string }>(A,
      `insert into habit_logs (habit_id, local_date) values ($1, '2026-12-11') returning value`, [meditate])
    expect(Number(value)).toBe(1)
  })

  it('keeps one built-in of each key per user, but any number of own habits', async () => {
    await expect(as(A, `insert into habits (key, name) values ('meditate', 'Again')`)).rejects.toThrow(/duplicate key/)
    await as(A, `insert into habits (name) values ('Stretch'), ('No phone after 22:00')`)
    await as(B, `insert into habits (key, name) values ('meditate', 'Meditate')`)
    await expect(as(A, `insert into habits (key, name) values ('dance', 'Dance')`)).rejects.toThrow(/check constraint/)
    await expect(as(A, `insert into habits (name, cadence) values ('x', 'monthly')`)).rejects.toThrow(/check constraint/)
  })

  it("hides one user's habits and logs from another user and from anon", async () => {
    const theirs = await as<{ user_id: string }>(B, 'select user_id from habits')
    expect(theirs).toHaveLength(1)
    expect(theirs.every((r) => r.user_id === B)).toBe(true)
    expect(await as(B, 'select * from habit_logs')).toHaveLength(0)
    await expect(as(null, 'select * from habits')).rejects.toThrow(/permission denied/)
    await expect(as(null, 'select * from habit_logs')).rejects.toThrow(/permission denied/)
  })

  it('stops another user changing, deleting or planting rows', async () => {
    expect(await as(B, `update habits set name = 'hacked' where id = $1 returning id`, [meditate])).toHaveLength(0)
    expect(await as(B, `delete from habit_logs where habit_id = $1 returning id`, [meditate])).toHaveLength(0)
    await expect(
      as(B, `insert into habit_logs (user_id, habit_id, local_date) values ($1, $2, '2026-12-12')`, [A, meditate]),
    ).rejects.toThrow(/row-level security/)
    expect(await as(A, 'select * from habit_logs where habit_id = $1', [meditate])).toHaveLength(2)
  })

  it("won't let a log point at another user's habit", async () => {
    await expect(
      as(B, `insert into habit_logs (habit_id, local_date) values ($1, '2026-12-12')`, [meditate]),
    ).rejects.toThrow(/foreign key/)
  })

  it('writes an automatic log once per session', async () => {
    const ref = '22222222-2222-4222-8222-222222222222'
    const insert = () =>
      as(A, `insert into habit_logs (habit_id, local_date, value, source, ref_id)
             values ($1, '2026-12-10', 20, 'meditation', $2)`, [meditate, ref])
    await insert()
    await expect(insert()).rejects.toThrow(/duplicate key/)
  })

  it('refuses negative values', async () => {
    await expect(
      as(A, `insert into habit_logs (habit_id, local_date, value) values ($1, '2026-12-12', -1)`, [meditate]),
    ).rejects.toThrow(/check constraint/)
  })

  it('stamps updated_at, and deletes the logs with their habit', async () => {
    await db.exec(`update habits set updated_at = '2000-01-01' where id = '${meditate}'`)
    await as(A, `update habits set archived_at = now() where id = $1`, [meditate])
    const [row] = await as<{ updated_at: Date }>(A, 'select updated_at from habits where id = $1', [meditate])
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
    await as(A, 'delete from habits where id = $1', [meditate])
    expect(await as(A, 'select * from habit_logs where habit_id = $1', [meditate])).toHaveLength(0)
  })
})

describe('gratitude entries', () => {
  const add = (user: string | null, date: string, lines: unknown) =>
    as(user, `insert into gratitude_entries (local_date, lines) values ($1, $2) returning id, user_id`, [date, lines])

  it('saves one to three lines for the signed-in user', async () => {
    const [row] = await add(A, '2026-12-12', ['Coffee', 'A long walk'])
    expect(row.user_id).toBe(A)
    await add(A, '2026-12-11', ['One', 'Two', 'Three'])
  })

  it('keeps one entry per user per day', async () => {
    await expect(add(A, '2026-12-12', ['Again'])).rejects.toThrow(/duplicate key/)
    await add(B, '2026-12-12', ['Mine'])
  })

  it('refuses no lines, empty lines, too many and too long', async () => {
    await expect(add(A, '2026-12-01', [])).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', ['ok', '  '])).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', ['a', 'b', 'c', 'd'])).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', ['x'.repeat(281)])).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', ['ok', null])).rejects.toThrow(/check constraint/)
    await add(A, '2026-12-01', ['x'.repeat(280)])
  })

  it("hides one user's entries from another user and from anon", async () => {
    expect(await as(B, 'select * from gratitude_entries')).toHaveLength(1)
    await expect(as(null, 'select * from gratitude_entries')).rejects.toThrow(/permission denied/)
    expect(await as(B, `update gratitude_entries set lines = '{hacked}' where user_id = $1 returning id`, [A])).toHaveLength(0)
    expect(await as(B, 'delete from gratitude_entries where user_id = $1 returning id', [A])).toHaveLength(0)
    await expect(
      as(B, `insert into gratitude_entries (user_id, local_date, lines) values ($1, '2026-11-01', '{x}')`, [A]),
    ).rejects.toThrow(/row-level security/)
  })

  it('stamps updated_at when an entry is edited', async () => {
    await db.exec(`update gratitude_entries set updated_at = '2000-01-01' where user_id = '${A}' and local_date = '2026-12-12'`)
    await as(A, `update gratitude_entries set lines = '{Changed}' where local_date = '2026-12-12'`)
    const [row] = await as<{ updated_at: Date }>(A, `select updated_at from gratitude_entries where local_date = '2026-12-12'`)
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })
})

describe('journal entries', () => {
  const add = (user: string | null, date: string, form: string, body: unknown, title: unknown = null) =>
    as(user, `insert into journal_entries (local_date, form, body, title) values ($1, $2, $3, $4) returning id, user_id`,
      [date, form, body, title])

  it('saves entries in each form for the signed-in user, many a day', async () => {
    const [row] = await add(A, '2026-12-12', 'diary', 'Dear diary')
    expect(row.user_id).toBe(A)
    await add(A, '2026-12-12', 'affirmations', 'I am calm')
    await add(A, '2026-12-12', 'story', 'Once upon a time', 'A title')
    await add(A, '2026-12-11', 'free', 'Words')
    const [count] = await as<{ n: number }>(A, `select count(*)::int as n from journal_entries where local_date = '2026-12-12'`)
    expect(count.n).toBe(3)
  })

  it('refuses an unknown form, an empty body and over-long text', async () => {
    await expect(add(A, '2026-12-01', 'poem', 'x')).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', 'diary', '')).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', 'diary', '  \n ')).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', 'diary', 'x'.repeat(50001))).rejects.toThrow(/check constraint/)
    await expect(add(A, '2026-12-01', 'diary', 'ok', 'x'.repeat(201))).rejects.toThrow(/check constraint/)
    await add(A, '2026-12-01', 'diary', 'x'.repeat(50000), 'x'.repeat(200))
  })

  it("hides one user's entries from another user and from anon", async () => {
    await add(B, '2026-12-12', 'free', 'Mine')
    expect(await as(B, 'select * from journal_entries')).toHaveLength(1)
    await expect(as(null, 'select * from journal_entries')).rejects.toThrow(/permission denied/)
    expect(await as(B, `update journal_entries set body = 'hacked' where user_id = $1 returning id`, [A])).toHaveLength(0)
    expect(await as(B, 'delete from journal_entries where user_id = $1 returning id', [A])).toHaveLength(0)
    await expect(
      as(B, `insert into journal_entries (user_id, local_date, form, body) values ($1, '2026-11-01', 'diary', 'x')`, [A]),
    ).rejects.toThrow(/row-level security/)
  })

  it('stamps updated_at when an entry is edited', async () => {
    await db.exec(`update journal_entries set updated_at = '2000-01-01' where user_id = '${A}' and form = 'story'`)
    await as(A, `update journal_entries set body = 'Changed' where form = 'story'`)
    const [row] = await as<{ updated_at: Date }>(A, `select updated_at from journal_entries where form = 'story'`)
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })
})

describe('profiles', () => {
  it('gives a new profile its defaults and the signed-in user', async () => {
    const [row] = await as<Record<string, unknown>>(A,
      `insert into profiles (time_zone) values ('Europe/London') returning *`)
    expect(row.user_id).toBe(A)
    expect(row.morning_time).toBe('07:00:00')
    expect(row.evening_time).toBe('21:00:00')
    expect(row.research_interests).toBe('')
    expect(row.news_feeds).toEqual([])
    expect(row.notifications).toEqual({})
  })

  it('keeps one row per user', async () => {
    await expect(as(A, `insert into profiles (time_zone) values ('UTC')`)).rejects.toThrow(/duplicate key/)
  })

  it("stops a second user reading or changing the first user's row", async () => {
    expect(await as(B, 'select * from profiles')).toHaveLength(0)
    expect(await as(B, `update profiles set time_zone = 'Asia/Tokyo' where user_id = $1 returning user_id`, [A]))
      .toHaveLength(0)
    expect(await as(B, `delete from profiles where user_id = $1 returning user_id`, [A])).toHaveLength(0)
    await expect(as(B, `insert into profiles (user_id, time_zone) values ($1, 'UTC')`, [A]))
      .rejects.toThrow(/row-level security|duplicate key/)
    const [row] = await as<{ time_zone: string }>(A, 'select time_zone from profiles')
    expect(row.time_zone).toBe('Europe/London')
    await expect(as(null, 'select * from profiles')).rejects.toThrow(/permission denied/)
  })

  it('lets the owner change their row, and stamps updated_at', async () => {
    await db.exec(`update profiles set updated_at = '2000-01-01' where user_id = '${A}'`)
    const [row] = await as<{ morning_time: string; news_feeds: string[]; updated_at: Date }>(A,
      `update profiles set morning_time = '06:30', news_feeds = '["https://example.com/feed.xml"]'
       returning morning_time, news_feeds, updated_at`)
    expect(row.morning_time).toBe('06:30:00')
    expect(row.news_feeds).toEqual(['https://example.com/feed.xml'])
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })

  it('refuses feeds that are not a list', async () => {
    await expect(as(A, `update profiles set news_feeds = '{}'`)).rejects.toThrow(/check constraint/)
  })
})

describe('news feed cache', () => {
  const FOLLOWED = 'https://news.example.com/feed.xml'
  const OTHER = 'https://other.example.com/rss'

  /** Runs `sql` as the news Edge Function does, with the service role. */
  async function asService<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    await db.exec('set role service_role')
    try {
      return (await db.query<T>(sql, params)).rows
    } finally {
      await db.exec('reset role')
    }
  }

  const store = (url: string, items: unknown = []) =>
    asService(`insert into news_feed_cache (url, title, items) values ($1, 'A feed', $2)
               on conflict (url) do update set items = excluded.items returning url`, [url, JSON.stringify(items)])

  it('lets the service role write feeds, shared by address', async () => {
    await store(FOLLOWED, [{ title: 'Hello', url: 'https://news.example.com/1', published: null, summary: null }])
    await store(OTHER)
    await store(FOLLOWED, [{ title: 'Again', url: 'https://news.example.com/2', published: null, summary: null }])
    const rows = await asService<{ url: string }>('select url from news_feed_cache order by url')
    expect(rows.map((r) => r.url)).toEqual([FOLLOWED, OTHER])
  })

  it('shows a user only the feeds on their own profile', async () => {
    // A's profile (from the profiles tests) follows https://example.com/feed.xml only.
    expect(await as(A, 'select url from news_feed_cache')).toHaveLength(0)
    await as(A, `update profiles set news_feeds = $1`, [JSON.stringify([FOLLOWED])])
    const rows = await as<{ url: string; items: { title: string }[] }>(A, 'select url, items from news_feed_cache')
    expect(rows.map((r) => r.url)).toEqual([FOLLOWED])
    expect(rows[0].items[0].title).toBe('Again')
    // B has no profile, so follows nothing.
    expect(await as(B, 'select url from news_feed_cache')).toHaveLength(0)
    await expect(as(null, 'select * from news_feed_cache')).rejects.toThrow(/permission denied/)
  })

  it('never lets a user write the cache', async () => {
    await expect(as(A, `insert into news_feed_cache (url) values ('https://evil.example.com/')`))
      .rejects.toThrow(/permission denied/)
    await expect(as(A, `update news_feed_cache set title = 'hacked'`)).rejects.toThrow(/permission denied/)
    await expect(as(A, `delete from news_feed_cache`)).rejects.toThrow(/permission denied/)
    await expect(as(null, `insert into news_feed_cache (url) values ('https://evil.example.com/')`))
      .rejects.toThrow(/permission denied/)
  })

  it('refuses addresses that are not http(s), and items that are not a list', async () => {
    await expect(store('javascript:alert(1)')).rejects.toThrow(/check constraint/)
    await expect(store('file:///etc/passwd')).rejects.toThrow(/check constraint/)
    await expect(asService(`insert into news_feed_cache (url, site) values ('https://x.example.com/', 'javascript:x')`))
      .rejects.toThrow(/check constraint/)
    await expect(asService(`insert into news_feed_cache (url, items) values ('https://x.example.com/', '{}')`))
      .rejects.toThrow(/check constraint/)
  })

  it('stamps updated_at when a feed is read again', async () => {
    await db.exec(`update news_feed_cache set updated_at = '2000-01-01' where url = '${FOLLOWED}'`)
    await asService(`update news_feed_cache set fetched_at = now(), error = null where url = $1`, [FOLLOWED])
    const [row] = await asService<{ updated_at: Date }>('select updated_at from news_feed_cache where url = $1', [FOLLOWED])
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })
})

describe('shelf picks', () => {
  const pick = (week: string, title = 'Dune', extra: Record<string, unknown> = {}) => ({
    week, format: 'book', title, creator: 'Frank Herbert', reason: 'You finished Children of Dune.',
    source: 'openlibrary', url: 'https://openlibrary.org/works/OL893415W', cover_url: null, ...extra,
  })
  const add = (user: string | null, row: Record<string, unknown>) => {
    const cols = Object.keys(row)
    return as<{ id: string; user_id: string }>(user,
      `insert into shelf_picks (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')})
       returning id, user_id`, Object.values(row))
  }

  it('saves one suggestion per user per week, starting on a Monday', async () => {
    const [row] = await add(A, pick('2026-12-07'))
    expect(row.user_id).toBe(A)
    await expect(add(A, pick('2026-12-07', 'Another'))).rejects.toThrow(/duplicate key/)
    await add(B, pick('2026-12-07'))
    await expect(add(A, pick('2026-12-08'))).rejects.toThrow(/check constraint/)
  })

  it('refuses unknown formats and sources, blank titles and reasons, and links that are not https', async () => {
    await expect(add(A, pick('2026-11-30', 'X', { format: 'film' }))).rejects.toThrow(/check constraint/)
    await expect(add(A, pick('2026-11-30', 'X', { source: 'amazon' }))).rejects.toThrow(/check constraint/)
    await expect(add(A, pick('2026-11-30', '  '))).rejects.toThrow(/check constraint/)
    await expect(add(A, pick('2026-11-30', 'X', { reason: '' }))).rejects.toThrow(/check constraint/)
    await expect(add(A, pick('2026-11-30', 'X', { url: 'http://example.com' }))).rejects.toThrow(/check constraint/)
    await expect(add(A, pick('2026-11-30', 'X', { cover_url: 'javascript:alert(1)' }))).rejects.toThrow(/check constraint/)
    await add(A, pick('2026-11-30', 'The Daily', { format: 'podcast', source: 'itunes', url: 'https://podcasts.apple.com/x' }))
  })

  it("keeps one user's picks from another and from anon, and allows no edits", async () => {
    expect(await as(B, 'select * from shelf_picks')).toHaveLength(1)
    await expect(as(null, 'select * from shelf_picks')).rejects.toThrow(/permission denied/)
    expect(await as(B, 'delete from shelf_picks where user_id = $1 returning id', [A])).toHaveLength(0)
    await expect(add(B, { ...pick('2026-11-23'), user_id: A })).rejects.toThrow(/row-level security/)
    await expect(as(A, `update shelf_picks set title = 'Changed'`)).rejects.toThrow(/permission denied/)
  })

  it('lets the owner replace a suggestion by removing it first', async () => {
    expect(await as(A, `delete from shelf_picks where week = '2026-12-07' returning id`)).toHaveLength(1)
    await add(A, pick('2026-12-07', 'Children of Time'))
    expect(await as(A, 'select * from shelf_picks')).toHaveLength(2)
  })
})

describe('paper picks', () => {
  const pick = (user: string | null, date: string, sourceId: string, extra: Record<string, unknown> = {}) => {
    const row = {
      local_date: date,
      source: 'openalex',
      source_id: sourceId,
      title: 'A paper',
      authors: ['Ada Lovelace'],
      url: 'https://doi.org/10.1/x',
      ...extra,
    }
    const cols = Object.keys(row)
    return as<{ id: string; user_id: string }>(user,
      `insert into paper_picks (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id, user_id`,
      Object.values(row))
  }

  it('stores a pick, with its embedding, for the signed-in user', async () => {
    const [row] = await pick(A, '2026-12-12', 'W1', { embedding: vec(3), venue: 'Nature', open_access: true })
    expect(row.user_id).toBe(A)
  })

  it('keeps one pick per user per day, and never the same paper twice', async () => {
    await expect(pick(A, '2026-12-12', 'W2')).rejects.toThrow(/duplicate key/)
    await expect(pick(A, '2026-12-13', 'W1')).rejects.toThrow(/duplicate key/)
    await pick(A, '2026-12-13', 'W2')
    await pick(B, '2026-12-12', 'W1')
  })

  it('refuses links that are not http(s), unknown sources and unknown feedback', async () => {
    await expect(pick(A, '2026-12-01', 'W3', { url: 'javascript:alert(1)' })).rejects.toThrow(/check constraint/)
    await expect(pick(A, '2026-12-01', 'W3', { url: 'data:text/html,x' })).rejects.toThrow(/check constraint/)
    await expect(pick(A, '2026-12-01', 'W3', { source: 'scholar' })).rejects.toThrow(/check constraint/)
    await expect(pick(A, '2026-12-01', 'W3', { title: ' ' })).rejects.toThrow(/check constraint/)
    await expect(pick(A, '2026-12-01', 'W3', { feedback: 'love' })).rejects.toThrow(/check constraint/)
    await pick(A, '2026-12-01', 'W3', { url: 'http://arxiv.org/abs/2612.00001' })
  })

  it('lets the owner change only the feedback and the saved item', async () => {
    const [item] = await as<{ id: string }>(A,
      `insert into items (kind, title, status) values ('article', 'A paper', 'unread') returning id`)
    const [row] = await as<{ feedback: string; item_id: string }>(A,
      `update paper_picks set feedback = 'saved', feedback_at = now(), item_id = $1
       where local_date = '2026-12-12' returning feedback, item_id`, [item.id])
    expect(row).toEqual({ feedback: 'saved', item_id: item.id })
    await expect(as(A, `update paper_picks set title = 'Changed' where local_date = '2026-12-12'`))
      .rejects.toThrow(/permission denied/)
    await expect(as(A, `update paper_picks set url = 'https://evil.example' where local_date = '2026-12-12'`))
      .rejects.toThrow(/permission denied/)
    // Deleting the item leaves the pick and its feedback.
    await as(A, 'delete from items where id = $1', [item.id])
    const [after] = await as<{ feedback: string; item_id: string | null }>(A,
      `select feedback, item_id from paper_picks where local_date = '2026-12-12'`)
    expect(after).toEqual({ feedback: 'saved', item_id: null })
  })

  it("won't let a pick point at another user's item", async () => {
    const [item] = await as<{ id: string }>(A,
      `insert into items (kind, title, status) values ('article', 'Mine', 'unread') returning id`)
    await expect(as(B, `update paper_picks set item_id = $1`, [item.id])).rejects.toThrow(/foreign key/)
  })

  it("hides one user's picks from another user and from anon", async () => {
    expect(await as(B, 'select * from paper_picks')).toHaveLength(1)
    await expect(as(null, 'select * from paper_picks')).rejects.toThrow(/permission denied/)
    expect(await as(B, `update paper_picks set feedback = 'skipped' where user_id = $1 returning id`, [A])).toHaveLength(0)
    expect(await as(B, 'delete from paper_picks where user_id = $1 returning id', [A])).toHaveLength(0)
    await expect(pick(B, '2026-11-01', 'W9', { user_id: A })).rejects.toThrow(/row-level security/)
    const [count] = await as<{ n: number }>(A, 'select count(*)::int as n from paper_picks')
    expect(count.n).toBe(3)
  })
})

describe('push subscriptions', () => {
  const P256DH = 'B' + 'A'.repeat(86)
  const AUTH = 'a'.repeat(22)
  const ENDPOINT = 'https://push.example.com/send/abc'

  const save = (user: string | null, endpoint = ENDPOINT, morning = true, evening = false) =>
    as<{ id: string; user_id: string; morning: boolean; evening: boolean; label: string | null; last_sent: string | null }>(user,
      `select * from save_push_subscription($1, $2, $3, $4, $5, $6)`,
      [endpoint, P256DH, AUTH, '  Firefox on Windows  ', morning, evening])

  async function asService<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    await db.exec('set role service_role')
    try {
      return (await db.query<T>(sql, params)).rows
    } finally {
      await db.exec('reset role')
    }
  }

  it('saves a device for the signed-in user, and updates it by endpoint', async () => {
    const [row] = await save(A)
    expect(row.user_id).toBe(A)
    expect(row.label).toBe('Firefox on Windows')
    expect([row.morning, row.evening]).toEqual([true, false])
    const [again] = await save(A, ENDPOINT, false, true)
    expect(again.id).toBe(row.id)
    expect([again.morning, again.evening]).toEqual([false, true])
    expect(await as(A, 'select id from push_subscriptions')).toHaveLength(1)
  })

  it('lets the owner change only their choices and delete the row', async () => {
    const [row] = await as<{ morning: boolean }>(A, `update push_subscriptions set morning = true returning morning`)
    expect(row.morning).toBe(true)
    await expect(as(A, `update push_subscriptions set endpoint = 'https://evil.example.com/'`)).rejects.toThrow(/permission denied/)
    await expect(as(A, `update push_subscriptions set user_id = $1`, [B])).rejects.toThrow(/permission denied/)
    await expect(as(A, `insert into push_subscriptions (endpoint, p256dh, auth) values ('https://push.example.com/x', $1, $2)`,
      [P256DH, AUTH])).rejects.toThrow(/permission denied/)
  })

  it("hides one user's devices from another user and from anon", async () => {
    expect(await as(B, 'select * from push_subscriptions')).toHaveLength(0)
    expect(await as(B, 'update push_subscriptions set morning = false returning id')).toHaveLength(0)
    expect(await as(B, 'delete from push_subscriptions returning id')).toHaveLength(0)
    await expect(as(null, 'select * from push_subscriptions')).rejects.toThrow(/permission denied/)
    await expect(save(null)).rejects.toThrow(/permission denied|Sign in first/)
  })

  it('moves a browser to whoever signs in on it next, forgetting what was sent', async () => {
    await asService(`update push_subscriptions set last_sent = '2026-12-12/morning' where endpoint = $1`, [ENDPOINT])
    const [row] = await save(B)
    expect(row.user_id).toBe(B)
    expect(row.last_sent).toBeNull()
    expect(await as(A, 'select * from push_subscriptions')).toHaveLength(0)
    const [mine] = await save(B)
    expect(mine.user_id).toBe(B)
    const [own] = await asService<{ n: number }>('select count(*)::int as n from push_subscriptions')
    expect(own.n).toBe(1)
  })

  it('keeps the sent mark when the same user saves again', async () => {
    await asService(`update push_subscriptions set last_sent = '2026-12-12/evening' where endpoint = $1`, [ENDPOINT])
    const [row] = await save(B, ENDPOINT, true, true)
    expect(row.last_sent).toBe('2026-12-12/evening')
  })

  it('refuses endpoints that are not https and keys that are not base64url', async () => {
    await expect(save(A, 'http://push.example.com/x')).rejects.toThrow(/check constraint/)
    await expect(save(A, 'javascript:alert(1)')).rejects.toThrow(/check constraint/)
    await expect(as(A, `select * from save_push_subscription($1, $2, $3, null, true, true)`,
      ['https://push.example.com/y', 'not base64 at all!'.padEnd(87, '!'), AUTH])).rejects.toThrow(/check constraint/)
    await expect(as(A, `select * from save_push_subscription($1, $2, $3, null, true, true)`,
      ['https://push.example.com/y', P256DH, 'short'])).rejects.toThrow(/check constraint/)
  })

  it('lets the service role stamp and remove rows, and removes them with the user', async () => {
    await asService(`update push_subscriptions set last_ok_at = now() where endpoint = $1`, [ENDPOINT])
    await asService(`delete from push_subscriptions where endpoint = $1`, [ENDPOINT])
    expect(await as(B, 'select * from push_subscriptions')).toHaveLength(0)
    await save(A, 'https://push.example.com/gone')
    await db.exec(`insert into auth.users (id) values ('00000000-0000-4000-8000-0000000000cc')`)
    await save('00000000-0000-4000-8000-0000000000cc', 'https://push.example.com/cascade')
    await db.exec(`delete from auth.users where id = '00000000-0000-4000-8000-0000000000cc'`)
    const rows = await asService<{ endpoint: string }>('select endpoint from push_subscriptions')
    expect(rows.map((r) => r.endpoint)).toEqual(['https://push.example.com/gone'])
  })
})

describe('photo dumps', () => {
  it('keeps a photo dump without words, listing up to four photos', async () => {
    const [cap] = await as<{ source: string; image_paths: string[]; status: string }>(A,
      `insert into captures (source, image_paths, client_id)
       values ('photo', array['${A}/c-1.jpg', '${A}/c-2.jpg'], gen_random_uuid()) returning source, image_paths, status`)
    expect(cap).toMatchObject({ source: 'photo', image_paths: [`${A}/c-1.jpg`, `${A}/c-2.jpg`], status: 'queued' })
  })

  it('refuses an empty dump, an empty photo list, more than four photos and unknown sources', async () => {
    await expect(as(A, `insert into captures (source) values ('photo')`)).rejects.toThrow(/check constraint/)
    await expect(as(A, `insert into captures (source, image_paths) values ('photo', '{}')`)).rejects.toThrow(/check constraint/)
    await expect(
      as(A, `insert into captures (source, image_paths) values ('photo', array['a', 'b', 'c', 'd', 'e'])`),
    ).rejects.toThrow(/check constraint/)
    await expect(as(A, `insert into captures (source, raw_text) values ('fax', 'x')`)).rejects.toThrow(/check constraint/)
    // The older sources still work.
    await as(A, `insert into captures (source, raw_text) values ('voice', 'call mum')`)
  })

  it('creates the private photos bucket: 8 MB, images only', async () => {
    const [bucket] = (await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(
      `select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'photos'`)).rows
    expect(bucket.public).toBe(false)
    expect(Number(bucket.file_size_limit)).toBe(8 * 1024 * 1024)
    expect(bucket.allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp'])
  })

  it('lets each user add, read, change and delete only the photos in their own folder', async () => {
    await as(A, `insert into storage.objects (bucket_id, name) values ('photos', '${A}/cap-1.jpg')`)
    await expect(
      as(A, `insert into storage.objects (bucket_id, name) values ('photos', '${B}/cap-1.jpg')`),
    ).rejects.toThrow(/row-level security/)
    await expect(
      as(A, `insert into storage.objects (bucket_id, name) values ('photos', 'cap-1.jpg')`),
    ).rejects.toThrow(/row-level security/)
    await expect(as(null, `insert into storage.objects (bucket_id, name) values ('photos', '${A}/x.jpg')`)).rejects.toThrow()

    const photos = `select name from storage.objects where bucket_id = 'photos'`
    expect(await as(A, photos)).toEqual([{ name: `${A}/cap-1.jpg` }])
    expect(await as(B, photos)).toHaveLength(0)

    // B can neither rename nor delete A's photo.
    expect(await as(B, `update storage.objects set name = '${B}/stolen.jpg' where bucket_id = 'photos' returning name`)).toHaveLength(0)
    expect(await as(B, `delete from storage.objects where bucket_id = 'photos' returning name`)).toHaveLength(0)
    // A can't move it into B's folder.
    await expect(
      as(A, `update storage.objects set name = '${B}/cap-1.jpg' where bucket_id = 'photos'`),
    ).rejects.toThrow(/row-level security/)
    expect(await as(A, `delete from storage.objects where bucket_id = 'photos' returning name`)).toEqual([{ name: `${A}/cap-1.jpg` }])
  })

  it('keeps voice files out of the photos rules', async () => {
    await as(A, `insert into storage.objects (bucket_id, name) values ('voice', '${A}/clip.webm')`)
    expect(await as(A, `select name from storage.objects where bucket_id = 'photos'`)).toHaveLength(0)
  })
})

describe('kaza counts', () => {
  type Counts = { user_id: string; sabah: number; ogle: number; ikindi: number; aksam: number; yatsi: number; updated_at: Date }
  const add = (user: string | null, d: Partial<Record<'sabah' | 'ogle' | 'ikindi' | 'aksam' | 'yatsi', number>>) =>
    as<Counts>(user, `select * from kaza_add(d_sabah => $1, d_ogle => $2, d_ikindi => $3, d_aksam => $4, d_yatsi => $5)`, [
      d.sabah ?? 0, d.ogle ?? 0, d.ikindi ?? 0, d.aksam ?? 0, d.yatsi ?? 0,
    ])

  it("makes the signed-in user's row on first use and adds to it after", async () => {
    const [first] = await add(A, { sabah: 3, yatsi: 2 })
    expect(first).toMatchObject({ user_id: A, sabah: 3, ogle: 0, ikindi: 0, aksam: 0, yatsi: 2 })
    // Two devices adding at once both count.
    await add(A, { sabah: 1 })
    const [row] = await add(A, { sabah: 1, ogle: 5 })
    expect(row).toMatchObject({ sabah: 5, ogle: 5, yatsi: 2 })
  })

  it('never goes below 0 or above 100000', async () => {
    const [row] = await add(A, { sabah: -10, ogle: -1, ikindi: 2_000_000_000, aksam: -2_000_000_000 })
    expect(row).toMatchObject({ sabah: 0, ogle: 4, ikindi: 100000, aksam: 0 })
    const [fresh] = await add(B, { sabah: -5 })
    expect(fresh).toMatchObject({ user_id: B, sabah: 0 })
    await expect(as(A, 'update kaza_counts set sabah = -1')).rejects.toThrow(/check constraint/)
  })

  it("keeps one user's counts from another and from anon", async () => {
    expect(await as(B, 'select * from kaza_counts')).toHaveLength(1)
    expect(await as(B, 'update kaza_counts set sabah = 9 where user_id = $1 returning user_id', [A])).toHaveLength(0)
    expect(await as(B, 'delete from kaza_counts where user_id = $1 returning user_id', [A])).toHaveLength(0)
    await expect(as(B, 'insert into kaza_counts (user_id) values ($1)', [A])).rejects.toThrow(/row-level security|duplicate key/)
    await expect(as(null, 'select * from kaza_counts')).rejects.toThrow(/permission denied/)
    await expect(add(null, { sabah: 1 })).rejects.toThrow(/permission denied/)
    const [row] = await as<Counts>(A, 'select sabah from kaza_counts')
    expect(row.sabah).toBe(0)
  })

  it('stamps updated_at on every change', async () => {
    await db.exec(`update kaza_counts set updated_at = '2000-01-01' where user_id = '${A}'`)
    const [row] = await add(A, { yatsi: 1 })
    expect(new Date(row.updated_at).getFullYear()).toBeGreaterThan(2000)
  })
})

describe('job leads from the daily job search', () => {
  type Lead = { user_id: string; key: string; title: string; organisation: string | null; deadline: string | null; link: string | null; fit: string | null; decision: string; found_on: string | null }
  const newKey = async (user: string | null) => (await as<{ k: string }>(user, 'select job_feed_key_new() as k'))[0].k
  const send = (key: string, roles: unknown) =>
    as<{ r: { received: number; saved: number } }>(null, 'select job_feed_import($1, $2::jsonb) as r', [key, JSON.stringify(roles)])

  it('makes a key that is kept only as its hash', async () => {
    const key = await newKey(A)
    expect(key).toMatch(/^kjf_[0-9a-f]{64}$/)
    const [row] = await as<{ key_hash: string }>(A, 'select key_hash from job_feed_keys')
    expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(row.key_hash).not.toContain(key.slice(4, 20))
    await expect(newKey(null)).rejects.toThrow(/permission denied/)
    await expect(as(A, `insert into job_feed_keys (key_hash) values ('${'0'.repeat(64)}')`)).rejects.toThrow(/permission denied/)
  })

  it("files a search's roles for the key's owner, leaving out what isn't a role", async () => {
    const key = await newKey(A)
    const [{ r }] = await send(key, [
      { title: 'Data analyst', organisation: 'Example Agency', location: 'Brussels', deadline: '2027-01-15', link: 'https://example.org/jobs/1', fit: 8, reason: 'Defence data', found: '2026-12-13' },
      { title: '  Policy   officer ', org: 'Think Tank', deadline: '2027-02-31', link: 'javascript:alert(1)', fit: 'high' },
      { organisation: 'No title' },
      'not a role',
    ])
    expect(r).toEqual({ received: 4, saved: 2 })
    const rows = await as<Lead>(A, 'select * from job_leads order by title')
    expect(rows.map((l) => [l.title, l.organisation, l.link, l.decision])).toEqual([
      ['Data analyst', 'Example Agency', 'https://example.org/jobs/1', 'new'],
      ['Policy officer', 'Think Tank', null, 'new'],
    ])
    expect(rows[1].deadline).toBeNull()
    expect(Number(rows[0].fit)).toBe(8)
    expect(rows.every((l) => l.user_id === A)).toBe(true)
  })

  it("updates a role sent again but keeps the owner's decision", async () => {
    const key = await newKey(A)
    await send(key, [{ title: 'Data analyst', link: 'https://example.org/jobs/2', fit: 5 }])
    await as(A, `update job_leads set decision = 'dismissed' where link = 'https://example.org/jobs/2'`)
    await send(key, [{ title: 'Data analyst (renamed)', link: 'https://example.org/jobs/2', fit: 6 }])
    const [row] = await as<Lead>(A, `select * from job_leads where link = 'https://example.org/jobs/2'`)
    expect(row).toMatchObject({ title: 'Data analyst (renamed)', decision: 'dismissed' })
    expect(Number(row.fit)).toBe(6)
    await expect(as(A, `update job_leads set title = 'x'`)).rejects.toThrow(/permission denied/)
  })

  it('refuses unknown or replaced keys, and keeps leads private', async () => {
    const old = await newKey(B)
    await send(old, [{ title: 'Only for B' }])
    const fresh = await newKey(B)
    await expect(send(old, [{ title: 'Late' }])).rejects.toThrow(/not known/)
    await expect(send('kjf_' + '1'.repeat(64), [])).rejects.toThrow(/not known/)
    await expect(send('short', [])).rejects.toThrow(/feed key/)
    await expect(send(fresh, { title: 'not a list' })).rejects.toThrow(/as a list/)
    expect((await as<Lead>(B, 'select * from job_leads')).map((l) => l.title)).toEqual(['Only for B'])
    expect((await as<Lead>(A, 'select * from job_leads')).some((l) => l.title === 'Only for B')).toBe(false)
    await expect(as(null, 'select * from job_leads')).rejects.toThrow(/permission denied/)
    await expect(as(null, 'select * from job_feed_keys')).rejects.toThrow(/permission denied/)
  })
})

describe('spotify tokens', () => {
  it('are out of reach of every signed-in user and of anon', async () => {
    await db.exec(`insert into spotify_tokens (user_id, refresh_token) values ('${A}', 'secret-refresh')`)
    await db.exec(`insert into spotify_auth_states (state, user_id, verifier) values ('${'s'.repeat(40)}', '${A}', '${'v'.repeat(50)}')`)
    for (const user of [A, B, null]) {
      await expect(as(user, 'select * from spotify_tokens')).rejects.toThrow(/permission denied/)
      await expect(as(user, 'select * from spotify_auth_states')).rejects.toThrow(/permission denied/)
      await expect(as(user, `insert into spotify_tokens (user_id, refresh_token) values ('${B}', 'x')`)).rejects.toThrow(/permission denied/)
    }
    await expect(as(A, 'delete from spotify_tokens')).rejects.toThrow(/permission denied/)
  })
})

describe('weekend prefs, events, looks and daily limit', () => {
  const FRI = '2026-12-18'
  const addEvent = (user: string | null, extra: Record<string, unknown> = {}) => {
    const row = {
      weekend_start: FRI,
      category: 'parties',
      city: 'Brussels',
      name: 'Late Night Techno',
      venue: 'Fuse',
      starts_on: '2026-12-19',
      start_time: '23:00',
      price: '€18',
      reason: 'Matches techno in Brussels.',
      link: 'https://fuse.be/events/late-night-techno',
      ...extra,
    }
    const cols = Object.keys(row)
    return as<{ id: string; user_id: string; decision: string }>(
      user,
      `insert into weekend_events (${cols.join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id, user_id, decision`,
      Object.values(row),
    )
  }

  it('stores per-user weekend preferences privately', async () => {
    const [row] = await as<{ user_id: string; city: string; parties_interests: string[] }>(
      A,
      `insert into weekend_prefs (city, parties_interests, culture_interests)
       values ('Brussels', array['techno', 'jazz'], array['contemporary art'])
       returning user_id, city, parties_interests`,
    )
    expect(row).toEqual({ user_id: A, city: 'Brussels', parties_interests: ['techno', 'jazz'] })
    expect(await as(B, 'select * from weekend_prefs')).toHaveLength(0)
    await expect(as(null, 'select * from weekend_prefs')).rejects.toThrow(/permission denied/)
    await expect(
      as(B, `insert into weekend_prefs (user_id, city) values ($1, 'Paris')`, [A]),
    ).rejects.toThrow(/row-level security/)
  })

  it('enforces Friday weekend_start, Fri-Sun dates, https links, and valid categories/times', async () => {
    const [ok] = await addEvent(A)
    expect(ok.user_id).toBe(A)
    expect(ok.decision).toBe('new')

    // Duplicate link in same weekend + category refused
    await expect(addEvent(A)).rejects.toThrow(/duplicate key/)
    // Non-Friday weekend_start refused (Saturday 2026-12-19)
    await expect(addEvent(A, { weekend_start: '2026-12-19', link: 'https://fuse.be/e2' })).rejects.toThrow(/check constraint/)
    // Date outside Fri..Sun refused (Monday 2026-12-21)
    await expect(addEvent(A, { starts_on: '2026-12-21', link: 'https://fuse.be/e3' })).rejects.toThrow(/check constraint/)
    // Non-https links refused
    await expect(addEvent(A, { link: 'http://fuse.be/e4' })).rejects.toThrow(/check constraint/)
    await expect(addEvent(A, { link: 'javascript:alert(1)' })).rejects.toThrow(/check constraint/)
    // Invalid category or bad time refused
    await expect(addEvent(A, { category: 'sports', link: 'https://fuse.be/e5' })).rejects.toThrow(/check constraint/)
    await expect(addEvent(A, { start_time: '25:00', link: 'https://fuse.be/e6' })).rejects.toThrow(/check constraint/)
    // All-day culture event (null time, null price) allowed
    const [cult] = await addEvent(A, {
      category: 'culture',
      name: 'Retrospective',
      venue: 'Bozar',
      starts_on: FRI,
      start_time: null,
      price: null,
      link: 'https://bozar.be/en/calendar/retrospective',
    })
    expect(cult.user_id).toBe(A)
  })

  it('lets the owner update only decision and item_id, and keeps events private across users', async () => {
    const [task] = await as<{ id: string }>(
      A,
      `insert into items (kind, title, status) values ('task', 'Late Night Techno', 'open') returning id`,
    )
    const [updated] = await as<{ decision: string; item_id: string }>(
      A,
      `update weekend_events set decision = 'saved', item_id = $1 where category = 'parties' returning decision, item_id`,
      [task.id],
    )
    expect(updated).toEqual({ decision: 'saved', item_id: task.id })

    // Cannot edit event fields directly
    await expect(as(A, `update weekend_events set name = 'Hacked' where category = 'parties'`)).rejects.toThrow(/permission denied/)
    await expect(as(A, `update weekend_events set link = 'https://evil.example/' where category = 'parties'`)).rejects.toThrow(/permission denied/)

    // Another user cannot see, modify, or point at A's task
    expect(await as(B, 'select * from weekend_events')).toHaveLength(0)
    await expect(as(null, 'select * from weekend_events')).rejects.toThrow(/permission denied/)
    const [bEv] = await addEvent(B, { link: 'https://fuse.be/events/b-only' })
    await expect(as(B, `update weekend_events set item_id = $1 where id = $2`, [task.id, bEv.id])).rejects.toThrow(/foreign key/)

    // Deleting A's task leaves the event with item_id = null
    await as(A, 'delete from items where id = $1', [task.id])
    const [after] = await as<{ decision: string; item_id: string | null }>(
      A,
      `select decision, item_id from weekend_events where category = 'parties'`,
    )
    expect(after).toEqual({ decision: 'saved', item_id: null })
  })

  it('tracks looks per user and enforces take_weekend_slot daily limit', async () => {
    await as(
      A,
      `insert into weekend_looks (weekend_start, category, city, interests) values ($1, 'parties', 'Brussels', array['techno'])`,
      [FRI],
    )
    expect(await as(B, 'select * from weekend_looks')).toHaveLength(0)
    await expect(as(null, 'select * from weekend_looks')).rejects.toThrow(/permission denied/)

    // Usage table itself is inaccessible directly
    await expect(as(A, 'select * from weekend_usage')).rejects.toThrow(/permission denied/)
    await expect(as(null, 'select take_weekend_slot(2)')).rejects.toThrow(/permission denied/)

    // Allows up to daily_limit per user, then refuses, independently per user
    const take = (user: string, limit: number) =>
      as<{ ok: boolean }>(user, 'select take_weekend_slot($1) as ok', [limit]).then((r) => r[0].ok)
    expect(await take(A, 2)).toBe(true)
    expect(await take(A, 2)).toBe(true)
    expect(await take(A, 2)).toBe(false)
    expect(await take(B, 2)).toBe(true)
  })
})

describe('gym routine and sets', () => {
  const week = (first: string) =>
    JSON.stringify([{ name: first, exercises: [{ name: 'Bench press', sets: 3, reps: 8, weight: 60 }] }, ...Array(6).fill({ name: 'Rest', exercises: [] })])

  it('keeps one routine per user, as seven days', async () => {
    const [row] = await as<{ user_id: string }>(A, `insert into gym_routines (days) values ($1::jsonb) returning user_id`, [week('Push')])
    expect(row.user_id).toBe(A)
    await as(A, `insert into gym_routines (days) values ($1::jsonb) on conflict (user_id) do update set days = excluded.days`, [week('Upper')])
    const [mine] = await as<{ days: { name: string }[] }>(A, 'select days from gym_routines')
    expect(mine.days[0].name).toBe('Upper')
    await expect(as(B, `insert into gym_routines (days) values ('[]'::jsonb)`)).rejects.toThrow(/check constraint/)
    await expect(as(B, `insert into gym_routines (days) values ('{"a":1}'::jsonb)`)).rejects.toThrow(/check constraint|array/)
  })

  it('saves a set once per exercise, set and day, and checks the numbers', async () => {
    await as(A, `insert into gym_sets (local_date, exercise, set_no, reps, weight) values ('2026-12-14', 'Bench press', 1, 8, 60)`)
    await as(A, `insert into gym_sets (local_date, exercise, set_no, reps, weight) values ('2026-12-14', 'Bench press', 1, 7, 62.5)
      on conflict (user_id, local_date, exercise, set_no) do update set reps = excluded.reps, weight = excluded.weight`)
    const sets = await as<{ reps: number; weight: string }>(A, 'select reps, weight from gym_sets')
    expect(sets).toHaveLength(1)
    expect(sets[0]).toMatchObject({ reps: 7 })
    expect(Number(sets[0].weight)).toBe(62.5)
    await as(A, `insert into gym_sets (local_date, exercise, set_no, reps) values ('2026-12-14', 'Pull-up', 1, 10)`)
    await expect(as(A, `insert into gym_sets (local_date, exercise, set_no, reps) values ('2026-12-14', 'Pull-up', 21, 1)`)).rejects.toThrow(/check constraint/)
    await expect(as(A, `insert into gym_sets (local_date, exercise, set_no, reps, weight) values ('2026-12-14', 'Squat', 1, 5, -5)`)).rejects.toThrow(/check constraint/)
    await expect(as(A, `insert into gym_sets (local_date, exercise, set_no, reps) values ('2026-12-14', '  ', 1, 5)`)).rejects.toThrow(/check constraint/)
  })

  it("hides one user's routine and sets from another user and from anon", async () => {
    expect(await as(B, 'select * from gym_routines')).toHaveLength(0)
    expect(await as(B, 'select * from gym_sets')).toHaveLength(0)
    expect(await as(B, `update gym_sets set reps = 0 returning id`)).toHaveLength(0)
    expect(await as(B, `delete from gym_routines returning user_id`)).toHaveLength(0)
    await expect(
      as(B, `insert into gym_sets (user_id, local_date, exercise, set_no, reps) values ($1, '2026-12-14', 'Squat', 1, 5)`, [A]),
    ).rejects.toThrow(/row-level security/)
    await expect(as(null, 'select * from gym_sets')).rejects.toThrow(/permission denied/)
    await expect(as(null, 'select * from gym_routines')).rejects.toThrow(/permission denied/)
    expect(await as(A, 'select * from gym_sets')).toHaveLength(2)
  })
})
