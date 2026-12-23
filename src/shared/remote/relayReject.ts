/**
 * 中转拒绝时的 WebSocket close code → 人话。
 * ★和 `relay/src/core.ts` 的 `RELAY_CLOSE_CODES` 必须同一份数字(relay 是独立包,不能互相 import,
 *  这里抄一份,由 relayReject.test.ts 对着 relay 的源码核对)。
 */
export const RELAY_CLOSE = {
  roomQuota: 4421,
  ipRooms: 4422,
  globalQuota: 4423,
  msgTooLarge: 4424,
  rateLimited: 4425,
  paused: 4426,
  ipDailyRooms: 4427,
} as const

const TEXT: Record<number, string> = {
  [RELAY_CLOSE.roomQuota]: '这台电脑今天的中转额度用完了,明天(UTC 0 点)恢复;同一网络里照常能连',
  [RELAY_CLOSE.ipRooms]: '这个网络里连官方中转的电脑太多了',
  [RELAY_CLOSE.globalQuota]: '官方中转今天的总额度满了,明天恢复;可以换成自建中转',
  [RELAY_CLOSE.msgTooLarge]: '一条消息太大,被中转拒收了',
  [RELAY_CLOSE.rateLimited]: '发得太快,被中转限速了',
  [RELAY_CLOSE.paused]: '官方中转暂停服务了,可以换成自建中转',
  [RELAY_CLOSE.ipDailyRooms]: '这个网络今天新连官方中转的电脑太多了,明天恢复',
}

export function relayRejectText(code?: number, fallback?: string): string {
  if (code && TEXT[code]) return TEXT[code]
  return `中转连不上${fallback ? `:${fallback}` : ''}`
}

export function isRelayReject(code?: number): boolean {
  return !!code && code in TEXT
}
