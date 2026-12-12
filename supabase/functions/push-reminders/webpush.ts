/**
 * Web Push with nothing but Web Crypto: the VAPID token (RFC 8292, an ES256 JWT) that tells
 * the push service who is sending, and the aes128gcm payload encryption (RFC 8291 on top of
 * RFC 8188) that only the browser holding the subscription can undo.
 *
 * Keys are base64url, as `npx web-push generate-vapid-keys` prints them: the public key is the
 * 65-byte uncompressed P-256 point, the private key its 32-byte scalar.
 */

export type Bytes = Uint8Array<ArrayBuffer>

export interface VapidKeys {
  publicKey: string
  privateKey: string
  /** "mailto:someone@example.com" or an https:// address the push service can reach you at. */
  subject: string
}

/** A browser's subscription, as PushSubscription.toJSON() gives it. */
export interface PushTarget {
  endpoint: string
  p256dh: string
  auth: string
}

export interface SendOptions {
  fetch?: typeof fetch
  /** Seconds the push service may hold the message while the device is offline. */
  ttl?: number
  /** A newer message with the same topic replaces one still waiting. */
  topic?: string
  urgency?: 'very-low' | 'low' | 'normal' | 'high'
  now?: number
}

export interface SendResult {
  status: number
  ok: boolean
  /** The subscription no longer exists (404 or 410): remove it. */
  gone: boolean
}

const enc = new TextEncoder()

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

export function fromBase64Url(text: string): Bytes {
  const clean = text.trim().replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) throw new TypeError('Not base64url.')
  const binary = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4))
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function hmac(key: Bytes, data: Bytes): Promise<Bytes> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data))
}

// ---------------------------------------------------------------------------
// VAPID (RFC 8292)
// ---------------------------------------------------------------------------

/** The raw VAPID keys, checked: a 65-byte public point and a 32-byte private scalar. */
export function readVapid(keys: VapidKeys): { publicKey: Bytes; privateKey: Bytes; subject: string } {
  const publicKey = fromBase64Url(keys.publicKey ?? '')
  const privateKey = fromBase64Url(keys.privateKey ?? '')
  if (publicKey.length !== 65 || publicKey[0] !== 4) throw new Error('VAPID_PUBLIC_KEY must be a 65-byte P-256 key in base64url.')
  if (privateKey.length !== 32) throw new Error('VAPID_PRIVATE_KEY must be a 32-byte P-256 key in base64url.')
  const subject = (keys.subject ?? '').trim()
  if (!/^(mailto:\S+@\S+|https:\/\/\S+)$/.test(subject)) throw new Error('VAPID_SUBJECT must be a mailto: or https:// address.')
  return { publicKey, privateKey, subject }
}

const signingKeys = new Map<string, Promise<CryptoKey>>()

function signingKey(publicKey: Bytes, privateKey: Bytes): Promise<CryptoKey> {
  const id = toBase64Url(privateKey)
  let key = signingKeys.get(id)
  if (!key) {
    key = crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        d: id,
        x: toBase64Url(publicKey.slice(1, 33)),
        y: toBase64Url(publicKey.slice(33, 65)),
        ext: false,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign'],
    )
    signingKeys.set(id, key)
  }
  return key
}

/** The Authorization header value: `vapid t=<ES256 JWT>, k=<public key>`. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, now = Date.now()): Promise<string> {
  const { publicKey, privateKey, subject } = readVapid(keys)
  const header = toBase64Url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = toBase64Url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    // At most 24 hours ahead; 12 leaves room for a clock that is a little off.
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: subject,
  })))
  const unsigned = `${header}.${claims}`
  // Web Crypto's ECDSA signature is already the 64-byte r || s that JWS wants.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(publicKey, privateKey), enc.encode(unsigned)),
  )
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${toBase64Url(publicKey)}`
}

// ---------------------------------------------------------------------------
// Payload encryption (RFC 8291, aes128gcm)
// ---------------------------------------------------------------------------

/** One record holds the whole message; push services accept at most 4096 bytes. */
export const RECORD_SIZE = 4096
const MAX_PLAINTEXT = RECORD_SIZE - 16 /* tag */ - 1 /* delimiter */ - 86 /* header */

export interface EncryptOptions {
  /** For tests: a fixed salt and sender key pair instead of fresh random ones. */
  salt?: Bytes
  senderKeys?: CryptoKeyPair
}

/** The encrypted body for one subscription: header (salt, record size, sender key), then the record. */
export async function encryptPayload(plaintext: Bytes, p256dh: string, auth: string, options: EncryptOptions = {}): Promise<Bytes> {
  const receiverKey = fromBase64Url(p256dh)
  const authSecret = fromBase64Url(auth)
  if (receiverKey.length !== 65 || receiverKey[0] !== 4) throw new Error('The subscription key is not a P-256 key.')
  if (authSecret.length < 16) throw new Error('The subscription auth secret is too short.')
  if (plaintext.length > MAX_PLAINTEXT) throw new Error('The message is too long for one push.')

  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const sender = options.senderKeys ??
    (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair)
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey('raw', sender.publicKey))
  const receiver = await crypto.subtle.importKey('raw', receiverKey, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: receiver }, sender.privateKey, 256),
  )

  // RFC 8291 section 3.4: mix in the auth secret and both public keys.
  const prkKey = await hmac(authSecret, shared)
  const keyInfo = concat(enc.encode('WebPush: info\0'), receiverKey, senderPublic, new Uint8Array([1]))
  const ikm = await hmac(prkKey, keyInfo)
  // RFC 8188 section 2.2: the content key and nonce.
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)

  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // 0x02 marks the last (and only) record.
  const record = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plaintext, new Uint8Array([2]))),
  )
  const header = new Uint8Array(16 + 4 + 1 + senderPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = senderPublic.length
  header.set(senderPublic, 21)
  return concat(header, record)
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/**
 * The browsers' push services. Subscriptions are saved by the signed-in user, so the endpoint
 * is untrusted: sending only to these hosts keeps the server from posting to any other address.
 * Chrome, Edge (old and new), Firefox, Safari and the browsers built on them use one of these.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/]

/** True for an https endpoint on a known push service, on the default port. */
export function isPushEndpoint(endpoint: string): boolean {
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false
  return PUSH_HOSTS.some((host) => host.test(url.hostname))
}

/** Sends one encrypted message to one subscription. Never throws for an HTTP answer. */
export async function sendPush(target: PushTarget, payload: string, keys: VapidKeys, options: SendOptions = {}): Promise<SendResult> {
  const doFetch = options.fetch ?? fetch
  const url = new URL(target.endpoint)
  if (url.protocol !== 'https:') throw new Error('Push endpoints must be https.')
  if (!isPushEndpoint(target.endpoint)) throw new Error('That is not a known push service.')
  const body = await encryptPayload(enc.encode(payload), target.p256dh, target.auth)
  const headers: Record<string, string> = {
    Authorization: await vapidAuthorization(target.endpoint, keys, options.now),
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(Math.max(0, Math.floor(options.ttl ?? 3600))),
    Urgency: options.urgency ?? 'normal',
  }
  if (options.topic) headers.Topic = options.topic
  const res = await doFetch(url.href, { method: 'POST', headers, body, redirect: 'manual' })
  // The answer body is not needed; drop it so the connection can be reused.
  await res.body?.cancel().catch(() => {})
  return { status: res.status, ok: res.status >= 200 && res.status < 300, gone: res.status === 404 || res.status === 410 }
}
