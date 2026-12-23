import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import type { HttpClient, NamedUsageWindow, StatusbarUsage, UsageCredits, UsageWindow } from './types'
import { normalizeWindow } from './normalize'

// 不是「模型」的 seven_day_* 字段(按客户端维度的限额),不当成按模型的周窗口展示。
const NON_MODEL_WEEKLY = new Set(['oauth_apps', 'cowork'])

function finite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

// 'opus' / 'claude-opus-4-5' / 'Fable' → 'Opus' / 'Opus' / 'Fable'
export function claudeModelName(raw: string): string {
  const seg = raw.trim().toLowerCase().replace(/^claude[-_ ]?/, '').split(/[-_ ]/)[0] ?? ''
  return seg ? seg[0]!.toUpperCase() + seg.slice(1) : raw
}

export function weeklyName(model: string): string {
  return `每周 · ${claudeModelName(model)}`
}

// utilization 换算成 0..100。frac=true 表示这一组数据是 0..1 的比例。
function scaleWindow(raw: unknown, frac: boolean): unknown {
  if (!frac || !raw || typeof raw !== 'object') return raw
  const o = raw as Record<string, unknown>
  const u = finite(o.utilization)
  return u === undefined ? raw : { ...o, utilization: u * 100 }
}

// limits[] 是新格式,刻度没有定论:整组都 ≤1 且有小数,才按 0..1 的比例读。
function looksFractional(items: Record<string, unknown>[]): boolean {
  const us = items.map(i => finite(i.utilization)).filter((u): u is number => u !== undefined)
  return us.length > 0 && us.every(u => u <= 1) && us.some(u => !Number.isInteger(u))
}

function pushWindow(out: NamedUsageWindow[], key: string, name: string, w: UsageWindow | undefined): void {
  if (!w || out.some(x => x.key === key)) return
  out.push({ key, name, ...w })
}

// extra_usage 的金额以美分计(monthly_limit / used_credits)。未开启或什么数都没有 → 不展示。
export function normalizeExtraUsage(raw: unknown): UsageCredits | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  if (o.is_enabled === false || o.enabled === false) return undefined
  const cents = (v: unknown): number | undefined => {
    const n = finite(v)
    return n === undefined ? undefined : n / 100
  }
  const used = cents(o.used_credits ?? o.used_cents)
  const limit = cents(o.monthly_limit ?? o.limit_cents)
  let pct = finite(o.utilization)
  if (pct !== undefined && pct <= 1 && !Number.isInteger(pct)) pct *= 100
  if (pct === undefined && used !== undefined && limit !== undefined && limit > 0) pct = (used / limit) * 100
  if (used === undefined && limit === undefined && pct === undefined) return undefined
  return {
    ...(used !== undefined ? { used } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(pct !== undefined ? { pct: Math.min(100, Math.max(0, pct)) } : {}),
  }
}

export function normalizeClaude(raw: unknown, nowMs: number): StatusbarUsage {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const window5h = normalizeWindow(o.five_hour, nowMs)
  const sevenDay = normalizeWindow(o.seven_day, nowMs)
  const weekly = sevenDay ?? normalizeWindow(o.seven_day_sonnet, nowMs)

  const windows: NamedUsageWindow[] = []
  for (const [k, v] of Object.entries(o)) {
    // seven_day_opus / seven_day_sonnet / seven_day_fable …
    let m = /^seven_day_([a-z0-9]+(?:_[a-z0-9]+)*)$/i.exec(k)
    if (m && !NON_MODEL_WEEKLY.has(m[1]!.toLowerCase())) {
      // 已经顶替了总周限额的那个(只有 seven_day_sonnet 没有 seven_day 时)不重复列出
      if (!sevenDay && k === 'seven_day_sonnet') continue
      pushWindow(windows, k, weeklyName(m[1]!), normalizeWindow(v, nowMs))
      continue
    }
    // fable_weekly 这类 <model>_weekly
    m = /^([a-z0-9]+)_weekly$/i.exec(k)
    if (m) pushWindow(windows, `seven_day_${m[1]!.toLowerCase()}`, weeklyName(m[1]!), normalizeWindow(v, nowMs))
  }

  // limits: [{ kind: 'weekly_scoped', model: 'fable', utilization, resets_at }, …]
  if (Array.isArray(o.limits)) {
    const items = o.limits.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    const frac = looksFractional(items)
    for (const it of items) {
      const kind = typeof it.kind === 'string' ? it.kind : typeof it.type === 'string' ? it.type : ''
      const model = typeof it.model === 'string' ? it.model : typeof it.model_name === 'string' ? it.model_name : ''
      if (kind !== 'weekly_scoped' || !model) continue
      const key = `seven_day_${claudeModelName(model).toLowerCase()}`
      pushWindow(windows, key, weeklyName(model), normalizeWindow(scaleWindow(it, frac), nowMs))
    }
  }

  const credits = normalizeExtraUsage(o.extra_usage)
  return {
    ...(window5h ? { window5h } : {}),
    ...(weekly ? { weekly } : {}),
    ...(windows.length ? { windows } : {}),
    ...(credits ? { credits } : {}),
    label: 'Claude',
  }
}

interface TokenDeps {
  runSecurity?: () => string
  readCredFile?: (path: string) => string
  platform?: string
  home?: string
  env?: NodeJS.ProcessEnv
}

/**
 * Claude Code's login token, read from wherever that platform keeps it.
 *
 * macOS      — the Keychain (`Claude Code-credentials`); first read prompts for authorisation.
 * Windows    — `%USERPROFILE%\.claude\.credentials.json`
 * Linux      — `~/.claude/.credentials.json` (mode 0600)
 *
 * Off macOS there is no Keychain, so Claude Code writes a plain file — with the SAME JSON payload
 * the Keychain entry holds, which is why one parser covers both. `CLAUDE_CONFIG_DIR` moves that
 * file, and it is honoured on exactly the platforms that use the file.
 *
 * Every failure collapses to 「Claude 未登录」on purpose: the raw value must never reach the UI or
 * the logs, since it IS the credential.
 */
export function readClaudeToken(deps: TokenDeps = {}): string {
  const platform = deps.platform ?? process.platform
  let raw: string
  try {
    raw = platform === 'darwin' ? readFromKeychain(deps) : readFromCredentialsFile(deps, platform)
  } catch {
    throw new Error('Claude 未登录')
  }
  let j: { claudeAiOauth?: { accessToken?: string } }
  try {
    j = JSON.parse(raw) as { claudeAiOauth?: { accessToken?: string } }
  } catch {
    throw new Error('Claude 未登录')
  }
  const token = j.claudeAiOauth?.accessToken
  if (!token) throw new Error('Claude 未登录')
  return token
}

function readFromKeychain(deps: TokenDeps): string {
  const run = deps.runSecurity ?? (() =>
    execFileSync('security', ['find-generic-password', '-s', 'Claude Code-credentials', '-w'], { encoding: 'utf8' }))
  return run()
}

function readFromCredentialsFile(deps: TokenDeps, platform: string): string {
  // Join with the TARGET platform's rules rather than the host's, so the path is right whichever
  // machine computes it — the same reason every other platform seam here takes `platform` explicitly.
  const path = platform === 'win32' ? win32 : posix
  const env = deps.env ?? process.env
  const dir = env.CLAUDE_CONFIG_DIR || path.join(deps.home ?? homedir(), '.claude')
  const read = deps.readCredFile ?? ((p: string) => readFileSync(p, 'utf8'))
  return read(path.join(dir, '.credentials.json'))
}

export async function fetchClaudeUsage(http: HttpClient, deps?: TokenDeps, cred?: string): Promise<StatusbarUsage> {
  // A user-pasted token (设置→插件→凭据) overrides the keychain auto-read.
  const token = cred?.trim() || readClaudeToken(deps)
  const raw = await http.getJson('https://api.anthropic.com/api/oauth/usage', {
    authorization: `Bearer ${token}`,
    'anthropic-beta': 'oauth-2025-04-20',
  })
  return normalizeClaude(raw, Date.now())
}
