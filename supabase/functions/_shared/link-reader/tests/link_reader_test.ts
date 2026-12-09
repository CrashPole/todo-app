import assert from 'node:assert/strict'
import { isPublicAddress } from '../address.ts'
import { fetchPage, type FetchOptions } from '../fetch-page.ts'
import { parsePage } from '../parse-page.ts'
import { readLink } from '../read-link.ts'
import type { LinkError } from '../types.ts'

const fixture = (name: string) => Deno.readTextFileSync(new URL(`./fixtures/${name}.html`, import.meta.url))

type Reply = () => Response
const page = (body: string): Reply => () => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } })
const redirect = (location: string): Reply => () => new Response(null, { status: 302, headers: { location } })

/** A pretend internet: every host is public unless `dns` says otherwise. */
function web(replies: Record<string, Reply>, dns: Record<string, string[]> = {}) {
  const visited: string[] = []
  const options: FetchOptions = {
    resolve: (host) => Promise.resolve(dns[host] ?? ['93.184.216.34']),
    fetch: (url) => {
      visited.push(url)
      return Promise.resolve(replies[url]?.() ?? new Response('', { status: 404 }))
    },
  }
  return { options, visited }
}

const code = (expected: LinkError['code']) => (error: unknown) => (error as LinkError).code === expected

Deno.test('only public internet addresses count as public', () => {
  for (const ip of ['8.8.8.8', '172.15.0.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2a00:1450:4001::1']) {
    assert.equal(isPublicAddress(ip), true, ip)
  }
  for (const ip of [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
    '192.168.1.1', '198.19.0.1', '224.0.0.1', '255.255.255.255', '999.1.1.1', '::', '::1', '::ffff:127.0.0.1',
    '::ffff:7f00:1', '64:ff9b::7f00:1', 'fc00::1', 'fe80::1', 'ff02::1', '2002:7f00:1::', '2001::1', '2001:db8::1', 'nonsense',
  ]) {
    assert.equal(isPublicAddress(ip), false, ip)
  }
})

Deno.test('links that are not plain public web links are refused without fetching', async () => {
  const { options, visited } = web({}, { 'sneaky.example.com': ['93.184.216.34', '10.0.0.5'] })
  for (const link of ['hello', 'file:///etc/passwd', 'ftp://example.com/', 'https://me:secret@example.com/', 'http://example.com:8080/']) {
    await assert.rejects(fetchPage(link, options), code('bad_url'), link)
  }
  for (const link of [
    'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://localhost/', 'http://localhost./', 'http://printer.local/', 'http://169.254.169.254/latest/meta-data/', 'https://sneaky.example.com/',
  ]) {
    await assert.rejects(fetchPage(link, options), code('private_address'), link)
  }
  assert.deepEqual(visited, [])
})

Deno.test('a host that cannot be looked up is refused', async () => {
  const { options, visited } = web({}, { 'gone.example.com': [] })
  await assert.rejects(fetchPage('https://gone.example.com/', options), code('unreachable'))
  assert.deepEqual(visited, [])
})

Deno.test('every redirect is checked before it is followed', async () => {
  const { options, visited } = web({
    'https://short.example.com/a': redirect('http://169.254.169.254/'),
    'https://short.example.com/b': redirect('file:///etc/passwd'),
    'https://short.example.com/c': redirect('/d'),
    'https://short.example.com/d': page('<p>hi</p>'),
  })
  await assert.rejects(fetchPage('https://short.example.com/a', options), code('private_address'))
  await assert.rejects(fetchPage('https://short.example.com/b', options), code('bad_url'))
  assert.equal((await fetchPage('https://short.example.com/c', options)).finalUrl, 'https://short.example.com/d')
  assert.equal(visited.length, 4)
})

Deno.test('redirect loops stop after a few hops', async () => {
  const { options, visited } = web({ 'https://loop.example.com/': redirect('https://loop.example.com/') })
  await assert.rejects(fetchPage('https://loop.example.com/', options), code('too_many_redirects'))
  assert.equal(visited.length, 5)
})

Deno.test('long pages are cut off and slow ones given up on', async () => {
  const { options } = web({ 'https://example.com/': page('x'.repeat(5000)) })
  assert.equal((await fetchPage('https://example.com/', { ...options, maxBytes: 1000 })).html.length, 1000)

  const slow: FetchOptions = { ...options, timeoutMs: 20, fetch: () => new Promise(() => {}) }
  await assert.rejects(fetchPage('https://example.com/', slow), code('timeout'))
})

Deno.test("the page's own charset is used when the header has none", async () => {
  const bytes = new Uint8Array([...new TextEncoder().encode('<meta charset="iso-8859-9"><p>'), 0xfe])
  const { options } = web({ 'https://example.com/': () => new Response(bytes, { headers: { 'content-type': 'text/html' } }) })
  assert.ok((await fetchPage('https://example.com/', options)).html.endsWith('ş'))
})

Deno.test('an article gives its details and text without the menus', async () => {
  const url = 'https://letters.example.com/p/gardens?utm_source=mail'
  const { options } = web({ [url]: page(fixture('article')) })
  const preview = await readLink(` ${url}\n`, options)
  assert.equal(preview.url, url)
  assert.equal(preview.status, 'read')
  assert.equal(preview.title, 'Why small gardens thrive')
  assert.equal(preview.description, 'Notes on growing more in less space.')
  assert.equal(preview.image, 'https://letters.example.com/images/garden.jpg')
  assert.equal(preview.site, 'Example Letters')
  assert.equal(preview.author, 'Sam Example')
  assert.equal(preview.publishedAt, '2026-11-02T09:00:00Z')
  assert.equal(preview.job, null)
  assert.match(preview.text!, /Start with the soil/)
  assert.ok(preview.text!.split('\n').length >= 3)
  assert.doesNotMatch(preview.text!, /Subscribe now|Cookie settings/)
})

Deno.test('a job page gives the role, company, place, pay and deadline', async () => {
  const url = 'https://jobs.example.com/1'
  const preview = await readLink(url, web({ [url]: page(fixture('job')) }).options)
  assert.equal(preview.title, 'Research Engineer at Example Labs')
  assert.deepEqual(preview.job, {
    role: 'Research Engineer',
    company: 'Example Labs',
    location: 'Berlin, DE; remote',
    salary: 'EUR 60000–75000 per year',
    deadline: '2026-12-31',
  })
  assert.equal(preview.text, 'Build tools for research.\nWrite code\nRun studies')
})

Deno.test('a sparse job page leaves unknown fields empty', () => {
  const html = '<script type="application/ld+json">{"@type":["JobPosting"],"title":"Baker"}</script>'
  const { job, text } = parsePage(html, 'https://example.com/')
  assert.deepEqual(job, { role: 'Baker', company: null, location: null, salary: null, deadline: null })
  assert.equal(text, null)
})

Deno.test('an unsafe preview image is dropped', () => {
  const html = '<html><head><meta property="og:image" content="javascript:alert(1)"></head><body></body></html>'
  assert.equal(parsePage(html, 'https://example.com/').image, null)
})

Deno.test('Instagram and Facebook keep the link, and a preview when there is one', async () => {
  const wall = 'https://www.instagram.com/p/1/'
  const post = 'https://www.instagram.com/p/2/'
  const bounced = 'https://www.facebook.com/post/3'
  const { options } = web({
    [wall]: page(fixture('login-wall')),
    [post]: page(fixture('social-preview')),
    [bounced]: redirect('/login/?next=post'),
    'https://www.facebook.com/login/?next=post': page('<title>Facebook</title>'),
  })
  const walled = await readLink(wall, options)
  assert.deepEqual([walled.status, walled.url, walled.site, walled.title], ['unavailable', wall, 'Instagram', null])
  const shown = await readLink(post, options)
  assert.deepEqual([shown.status, shown.title, shown.text], ['preview', 'Example Bakery on Instagram', null])
  const login = await readLink(bounced, options)
  assert.deepEqual([login.status, login.finalUrl, login.site], ['unavailable', bounced, 'Facebook'])
})

Deno.test('pages that fail still keep the link, with a reason', async () => {
  const pdf = 'https://example.com/a.pdf'
  const { options } = web({ [pdf]: () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) })
  const missing = await readLink('https://example.com/missing', options)
  assert.deepEqual([missing.status, missing.reason, missing.site], ['unavailable', 'The site answered with an error (404).', 'example.com'])
  assert.equal((await readLink(pdf, options)).reason, "The link isn't a web page.")
  const down = await readLink('https://example.com/', { ...options, fetch: () => Promise.reject(new TypeError('boom')) })
  assert.equal(down.reason, "The site couldn't be reached.")
  assert.equal((await readLink('nonsense', options)).status, 'unavailable')
})
