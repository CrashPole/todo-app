/**
 * Decides which addresses the link reader may connect to. Pasted links are untrusted, so
 * anything that isn't plainly on the public internet is refused.
 */

const PRIVATE_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
]

function v4ToNumber(ip: string): number | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!match) return null
  const parts = match.slice(1).map(Number)
  if (parts.some((part) => part > 255)) return null
  return parts.reduce((sum, part) => sum * 256 + part, 0)
}

export function isIpAddress(host: string): boolean {
  return v4ToNumber(host) !== null || host.includes(':')
}

/** True only for addresses on the public internet; anything unrecognised is false. */
export function isPublicAddress(ip: string): boolean {
  const v4 = v4ToNumber(ip)
  if (v4 !== null) {
    return !PRIVATE_V4.some(([base, bits]) => {
      const size = 2 ** (32 - bits)
      return Math.floor(v4 / size) === Math.floor(v4ToNumber(base)! / size)
    })
  }
  // IPv6: only global unicast (2000::/3), which leaves out loopback, private, link-local,
  // IPv4-mapped and NAT64 addresses. Then its special ranges, some of which embed IPv4.
  const match = /^([23][0-9a-f]{3}):([0-9a-f]{0,4}):/i.exec(ip)
  if (!match) return false
  const first = parseInt(match[1], 16)
  const second = parseInt(match[2] || '0', 16)
  if (first === 0x2001 && (second < 0x200 || second === 0xdb8)) return false
  if (first === 0x2002) return false
  if (first === 0x3fff && second < 0x1000) return false
  return true
}
