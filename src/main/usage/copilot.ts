import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HttpClient, NamedUsageWindow, StatusbarUsage } from './types'

/**
 * GitHub Copilot 额度:`GET api.github.com/copilot_internal/user` 的 quota_snapshots(VS Code 的 Copilot、
 * CodexBar 都读这个;非公开接口,字段以它为准,两种形状都认)。
 *
 * 令牌按顺序找:贴的凭据 → 环境变量 → ~/.copilot/config.json 里的明文 → macOS 钥匙串(copilot-cli)→ `gh auth token`。
 */

type Exec = (cmd: string, args: string[]) => Promise<string>
const exec: Exec = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 5000 }, (err, out) => resolve(err ? '' : String(out).trim()))
})

const TOKEN_RE = /\b(gh[oup]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/

export async function findCopilotToken(deps: { home?: string; env?: NodeJS.ProcessEnv; exec?: Exec; readFile?: (p: string) => string; platform?: NodeJS.Platform } = {}): Promise<string> {
  const env = deps.env ?? process.env
  for (const k of ['COPILOT_GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN']) if (env[k]?.trim()) return env[k]!.trim()
  const read = deps.readFile ?? ((p) => readFileSync(p, 'utf8'))
  try {
    const m = read(join(deps.home ?? homedir(), '.copilot', 'config.json')).match(TOKEN_RE)
    if (m) return m[1]
  } catch { /* 没有 */ }
  const run = deps.exec ?? exec
  if ((deps.platform ?? process.platform) === 'darwin') {
    const k = await run('security', ['find-generic-password', '-s', 'copilot-cli', '-w'])
    if (k) return k
  }
  const gh = await run('gh', ['auth', 'token'])
  if (gh) return gh
  throw new Error('Copilot 未登录:在终端运行 copilot 后 /login,或 gh auth login')
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return undefined
}
function rec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

const NAMES: Record<string, string> = { premium_interactions: '高级请求', chat: '对话', completions: '代码补全' }

export function normalizeCopilot(raw: unknown): StatusbarUsage {
  const o = rec(raw) ?? {}
  const resetRaw = o.quota_reset_date_utc ?? o.quota_reset_date ?? o.limited_user_reset_date
  const t = typeof resetRaw === 'string' ? Date.parse(resetRaw) : NaN
  const resetAt = Number.isNaN(t) ? undefined : t
  const windows: NamedUsageWindow[] = []
  let anyUnlimited = false
  const snaps = rec(o.quota_snapshots)
  if (snaps) {
    for (const key of ['premium_interactions', 'chat', 'completions']) {
      const s = rec(snaps[key])
      if (!s) continue
      if (s.unlimited === true) { anyUnlimited = true; continue }
      const ent = num(s.entitlement)
      // 这个套餐根本没有这一项(免费版的高级请求:entitlement 0、has_quota false)—— 不是「用完了」
      if (s.has_quota === false || ent === 0) continue
      const rem = num(s.remaining) ?? num(s.quota_remaining)
      const pctRem = num(s.percent_remaining)
      const own = num(s.quota_reset_at)
      const r = own && own > 0 ? (own > 1e12 ? own : own * 1000) : resetAt
      if (ent !== undefined && ent > 0 && rem !== undefined) windows.push({ key, name: NAMES[key], used: Math.max(0, ent - rem), limit: ent, ...(r ? { resetAt: r } : {}) })
      else if (pctRem !== undefined) windows.push({ key, name: NAMES[key], used: Math.round(100 - pctRem), limit: 100, ...(r ? { resetAt: r } : {}) })
    }
  }
  // 免费版:monthly_quotas(总数)+ limited_user_quotas(剩余)
  const monthly = rec(o.monthly_quotas), left = rec(o.limited_user_quotas)
  if (!windows.length && monthly && left) {
    for (const key of ['chat', 'completions']) {
      const total = num(monthly[key]), rem = num(left[key])
      if (total && rem !== undefined) windows.push({ key, name: NAMES[key], used: Math.max(0, total - rem), limit: total, ...(resetAt ? { resetAt } : {}) })
    }
  }
  if (!windows.length && anyUnlimited) return { credits: { unlimited: true }, label: 'Copilot' }
  if (!windows.length) throw new Error('Copilot 没有返回额度(可能没有订阅)')
  return { windows, label: 'Copilot' }
}

export async function fetchCopilotUsage(http: HttpClient, cred?: string, deps?: Parameters<typeof findCopilotToken>[0]): Promise<StatusbarUsage> {
  const token = cred?.trim() || await findCopilotToken(deps)
  const raw = await http.getJson('https://api.github.com/copilot_internal/user', {
    authorization: `token ${token}`,
    accept: 'application/json',
    'editor-version': 'vscode/1.99.0',
    'editor-plugin-version': 'copilot-chat/0.26.0',
    'user-agent': 'GitHubCopilotChat/0.26.0',
    'x-github-api-version': '2025-04-01',
  })
  return normalizeCopilot(raw)
}
