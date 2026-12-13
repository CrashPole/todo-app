import { describe, expect, it } from 'vitest'
import { addDeltas, allBy, applyDelta, deltaTo, NO_KAZA, readCounts, rpcArgs, total, updatedText } from '../src/lib/kaza.ts'
import { clockIn, kerahatAt, kerahatVakitleri, prayerTimes } from '../src/lib/namaz.ts'
import { atClock } from '../src/lib/namazPlace.ts'

describe('kaza counts', () => {
  it('read a stored row, with anything odd as 0', () => {
    expect(readCounts(null)).toEqual(NO_KAZA)
    expect(readCounts({ sabah: 3, ogle: '4', ikindi: -2, aksam: 2.6, yatsi: 1e9, user_id: 'x' })).toEqual({
      sabah: 3,
      ogle: 0,
      ikindi: 0,
      aksam: 3,
      yatsi: 100000,
    })
  })

  it('add up, never below 0, as the database does', () => {
    const c = { sabah: 2, ogle: 0, ikindi: 1, aksam: 0, yatsi: 5 }
    expect(total(c)).toBe(8)
    expect(applyDelta(c, allBy(-1))).toEqual({ sabah: 1, ogle: 0, ikindi: 0, aksam: 0, yatsi: 4 })
    expect(applyDelta(c, allBy(1))).toEqual({ sabah: 3, ogle: 1, ikindi: 2, aksam: 1, yatsi: 6 })
    expect(addDeltas({ sabah: 1 }, { sabah: -1, ogle: 2 })).toEqual({ ogle: 2 })
  })

  it('turn a typed number into a change', () => {
    const c = { ...NO_KAZA, yatsi: 5 }
    expect(deltaTo(c, 'yatsi', '12')).toEqual({ yatsi: 7 })
    expect(deltaTo(c, 'yatsi', '1.200')).toEqual({ yatsi: 1195 })
    expect(deltaTo(c, 'yatsi', '5')).toEqual({})
    expect(deltaTo(c, 'yatsi', '0')).toEqual({ yatsi: -5 })
    expect(deltaTo(c, 'yatsi', 'abc')).toBeNull()
    expect(deltaTo(c, 'yatsi', '')).toBeNull()
  })

  it('send every prayer to the database function, within its limits', () => {
    expect(rpcArgs({ sabah: 2, yatsi: -3 })).toEqual({ d_sabah: 2, d_ogle: 0, d_ikindi: 0, d_aksam: 0, d_yatsi: -3 })
    expect(rpcArgs({ ogle: 1e9 }).d_ogle).toBe(100000)
  })

  it('show the last change like "13 Ara 2026 15:20"', () => {
    const at = new Date(2026, 11, 13, 15, 20)
    expect(updatedText(at)).toBe('13 Ara 2026 15:20')
    expect(updatedText('nonsense')).toBe('')
  })
})

describe('kerahat vakitleri', () => {
  const tz = 'Europe/Brussels'
  const day = {
    imsak: atClock('2026-12-13', '06:35', tz),
    gunes: atClock('2026-12-13', '08:29', tz),
    ogle: atClock('2026-12-13', '12:42', tz),
    ikindi: atClock('2026-12-13', '14:24', tz),
    aksam: atClock('2026-12-13', '16:44', tz),
    yatsi: atClock('2026-12-13', '18:25', tz),
  }

  it("follow Diyanet: after sunrise, before öğle, before akşam", () => {
    const list = kerahatVakitleri(day)
    expect(list.map((k) => `${k.name} ${clockIn(k.from, tz)}-${clockIn(k.to, tz)}`)).toEqual([
      'Güneş doğarken 08:29-09:14',
      'Güneş tepedeyken 12:32-12:42',
      'Güneş batarken 15:59-16:44',
    ])
  })

  it('say when now is one of them', () => {
    const list = kerahatVakitleri(day)
    expect(kerahatAt(atClock('2026-12-13', '12:35', tz), list)?.key).toBe('zeval')
    expect(kerahatAt(atClock('2026-12-13', '12:42', tz), list)).toBeNull()
    expect(kerahatAt(atClock('2026-12-13', '16:00', tz), list)?.key).toBe('batis')
    expect(kerahatAt(atClock('2026-12-13', '10:00', tz), list)).toBeNull()
    expect(kerahatVakitleri(prayerTimes('2026-06-21', { lat: 41, lon: 29, tz: 'Europe/Istanbul' }))).toHaveLength(3)
  })
})
