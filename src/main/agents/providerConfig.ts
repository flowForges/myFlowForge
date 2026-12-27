import { readAgentsConfig, readSettings } from '../config/store'
import { effectiveProxy } from '../net/systemProxy'
import { isDirect } from '@shared/agentProxy'

/** 这个助手该用的代理:用户让它直连的就是 ''(buildAgentEnv 会连继承来的代理变量一起清掉) */
export function providerDirect(providerId: string): boolean {
  let direct: boolean | undefined
  try { direct = readAgentsConfig().providers.find(p => p.id === providerId)?.direct } catch { /* 读不到按默认 */ }
  return isDirect(providerId, direct)
}
export function providerProxy(providerId: string): string {
  return providerDirect(providerId) ? '' : effectiveProxy(readSettings().agentProxy)
}

/**
 * The per-provider timezone (IANA name) the user configured in 设置 → 编码代理, or undefined if none.
 * Fed into buildAgentEnv({ timezone }) at spawn so the provider's clock matches the chosen region.
 * Kept as a tiny standalone read so every spawn site (chat, delegate) shares one lookup instead of
 * re-implementing the agents.json read.
 */
export function providerTimezone(providerId: string): string | undefined {
  // Defensive: a timezone lookup is a nicety and must NEVER abort a spawn. Any config-read failure
  // falls back to "no timezone" (follow system) rather than throwing into the chat/delegate turn.
  try {
    const tz = readAgentsConfig().providers.find(p => p.id === providerId)?.timezone?.trim()
    return tz || undefined
  } catch {
    return undefined
  }
}
