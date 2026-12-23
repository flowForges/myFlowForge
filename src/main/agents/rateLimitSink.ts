import type { RateLimitInfo } from '@shared/usage/rateLimit'

/**
 * claude 每一轮自己报的额度(rate_limit_event)→ 用量那一侧(状态栏 / 用量弹窗)。
 * ★不经回调一路传:run / chat / 后台轮次都会收到这种帧,而用量只关心「最新的数」,和是哪一轮无关。
 *  主进程启动时把用量服务的入口装进来;没装(测试、daemon 早期)就丢掉。
 */
let sink: ((provider: string, info: RateLimitInfo) => void) | null = null
export function setRateLimitSink(fn: ((provider: string, info: RateLimitInfo) => void) | null): void { sink = fn }
export function reportRateLimit(provider: string, info: RateLimitInfo): void {
  try { sink?.(provider, info) } catch { /* 用量那边出错不能影响这一轮 */ }
}
