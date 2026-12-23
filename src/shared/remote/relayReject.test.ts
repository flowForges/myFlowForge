import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { RELAY_CLOSE, relayRejectText, isRelayReject } from './relayReject'

/** relay 是独立包,不能 import —— 对着它的源码核对数字,漂了就红。 */
describe('中转拒绝码和 relay/src/core.ts 是同一份', () => {
  const src = readFileSync(join(__dirname, '../../../relay/src/core.ts'), 'utf8')
  const map: Record<string, string> = { roomQuota: 'room_quota', ipRooms: 'ip_rooms', globalQuota: 'global_quota', msgTooLarge: 'msg_too_large', rateLimited: 'rate_limited', paused: 'paused', ipDailyRooms: 'ip_daily_rooms' }
  for (const [k, relayKey] of Object.entries(map)) {
    it(`${k} = ${relayKey}`, () => {
      const m = new RegExp(`\\b${relayKey}:\\s*(\\d+)`).exec(src)
      expect(m, `relay 里找不到 ${relayKey}`).not.toBeNull()
      expect(Number(m![1])).toBe(RELAY_CLOSE[k as keyof typeof RELAY_CLOSE])
    })
  }
  it('认得的码说人话,不认得的回落', () => {
    expect(relayRejectText(4421)).toContain('额度')
    expect(isRelayReject(4403)).toBe(false)
    expect(relayRejectText(undefined, 'x')).toBe('中转连不上:x')
  })
})
