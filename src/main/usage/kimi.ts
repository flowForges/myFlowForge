import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HttpClient, NamedUsageWindow, StatusbarUsage, UsageWindow } from './types'

/**
 * Kimi Code 额度:`GET api.kimi.com/coding/v1/usages`(和 kimi 自己的 /usage 同一个接口,解析照它的
 * parseManagedUsagePayload:usage = 每周总量,limits[] = 带 window 的限速窗口,boosterWallet = 加油包)。
 *
 * 令牌:贴的凭据(Kimi Code API key)→ ~/.kimi-code/credentials/kimi-code.json(新版 kimi)→ ~/.kimi/credentials/kimi-code.json(旧版)。
 * ★过期了不替它刷新:刷新会轮换 refresh_token,和 kimi 自己抢就会把它登出。过期就提示打开 kimi 用一下。
 */

type Deps = { home?: string; readFile?: (p: string) => string; nowMs?: number; env?: NodeJS.ProcessEnv }

export function readKimiToken(deps: Deps = {}): string {
  const home = deps.home ?? homedir()
  const env = deps.env ?? process.env
  const read = deps.readFile ?? ((p) => readFileSync(p, 'utf8'))
  const now = (deps.nowMs ?? Date.now()) / 1000
  const kimiHome = env.KIMI_CODE_HOME?.trim() || join(home, '.kimi-code')
  let expired = false
  for (const p of [join(kimiHome, 'credentials', 'kimi-code.json'), join(home, '.kimi', 'credentials', 'kimi-code.json')]) {
    let j: { access_token?: string; expires_at?: number }
    try { j = JSON.parse(read(p)) as typeof j } catch { continue }
    if (!j.access_token) continue
    if (typeof j.expires_at === 'number' && j.expires_at > 0 && j.expires_at < now) { expired = true; continue }
    return j.access_token
  }
  throw new Error(expired ? 'Kimi 登录令牌过期了:打开 kimi 随便用一下就会刷新' : 'Kimi 未登录:在终端运行 kimi 后 /login')
}

function int(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return undefined
}
function rec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

function row(raw: unknown): UsageWindow | undefined {
  const o = rec(raw)
  if (!o) return undefined
  const used = int(o.used), limit = int(o.limit)
  if (used === undefined && limit === undefined) return undefined
  const t = typeof o.resetTime === 'string' ? Date.parse(o.resetTime) : NaN
  return { used: used ?? 0, limit: limit ?? 0, ...(Number.isNaN(t) ? {} : { resetAt: t }) }
}

const UNIT: Record<string, [string, number]> = {
  TIME_UNIT_MINUTE: ['分钟', 1], TIME_UNIT_HOUR: ['小时', 60], TIME_UNIT_DAY: ['天', 1440], TIME_UNIT_WEEK: ['周', 10080],
}

/** window → 分钟数 + 中文名(300 分钟 → 5 小时) */
function windowOf(raw: unknown): { minutes: number; name: string } | undefined {
  const o = rec(raw)
  const d = int(o?.duration)
  const u = typeof o?.timeUnit === 'string' ? UNIT[o.timeUnit] : undefined
  if (!d || !u) return undefined
  const minutes = d * u[1]
  if (minutes % 10080 === 0) return { minutes, name: `${minutes / 10080} 周` }
  if (minutes % 1440 === 0) return { minutes, name: `${minutes / 1440} 天` }
  if (minutes % 60 === 0) return { minutes, name: `${minutes / 60} 小时` }
  return { minutes, name: `${minutes} 分钟` }
}

export function normalizeKimi(raw: unknown): StatusbarUsage {
  const o = rec(raw) ?? {}
  const out: StatusbarUsage = { label: 'Kimi' }
  const weekly = row(o.usage)
  if (weekly && weekly.limit > 0) out.weekly = weekly
  const windows: NamedUsageWindow[] = []
  for (const item of Array.isArray(o.limits) ? o.limits : []) {
    const r = row(rec(item)?.detail)
    if (!r || !(r.limit > 0)) continue
    const w = windowOf(rec(item)?.window)
    if (w?.minutes === 300 && !out.window5h) { out.window5h = r; continue }
    if (w?.minutes === 10080 && !out.weekly) { out.weekly = r; continue }
    windows.push({ key: `limit-${windows.length}`, name: w?.name ?? '限额', ...r })
  }
  if (windows.length) out.windows = windows
  const wallet = rec(rec(o.boosterWallet)?.balance)
  if (wallet?.type === 'BOOSTER') {
    // 加油包金额是定点数(/1e6 = 分?kimi 自己除 FIXED_POINT_CENTS);这里只显示剩余比例
    const total = int(wallet.amount), left = int(wallet.amountLeft)
    if (total && total > 0 && left !== undefined) out.credits = { pct: Math.min(100, ((total - left) / total) * 100) }
  }
  if (!out.window5h && !out.weekly && !out.windows && !out.credits) throw new Error('Kimi 没有返回额度')
  return out
}

export async function fetchKimiUsage(http: HttpClient, cred?: string, deps?: Deps): Promise<StatusbarUsage> {
  const token = cred?.trim() || readKimiToken(deps)
  const base = (deps?.env ?? process.env).KIMI_CODE_BASE_URL?.replace(/\/+$/, '') || 'https://api.kimi.com/coding/v1'
  const raw = await http.getJson(`${base}/usages`, { authorization: `Bearer ${token}`, accept: 'application/json' })
  return normalizeKimi(raw)
}
