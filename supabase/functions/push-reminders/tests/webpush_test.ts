import assert from 'node:assert/strict'
import {
  type Bytes,
  concat,
  encryptPayload,
  fromBase64Url,
  isPushEndpoint,
  readVapid,
  RECORD_SIZE,
  sendPush,
  toBase64Url,
  vapidAuthorization,
  type VapidKeys,
} from '../webpush.ts'

const enc = new TextEncoder()
const dec = new TextDecoder()

/** A fresh VAPID key pair in the format `web-push generate-vapid-keys` prints. */
async function vapidKeys(): Promise<VapidKeys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { publicKey: toBase64Url(raw), privateKey: jwk.d!, subject: 'mailto:owner@example.com' }
}

/** A browser's side of a subscription: its ECDH key pair and auth secret. */
async function browser() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const auth = crypto.getRandomValues(new Uint8Array(16))
  return { pair, p256dh: toBase64Url(raw), auth: toBase64Url(auth), raw, authBytes: auth }
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

/** What the browser does with a pushed body (RFC 8291 / 8188), written out separately. */
async function decrypt(body: Bytes, b: Awaited<ReturnType<typeof browser>>): Promise<{ text: string; rs: number }> {
  const salt = body.slice(0, 16)
  const rs = new DataView(body.buffer, body.byteOffset).getUint32(16)
  const idlen = body[20]
  const senderRaw = body.slice(21, 21 + idlen)
  const record = body.slice(21 + idlen)
  const sender = await crypto.subtle.importKey('raw', senderRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: sender }, b.pair.privateKey, 256))
  const prkKey = await hmac(b.authBytes, shared)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), b.raw, senderRaw, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16)
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, record))
  assert.equal(plain[plain.length - 1], 2, 'last record delimiter')
  return { text: dec.decode(plain.slice(0, -1)), rs }
}

Deno.test('base64url round-trips and accepts padding', () => {
  const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255])
  const text = toBase64Url(bytes)
  assert.doesNotMatch(text, /[+/=]/)
  assert.deepEqual(fromBase64Url(text), bytes)
  assert.deepEqual(fromBase64Url(text + '='), bytes)
  assert.throws(() => fromBase64Url('not base64!'))
})

Deno.test('VAPID: an ES256 token for the push service origin that verifies with the public key', async () => {
  const keys = await vapidKeys()
  const now = Date.UTC(2026, 11, 12, 6, 0)
  const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc:def', keys, now)
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)
  assert.ok(m, header)
  assert.deepEqual(JSON.parse(dec.decode(fromBase64Url(m[1]))), { typ: 'JWT', alg: 'ES256' })
  const claims = JSON.parse(dec.decode(fromBase64Url(m[2])))
  assert.equal(claims.aud, 'https://fcm.googleapis.com')
  assert.equal(claims.sub, 'mailto:owner@example.com')
  assert.equal(claims.exp, now / 1000 + 12 * 3600)
  assert.equal(m[4], keys.publicKey)
  const signature = fromBase64Url(m[3])
  assert.equal(signature.length, 64)
  const pub = await crypto.subtle.importKey('raw', fromBase64Url(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, signature, enc.encode(`${m[1]}.${m[2]}`))
  assert.ok(ok, 'signature verifies')
})

Deno.test('VAPID: refuses missing or malformed keys and subjects', async () => {
  const keys = await vapidKeys()
  assert.throws(() => readVapid({ ...keys, publicKey: '' }), /VAPID_PUBLIC_KEY/)
  assert.throws(() => readVapid({ ...keys, privateKey: keys.privateKey.slice(4) }), /VAPID_PRIVATE_KEY/)
  assert.throws(() => readVapid({ ...keys, subject: 'owner@example.com' }), /VAPID_SUBJECT/)
  assert.doesNotThrow(() => readVapid({ ...keys, subject: 'https://kuteos.com/' }))
})

Deno.test('aes128gcm: the browser can decrypt what is sent, and every message is different', async () => {
  const b = await browser()
  const message = JSON.stringify({ title: 'Good morning', body: '3 morning practices today. Tap to start.' })
  const one = await encryptPayload(enc.encode(message), b.p256dh, b.auth)
  const two = await encryptPayload(enc.encode(message), b.p256dh, b.auth)
  assert.notDeepEqual(one, two)
  // Header: 16 salt + 4 record size + 1 key length + 65 key; record: text + delimiter + 16 tag.
  assert.equal(one.length, 86 + enc.encode(message).length + 1 + 16)
  const got = await decrypt(one, b)
  assert.equal(got.text, message)
  assert.equal(got.rs, RECORD_SIZE)
  assert.equal((await decrypt(two, b)).text, message)
})

Deno.test('aes128gcm: another browser cannot decrypt it', async () => {
  const b = await browser()
  const other = await browser()
  const body = await encryptPayload(enc.encode('hello'), b.p256dh, b.auth)
  await assert.rejects(() => decrypt(body, other))
})

Deno.test('aes128gcm: a fixed salt and sender key give the same body', async () => {
  const b = await browser()
  const senderKeys = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair
  const salt = new Uint8Array(16).fill(7)
  const x = await encryptPayload(enc.encode('same'), b.p256dh, b.auth, { salt, senderKeys })
  const y = await encryptPayload(enc.encode('same'), b.p256dh, b.auth, { salt, senderKeys })
  assert.deepEqual(x, y)
  assert.deepEqual(x.slice(0, 16), salt)
})

Deno.test('aes128gcm: refuses bad keys and messages too long for one push', async () => {
  const b = await browser()
  await assert.rejects(() => encryptPayload(enc.encode('x'), toBase64Url(new Uint8Array(33)), b.auth), /P-256/)
  await assert.rejects(() => encryptPayload(enc.encode('x'), b.p256dh, toBase64Url(new Uint8Array(4))), /auth/)
  await assert.rejects(() => encryptPayload(new Uint8Array(4000), b.p256dh, b.auth), /too long/)
})

Deno.test('sendPush: posts the encrypted body with the Web Push headers', async () => {
  const keys = await vapidKeys()
  const b = await browser()
  const calls: { url: string; init: RequestInit }[] = []
  const fakeFetch = ((url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(new Response('', { status: 201 }))
  }) as typeof fetch
  const target = { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/abc', p256dh: b.p256dh, auth: b.auth }
  const result = await sendPush(target, '{"title":"Good evening"}', keys, { fetch: fakeFetch, ttl: 7200, topic: 'kuteos-evening' })
  assert.deepEqual(result, { status: 201, ok: true, gone: false })
  assert.equal(calls.length, 1)
  const { url, init } = calls[0]
  assert.equal(url, target.endpoint)
  assert.equal(init.method, 'POST')
  const h = init.headers as Record<string, string>
  assert.match(h.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/)
  assert.match(h.Authorization, /k=[\w-]+$/)
  assert.equal(h['Content-Encoding'], 'aes128gcm')
  assert.equal(h['Content-Type'], 'application/octet-stream')
  assert.equal(h.TTL, '7200')
  assert.equal(h.Topic, 'kuteos-evening')
  assert.equal(h.Urgency, 'normal')
  const claims = JSON.parse(dec.decode(fromBase64Url(h.Authorization.split(' ')[1].slice(2).split('.')[1])))
  assert.equal(claims.aud, 'https://updates.push.services.mozilla.com')
  assert.equal((await decrypt(init.body as Bytes, b)).text, '{"title":"Good evening"}')
})

Deno.test('sendPush: 404 and 410 mean the subscription is gone; other errors are failures', async () => {
  const keys = await vapidKeys()
  const b = await browser()
  const target = { endpoint: 'https://web.push.apple.com/abc', p256dh: b.p256dh, auth: b.auth }
  for (const [status, ok, gone] of [[404, false, true], [410, false, true], [413, false, false], [429, false, false], [500, false, false], [200, true, false]] as const) {
    const fakeFetch = (() => Promise.resolve(new Response('nope', { status }))) as unknown as typeof fetch
    assert.deepEqual(await sendPush(target, 'x', keys, { fetch: fakeFetch }), { status, ok, gone }, String(status))
  }
  await assert.rejects(() => sendPush({ ...target, endpoint: 'http://web.push.apple.com/abc' }, 'x', keys), /https/)
})

Deno.test('only known push services are sent to', async () => {
  for (const ok of [
    'https://fcm.googleapis.com/fcm/send/abc',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc',
  ]) assert.equal(isPushEndpoint(ok), true, ok)
  for (const bad of [
    'https://169.254.169.254/latest',
    'https://localhost/x',
    'https://example.com/push',
    'https://fcm.googleapis.com.evil.test/x',
    'https://evilpush.apple.com.test/x',
    'https://fcm.googleapis.com:8443/x',
    'https://user:pw@fcm.googleapis.com/x',
    'http://fcm.googleapis.com/x',
    'not a url',
  ]) assert.equal(isPushEndpoint(bad), false, bad)
  const keys = await vapidKeys()
  let called = false
  const b = await browser()
  await assert.rejects(
    () => sendPush({ endpoint: 'https://example.com/push', p256dh: b.p256dh, auth: b.auth }, 'x', keys, { fetch: () => { called = true; return Promise.resolve(new Response(null, { status: 201 })) } }),
    /known push service/,
  )
  assert.equal(called, false)
})
