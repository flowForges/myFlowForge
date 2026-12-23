import type { NamedUsageWindow, StatusbarUsage, UsageWindow } from './types'
import { weeklyName } from './claude'

/** Claude 流里 `rate_limit_event` 带的那一个数据点。utilization 0..1,resetsAt 是 unix 秒。 */
export interface ClaudeRateLimitInfo {
  rateLimitType?: string
  utilization?: number
  resetsAt?: number
  status?: string
}

function finite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

// 在旧窗口上叠一个实时点:有 utilization 就换 used,有 resetsAt 就换 resetAt;
// 都没有时,只有 status=rejected 能说明「已经打满」。什么都推不出来 → undefined(不动)。
function mergeWindow(prev: UsageWindow | undefined, info: ClaudeRateLimitInfo): UsageWindow | undefined {
  const u = finite(info.utilization)
  const r = finite(info.resetsAt)
  let used: number | undefined
  if (u !== undefined) used = Math.round(Math.min(1, Math.max(0, u > 1 ? u / 100 : u)) * 100)
  else if (info.status === 'rejected') used = 100
  const resetAt = r === undefined ? undefined : r > 1e12 ? r : r * 1000
  if (used === undefined && resetAt === undefined) return undefined
  if (used === undefined && !prev) return undefined // 只有重置时间、没有用量 → 新建窗口没有意义
  const base: UsageWindow = prev ? { ...prev } : { used: 0, limit: 100 }
  if (used !== undefined) {
    // 实时点是百分比:按旧窗口的 limit 折算,保持同一刻度
    base.used = base.limit > 0 && base.limit !== 100 ? Math.round((used / 100) * base.limit) : used
    if (!(base.limit > 0)) base.limit = 100
  }
  if (resetAt !== undefined) base.resetAt = resetAt
  return base
}

/**
 * 把一条实时 rate_limit_event 合并进已缓存的 Claude 快照。
 * 未知的 rateLimitType、或推不出任何新信息 → 返回 undefined(调用方据此不广播)。
 */
export function mergeClaudeRateLimit(prev: StatusbarUsage | undefined, info: ClaudeRateLimitInfo): StatusbarUsage | undefined {
  const type = typeof info.rateLimitType === 'string' ? info.rateLimitType.trim().toLowerCase() : ''
  if (!type) return undefined
  const cur: StatusbarUsage = prev ? { ...prev } : { label: 'Claude' }

  if (type === 'five_hour') {
    const w = mergeWindow(cur.window5h, info)
    return w ? { ...cur, window5h: w } : undefined
  }
  if (type === 'seven_day') {
    const w = mergeWindow(cur.weekly, info)
    return w ? { ...cur, weekly: w } : undefined
  }
  if (type === 'overage') {
    const u = finite(info.utilization)
    if (u === undefined) return undefined
    const pct = Math.min(100, Math.max(0, u > 1 ? u : u * 100))
    return { ...cur, credits: { ...cur.credits, pct } }
  }
  const m = /^seven_day_([a-z0-9_]+)$/.exec(type)
  if (!m) return undefined
  const windows = [...(cur.windows ?? [])]
  const i = windows.findIndex(w => w.key === type)
  const w = mergeWindow(i >= 0 ? windows[i] : undefined, info)
  if (!w) return undefined
  const named: NamedUsageWindow = { ...w, key: type, name: i >= 0 ? windows[i]!.name : weeklyName(m[1]!) }
  if (i >= 0) windows[i] = named
  else windows.push(named)
  return { ...cur, windows }
}
