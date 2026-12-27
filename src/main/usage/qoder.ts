import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import type { HttpClient, NamedUsageWindow, StatusbarUsage } from './types'
import { lookupBin } from '../agents/lookupBin'
import { buildAgentEnv } from '../agents/env'

/**
 * Qoder 额度。
 *
 * ★qodercli 的登录态存在 ~/.qoder/.auth/user,用它内置 WASM 里的密钥加密 —— 我们解不开,也不该去解。
 *  但 qodercli 的无头模式(stream-json)认一条控制请求 `get_usage_info`:它用**自己的**登录去调
 *  `/api/v2/quota/usage`,把结果原样(已规整成驼峰)回给我们。国内版 / 国际版它自己会选对域名。
 *  (2026-12-23 从 qodercli 1.0.29 里读出来的:HeadlessSession 的 control_request 分支。)
 * ★没装 qodercli 的:贴一个个人访问令牌(PAT)。换成登录令牌再查,和 qodercli `login --pat` 走的同一条路。
 */

const REQ_ID = 'forge-usage'
// 启动本身就要好几秒(登录态、模型列表都联网取),代理慢的时候 25 秒不够
const TIMEOUT_MS = 60_000

type Quota = { total?: number; used?: number; remaining?: number; percentage?: number; cap?: number; unit?: string }

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return undefined
}
function rec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}
function pick(o: Record<string, unknown>, keys: string[]): unknown {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]
  return undefined
}
function quota(v: unknown): Quota | undefined {
  const o = rec(v)
  if (!o) return undefined
  return {
    total: num(o.total), used: num(o.used), remaining: num(o.remaining), percentage: num(o.percentage),
    cap: num(o.cap), unit: typeof o.unit === 'string' ? o.unit : undefined,
  }
}
function toMs(v: unknown): number | undefined {
  const n = num(v)
  if (n === undefined || n <= 0) {
    if (typeof v === 'string') { const t = Date.parse(v); return Number.isNaN(t) ? undefined : t }
    return undefined
  }
  return n > 1e12 ? n : n * 1000
}

function win(key: string, name: string, q: Quota | undefined, resetAt?: number): NamedUsageWindow | undefined {
  if (!q) return undefined
  const limit = q.total ?? q.cap
  let used = q.used
  if (used === undefined && limit !== undefined && q.remaining !== undefined) used = limit - q.remaining
  if (limit !== undefined && limit > 0 && used !== undefined) return { key, name, used, limit, ...(resetAt ? { resetAt } : {}) }
  // 只有百分比:percentage 可能是 0..1 也可能是 0..100
  if (q.percentage !== undefined) {
    const pct = q.percentage <= 1 ? q.percentage * 100 : q.percentage
    return { key, name, used: Math.round(pct), limit: 100, ...(resetAt ? { resetAt } : {}) }
  }
  return undefined
}

/** qodercli 规整过的(驼峰)和接口原样的(下划线)都认。 */
export function normalizeQoder(raw: unknown): StatusbarUsage {
  const o = rec(raw)
  if (!o) throw new Error('Qoder 没有返回额度')
  const resetAt = toMs(pick(o, ['expiresAt', 'expires_at']))
  const windows = [
    win('quota', '套餐积分', quota(pick(o, ['userQuota', 'user_quota'])), resetAt),
    win('addon', '加量包', quota(pick(o, ['addOnQuota', 'add_on_quota']))),
    win('org', '团队额度', quota(pick(o, ['orgResourcePackage', 'org_resource_package', 'sharedQuota', 'shared_quota']))),
  ].filter((w): w is NamedUsageWindow => !!w && w.limit > 0)
  if (!windows.length) {
    const total = num(pick(o, ['totalUsagePercentage', 'total_usage_percentage']))
    if (total !== undefined) windows.push({ key: 'total', name: '积分', used: Math.round(total <= 1 ? total * 100 : total), limit: 100, ...(resetAt ? { resetAt } : {}) })
  }
  if (!windows.length) throw new Error('Qoder 没有返回额度')
  return { windows, label: 'Qoder' }
}

export type QoderRunner = (bin: string, proxy: string) => Promise<unknown>

/**
 * 起一个无头 qodercli,发一条 get_usage_info,拿到回执就收掉进程。
 * ★proxy 必须是 app 里设的那个:buildAgentEnv 对空代理会把继承来的代理变量也删掉(强制直连),要走代理的网络就会一直等到超时。
 */
export const runQoderCli: QoderRunner = (bin, proxy) => new Promise((resolve, reject) => {
  const child = spawn(bin, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json'], {
    cwd: tmpdir(), env: buildAgentEnv({ proxy }), stdio: ['pipe', 'pipe', 'ignore'],
  })
  let buf = ''
  let done = false
  const finish = (err: Error | null, v?: unknown) => {
    if (done) return
    done = true
    clearTimeout(timer)
    try { child.stdin.end() } catch { /* 已关 */ }
    try { child.kill() } catch { /* 已退 */ }
    if (err) reject(err); else resolve(v)
  }
  const timer = setTimeout(() => finish(new Error('Qoder 查询超时:检查 设置→终端代理 后点刷新')), TIMEOUT_MS)
  child.on('error', () => finish(new Error('启动 qodercli 失败')))
  child.on('exit', () => finish(new Error('Qoder 没有返回额度')))
  child.stdout.on('data', (d: Buffer) => {
    buf += d.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      let m: Record<string, unknown>
      try { m = JSON.parse(line) as Record<string, unknown> } catch { continue }
      if (m.type === 'control_response') {
        const r = rec(m.response)
        if (r?.request_id !== REQ_ID) continue
        if (r.subtype === 'success') {
          const u = rec(r.response)?.usage
          if (u) finish(null, u); else finish(new Error('Qoder 没有返回额度(可能未登录)'))
        } else finish(new Error(typeof r.error === 'string' ? `Qoder:${r.error}` : 'Qoder 查询失败'))
      } else if (m.type === 'result' && m.is_error) {
        const text = typeof m.result === 'string' ? m.result : ''
        finish(new Error(/log ?in/i.test(text) ? 'Qoder 未登录:在终端运行 qodercli login' : 'Qoder 查询失败'))
      }
    }
  })
  child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: REQ_ID, request: { subtype: 'get_usage_info' } })}\n`)
})

const OPENAPI = ['https://openapi.qoder.sh', 'https://openapi.qoder.com.cn']

const BAD_PAT = 'Qoder 令牌无效或已过期:在「凭据」里换一个,或清空后改用 qodercli 登录'

/**
 * PAT → 登录令牌 → 额度。国际版、国内版各试一次。
 * ★令牌不对时 Qoder 回的是 400(不是 401),另一个站点的令牌也一样是 400:两个站点都不认才算令牌无效。
 *   其中一个是网络 / 5xx 之类的,就报那一个 —— 令牌可能正是那边的,不能说它无效。
 */
async function fetchWithPat(http: HttpClient, pat: string): Promise<unknown> {
  let other: unknown
  for (const base of OPENAPI) {
    let token: unknown
    try {
      const ex = rec(await http.postJson(`${base}/api/v1/jobToken/exchange`, { accept: 'application/json' }, { personal_token: pat }))
      const data = rec(ex?.data) ?? ex
      token = data ? pick(data, ['token', 'device_token', 'access_token']) : undefined
    } catch (e) {
      if (!/HTTP 40[0134]/.test(e instanceof Error ? e.message : '')) other ??= e
      continue
    }
    if (typeof token !== 'string' || !token) continue
    // 换到了就是这个站点的:查额度失败照实报,不再拿去试另一个站点
    const raw = rec(await http.getJson(`${base}/api/v2/quota/usage`, { accept: 'application/json', authorization: `Bearer ${token}` }))
    return rec(raw?.data) ?? raw
  }
  throw other instanceof Error ? other : new Error(BAD_PAT)
}

export async function fetchQoderUsage(
  http: HttpClient,
  cred?: string,
  deps: { findBin?: () => Promise<string | null>; run?: QoderRunner; proxy?: string } = {},
): Promise<StatusbarUsage> {
  if (cred?.trim()) return normalizeQoder(await fetchWithPat(http, cred.trim()))
  const findBin = deps.findBin ?? (() => lookupBin('qodercli', buildAgentEnv({ proxy: '' })))
  const bin = await findBin()
  if (!bin) throw new Error('没找到 qodercli:装上并登录后自动显示,或在「凭据」里粘贴 Qoder 个人访问令牌')
  return normalizeQoder(await (deps.run ?? runQoderCli)(bin, deps.proxy ?? ''))
}
