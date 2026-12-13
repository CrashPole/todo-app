import assert from 'node:assert/strict'
import { decode, fetchTimes, isId, parseCountries, parseDays, parseTimes, readDate, readRegions, TtlCache } from '../namaz.ts'

// A trimmed Bruksel page as Diyanet serves it (13 December 2026).
const PAGE = `<html><head><title>Bruksel Namaz Vakitleri | Diyanet &#304;&#351;leri Ba&#351;kanl&#305;&#287;&#305;</title></head><body>
<div class="tpt-cell"><div class="tpt-title">K&#305;ble A&#231;&#305;s&#305;</div> <div class="tpt-time">123</div></div>
<div class="tpt-cell"> <div class="tpt-title">Kıble Zamanı</div>
  <div class="tpt-time">00:00</div> </div>
<table class="table vakit-table"><thead><tr><th>Miladi Tarih</th></tr></thead><tbody>
<tr><td>13 Aralık 2026 Pazar</td><td>4 Recep 1448</td><td>06:35</td><td>08:29</td><td>12:42</td><td>14:24</td><td>16:44</td><td>18:25</td></tr>
</tbody></table>
<table class="table vakit-table"><tbody>
<tr> <td>13 Aral&#305;k 2026 Pazar</td> <td>4 Recep 1448</td> <td>06:35</td> <td>08:29</td> <td>12:42</td> <td>14:24</td> <td>16:44</td> <td>18:25</td> </tr>
<tr><td>12 Ocak 2027 Salı</td><td>4 Şaban 1448</td><td>06:42</td><td>08:34</td><td>12:56</td><td>14:45</td><td>17:07</td><td>18:46</td></tr>
</tbody></table>
<table class="table vakit-table" id="yourTable"><tbody>
<tr><td>01 Ocak 2026 Perşembe</td><td>12 Recep 1447</td><td>06:44</td><td>08:38</td><td>12:51</td><td>14:34</td><td>16:54</td><td>18:35</td></tr>
<tr><td>21 Haziran 2026 Pazar</td><td>6 Muharrem 1448</td><td>03:56</td><td>05:22</td><td>13:49</td><td>18:10</td><td>22:07</td><td>23:23</td></tr>
<tr><td>13 Aralık 2026 Pazar</td><td>4 Recep 1448</td><td>06:35</td><td>08:29</td><td>12:42</td><td>14:24</td><td>16:44</td><td>18:25</td></tr>
<tr><td>bad row</td><td>x</td></tr>
</tbody></table></body></html>`

Deno.test('entities and Turkish dates are read', () => {
  assert.equal(decode('K&#305;ble A&#231;&#305;s&#305; &amp; &#x130;'), 'Kıble Açısı & İ')
  assert.equal(readDate('13 Aralık 2026 Pazar'), '2026-12-13')
  assert.equal(readDate('01 Şubat 2027 Pazartesi'), '2027-02-01')
  assert.equal(readDate('5 OCAK 2027'), '2027-01-05')
  assert.equal(readDate('Miladi Tarih'), null)
})

Deno.test('a district page gives its name, qibla, kıble zamanı and every day once, in order', () => {
  const t = parseTimes(PAGE)
  assert.equal(t.name, 'Bruksel')
  assert.equal(t.qibla, 123)
  assert.equal(t.qiblaTime, '00:00')
  assert.equal(t.today, '2026-12-13')
  assert.deepEqual(
    t.days.map((d) => d.date),
    ['2026-01-01', '2026-06-21', '2026-12-13', '2027-01-12'],
  )
  assert.deepEqual(t.days[2], {
    date: '2026-12-13',
    hicri: '4 Recep 1448',
    vakit: ['06:35', '08:29', '12:42', '14:24', '16:44', '18:25'],
  })
  assert.deepEqual(parseDays('<p>nothing</p>'), [])
})

Deno.test('the country menu and the region lists are read', () => {
  const home = `<select class="country-select region-select" name="country" aria-label="Ülke Seçimi">
    <option value="33">ABD</option> <option value="11">BELCIKA</option><option value="2" selected>T&#220;RK&#304;YE</option></select>`
  assert.deepEqual(parseCountries(home), [
    { id: '33', name: 'ABD' },
    { id: '11', name: 'BELCIKA' },
    { id: '2', name: 'TÜRKİYE' },
  ])
  // Belgium: one state with the country's name, and the districts straight away.
  const belgium = readRegions({
    StateList: [{ SehirAdi: 'BELCIKA', SehirID: '664' }],
    StateRegionList: [
      { IlceAdi: 'ANTWERPEN', IlceID: '11914' },
      { IlceAdi: 'BRUKSEL', IlceID: '11915' },
      { IlceAdi: 'BAD', IlceID: 'x1' },
    ],
  })
  assert.deepEqual(belgium, {
    states: [],
    districts: [
      { id: '11914', name: 'ANTWERPEN' },
      { id: '11915', name: 'BRUKSEL' },
    ],
  })
  // Turkey: provinces first, no districts until one is chosen.
  const turkey = readRegions({ StateList: [{ SehirAdi: 'ADANA', SehirID: '500' }, { SehirAdi: 'ANKARA', SehirID: '506' }], StateRegionList: null })
  assert.equal(turkey.states.length, 2)
  assert.deepEqual(turkey.districts, [])
  assert.deepEqual(readRegions(null), { states: [], districts: [] })
})

Deno.test('only digit ids are accepted', () => {
  assert.ok(isId('11915'))
  assert.ok(!isId('11915/../x'))
  assert.ok(!isId(11915))
  assert.ok(!isId(''))
})

Deno.test('times are fetched from Diyanet only, for the district asked', async () => {
  const asked: string[] = []
  const t = await fetchTimes('11915', (url) => {
    asked.push(url)
    return Promise.resolve(new Response(PAGE, { status: 200 }))
  })
  assert.deepEqual(asked, ['https://namazvakitleri.diyanet.gov.tr/tr-TR/11915'])
  assert.equal(t.days.length, 4)
  await assert.rejects(fetchTimes('1', () => Promise.resolve(new Response('<p>empty</p>', { status: 200 }))))
  await assert.rejects(fetchTimes('1', () => Promise.resolve(new Response('', { status: 503 }))))
})

Deno.test('the cache forgets old entries', () => {
  const c = new TtlCache<number>(1000, 2)
  c.set('a', 1, 0)
  assert.equal(c.get('a', 500), 1)
  assert.equal(c.get('a', 1500), null)
  c.set('b', 2, 0)
  c.set('c', 3, 0)
  c.set('d', 4, 0)
  assert.equal(c.get('b', 0), null)
  assert.equal(c.get('d', 0), 4)
})
