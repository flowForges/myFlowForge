import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { HttpClient, StatusbarUsage } from './types'

/**
 * DeepSeek 余额(Reasonix、dsh 都用 DeepSeek 的 API key):官方 `GET api.deepseek.com/user/balance`。
 * DeepSeek 按量计费,没有时间窗口,只有余额 —— 状态栏显示「¥12.30」而不是百分比。
 *
 * key:贴的凭据 → DEEPSEEK_API_KEY → ~/.reasonix 下的配置文件 → ~/.dsh/.credentials.yaml(找 sk- 开头那串)。
 */

const KEY_RE = /\b(sk-[A-Za-z0-9]{24,})\b/

type Deps = { home?: string; env?: NodeJS.ProcessEnv; readFile?: (p: string) => string; listDir?: (p: string) => string[] }

export function findDeepseekKey(deps: Deps = {}): string {
  const env = deps.env ?? process.env
  if (env.DEEPSEEK_API_KEY?.trim()) return env.DEEPSEEK_API_KEY.trim()
  const home = deps.home ?? homedir()
  const read = deps.readFile ?? ((p) => (statSync(p).size < 256_000 ? readFileSync(p, 'utf8') : ''))
  const list = deps.listDir ?? ((p) => readdirSync(p))
  const files: string[] = []
  for (const dir of [join(home, '.reasonix'), join(home, '.config', 'reasonix')]) {
    try { for (const f of list(dir)) if (/\.(json|ya?ml|toml|env)$|^\.?env$|credentials/i.test(f)) files.push(join(dir, f)) } catch { /* 没有 */ }
  }
  files.push(join(home, '.dsh', '.credentials.yaml'))
  for (const f of files) {
    try { const m = read(f).match(KEY_RE); if (m) return m[1] } catch { /* 读不了 */ }
  }
  throw new Error('没找到 DeepSeek API key:运行 reasonix setup,或在「凭据」里粘贴')
}

export function normalizeDeepseek(raw: unknown): StatusbarUsage {
  const infos = (raw as { balance_infos?: { currency?: string; total_balance?: string | number }[] } | null)?.balance_infos ?? []
  const pickInfo = infos.find((i) => i.currency === 'CNY') ?? infos[0]
  const balance = pickInfo ? Number(pickInfo.total_balance) : NaN
  if (!Number.isFinite(balance)) throw new Error('DeepSeek 没有返回余额')
  return { credits: { balance, currency: pickInfo?.currency ?? 'CNY' }, label: 'DeepSeek' }
}

export async function fetchDeepseekUsage(http: HttpClient, cred?: string, deps?: Deps): Promise<StatusbarUsage> {
  const key = cred?.trim() || findDeepseekKey(deps)
  const raw = await http.getJson('https://api.deepseek.com/user/balance', { authorization: `Bearer ${key}`, accept: 'application/json' })
  return normalizeDeepseek(raw)
}
