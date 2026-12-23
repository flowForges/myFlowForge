import { join } from 'node:path'
import { homedir } from 'node:os'
import { existsSync, readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import type { HttpClient, NamedUsageWindow, StatusbarUsage } from './types'

/**
 * Cursor 额度。
 * ★登录令牌在 Cursor 桌面版的 state.vscdb(sqlite)里,key = cursorAuth/accessToken。以前没有 sqlite 一直读不到;
 *  Electron 42 自带 node:sqlite(Node 24),只读打开即可,不碰 Cursor 自己的写。
 * ★cursor.com 的接口认 cookie `WorkosCursorSessionToken = <userId>%3A%3A<accessToken>`,userId 是令牌(JWT)里
 *  sub 的 `|` 后半截。
 */

export function cursorDbPath(home = homedir(), platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Cursor', 'User', 'globalStorage', 'state.vscdb')
  if (platform === 'linux') return join(home, '.config', 'Cursor', 'User', 'globalStorage', 'state.vscdb')
  return join(home, 'Library', 'Application Support', 'Cursor', 'User', 'globalStorage', 'state.vscdb')
}

/** 只读打开 sqlite,取一个 key。读不到返回空串。 */
export function sqliteValue(dbPath: string, key: string): string {
  if (!existsSync(dbPath)) return ''
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite')
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get(key) as { value?: unknown } | undefined
    const v = row?.value
    return typeof v === 'string' ? v : v instanceof Uint8Array ? Buffer.from(v).toString('utf8') : ''
  } finally { db.close() }
}

interface TokenDeps {
  runSqlite?: (dbPath: string) => string
  home?: string
  readFile?: (p: string) => string
  /** macOS 钥匙串(cursor-agent 把令牌存在 cursor-access-token 里) */
  keychain?: () => string
  platform?: NodeJS.Platform
}

/** cursor-agent(命令行版)的 auth.json:mac ~/.cursor,Linux ~/.config/cursor,Windows %APPDATA%/Cursor */
export function cursorCliAuthPath(home = homedir(), platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') return join(process.env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Cursor', 'auth.json')
  if (platform === 'darwin') return join(home, '.cursor', 'auth.json')
  return join(process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'cursor', 'auth.json')
}

/** 桌面版 state.vscdb → 命令行版 auth.json → macOS 钥匙串 */
export function readCursorToken(deps: TokenDeps = {}): string {
  const platform = deps.platform ?? process.platform
  const clean = (t: string) => t.trim().replace(/^"|"$/g, '')
  try {
    const t = clean((deps.runSqlite ?? ((p) => sqliteValue(p, 'cursorAuth/accessToken')))(cursorDbPath(deps.home, platform)))
    if (t) return t
  } catch { /* 下一个 */ }
  try {
    const j = JSON.parse((deps.readFile ?? ((p) => readFileSync(p, 'utf8')))(cursorCliAuthPath(deps.home, platform))) as { accessToken?: string }
    if (j.accessToken?.trim()) return j.accessToken.trim()
  } catch { /* 下一个 */ }
  if (platform === 'darwin') {
    try {
      const t = clean((deps.keychain ?? (() => execFileSync('security', ['find-generic-password', '-s', 'cursor-access-token', '-w'], { timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] }).toString()))())
      if (t) return t
    } catch { /* 没有 */ }
  }
  throw new Error('Cursor 未登录')
}

/** JWT 的 sub → userId(`auth0|user_xxx` 取 `|` 后面) */
export function cursorUserId(jwt: string): string {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1] ?? '', 'base64url').toString('utf8')) as { sub?: string }
    const sub = payload.sub ?? ''
    return sub.includes('|') ? sub.split('|').pop() ?? '' : sub
  } catch { return '' }
}

export function cursorCookie(tokenOrCookie: string): string {
  const t = tokenOrCookie.trim()
  if (t.includes('%3A%3A') || t.includes('::')) return t // 用户贴的就是整段 cookie 值
  const uid = cursorUserId(t)
  return uid ? `${uid}%3A%3A${t}` : t
}

function num(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
function rec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined
}

/** cursor.com/api/usage-summary:individualUsage.plan(套餐,美分)+ onDemand(按量,美分),账单周期 billingCycleEnd。 */
export function normalizeCursor(raw: unknown, _nowMs?: number): StatusbarUsage {
  const o = rec(raw) ?? {}
  const end = typeof o.billingCycleEnd === 'string' ? Date.parse(o.billingCycleEnd) : NaN
  const resetAt = Number.isNaN(end) ? undefined : end
  const ind = rec(o.individualUsage) ?? {}
  const plan = rec(ind.plan)
  const windows: NamedUsageWindow[] = []
  if (plan) {
    const used = num(plan.used), limit = num(plan.limit)
    const pct = num(plan.totalPercentUsed) ?? num(plan.percentUsed)
    if (used !== undefined && limit !== undefined && limit > 0) windows.push({ key: 'plan', name: '套餐', used, limit, ...(resetAt ? { resetAt } : {}) })
    else if (pct !== undefined) windows.push({ key: 'plan', name: '套餐', used: Math.round(pct), limit: 100, ...(resetAt ? { resetAt } : {}) })
  }
  const od = rec(ind.onDemand)
  const odUsed = od ? num(od.used) : undefined
  const odLimit = od ? num(od.limit) : undefined
  const credits = od && od.enabled !== false && odUsed !== undefined
    ? { used: odUsed / 100, ...(odLimit ? { limit: odLimit / 100, pct: Math.min(100, (odUsed / odLimit) * 100) } : {}) }
    : undefined
  return { ...(windows.length ? { windows } : {}), ...(credits ? { credits } : {}), label: 'Cursor' }
}

export async function fetchCursorUsage(http: HttpClient, deps?: TokenDeps, cred?: string): Promise<StatusbarUsage> {
  // 贴的凭据(设置→插件→凭据)优先;否则读 Cursor 桌面版的登录
  const token = cred?.trim() || readCursorToken(deps)
  const raw = await http.getJson('https://cursor.com/api/usage-summary', {
    cookie: `WorkosCursorSessionToken=${cursorCookie(token)}`,
    accept: 'application/json',
    origin: 'https://cursor.com',
    referer: 'https://cursor.com/dashboard',
  })
  const u = normalizeCursor(raw)
  if (!u.windows && !u.credits) throw new Error('Cursor 没有返回用量')
  return u
}
