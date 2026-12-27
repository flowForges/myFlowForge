import { effectiveProxy } from '../net/systemProxy'
import { providerProxy } from '../agents/providerConfig'
import type { InstalledPlugin } from '../plugins/pluginSchema'
import type { PluginRunResult } from '../plugins/pluginHost'
import type { HttpClient, StatusbarUsage } from './types'
import { makeHttp, UsageHttpError } from './http'
import { readSettings } from '../config/store'
import { fetchCodexUsage } from './codex'
import { fetchClaudeUsage } from './claude'
import { fetchGeminiUsage } from './gemini'
import { fetchCursorUsage } from './cursor'
import { fetchQoderUsage } from './qoder'
import { fetchCopilotUsage } from './copilot'
import { fetchKimiUsage } from './kimi'
import { fetchDeepseekUsage } from './deepseek'
import { mergeClaudeRateLimit, type ClaudeRateLimitInfo } from './claudeLive'
import { getPluginScheduler } from '../plugins/pluginSchedulerRef'
import type { PluginScheduler } from '../plugins/pluginScheduler'

export function isNativeUsage(p: InstalledPlugin): boolean {
  return p.type === 'statusbar-usage' && p.native === true
}

type Fetcher = (http: HttpClient, cred?: string) => Promise<StatusbarUsage>

export const DEFAULT_FETCHERS: Record<string, Fetcher> = {
  codex: (http, cred) => fetchCodexUsage(http, undefined, cred),
  claude: (http, cred) => fetchClaudeUsage(http, undefined, cred),
  gemini: (http, cred) => fetchGeminiUsage(http, undefined, cred),
  cursor: (http, cred) => fetchCursorUsage(http, undefined, cred),
  qoder: (http, cred) => fetchQoderUsage(http, cred, { proxy: providerProxy('qoder') }),
  copilot: (http, cred) => fetchCopilotUsage(http, cred),
  kimi: (http, cred) => fetchKimiUsage(http, cred),
  // Reasonix 和 dsh 都是 DeepSeek 的 key,显示的是同一个账户余额
  reasonix: (http, cred) => fetchDeepseekUsage(http, cred),
  deepseek: (http, cred) => fetchDeepseekUsage(http, cred),
}

// Strip token-shaped substrings from any error before it reaches the UI/logs.
function sanitize(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  return msg
    .replace(/Bearer\S*/gi, '***')
    .replace(/sk-[A-Za-z0-9_-]+/g, '***')
    .replace(/[A-Za-z0-9_-]{40,}/g, '***')
}

// Turn raw HTTP/network errors into actionable Chinese hints (after sanitizing tokens).
function friendly(msg: string): string {
  if (/HTTP 40[13]/.test(msg)) return '登录已过期或无权限，请在对应工具重新登录后刷新'
  if (/HTTP 429/.test(msg)) return '请求过于频繁（429），稍后再试'
  if (/HTTP 5\d\d/.test(msg)) return `服务暂时不可用（${msg.match(/HTTP 5\d\d/)?.[0] ?? '5xx'}），稍后再试`
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|aborted|timeout|UND_ERR|network/i.test(msg)) {
    return '网络无法连接：若需代理请在 设置→终端代理 填写后重试'
  }
  return msg
}

// ── Claude 实时额度 ─────────────────────────────────────────────────────────
// Claude 自己的流里会带 rate_limit_event(某一个窗口的最新用量)。合并进缓存快照后立刻广播;
// 10 分钟内收到过实时数据时,轮询直接复用缓存,不再打 HTTP。
export const CLAUDE_LIVE_FRESH_MS = 10 * 60_000
let claudeCache: StatusbarUsage | undefined
let claudeLiveAt = 0

export function resetClaudeLiveState(): void {
  claudeCache = undefined
  claudeLiveAt = 0
}

type LiveScheduler = Pick<PluginScheduler, 'snapshot' | 'pushResult'>

export function ingestClaudeRateLimit(
  info: ClaudeRateLimitInfo,
  deps?: { scheduler?: LiveScheduler | null; nowMs?: number },
): StatusbarUsage | undefined {
  const scheduler = deps && 'scheduler' in deps ? deps.scheduler : getPluginScheduler()
  const snap = scheduler?.snapshot()
  const plugin = snap?.plugins.find(p => isNativeUsage(p) && p.provider === 'claude' && p.enabled)
  const last = plugin ? snap?.results[plugin.id] : undefined
  const prev = last?.ok && last.type === 'statusbar-usage' ? (last.data as StatusbarUsage) : claudeCache
  const merged = mergeClaudeRateLimit(prev, info)
  if (!merged) return undefined
  claudeCache = merged
  claudeLiveAt = deps?.nowMs ?? Date.now()
  // 广播走调度器同一条路(results → CH.pluginsChanged),渲染层无需区分来源
  if (plugin && scheduler) scheduler.pushResult(plugin.id, 'statusbar-usage', merged)
  return merged
}

export async function runUsagePlugin(
  p: InstalledPlugin,
  deps?: { http?: HttpClient; fetchers?: Record<string, Fetcher>; nowMs?: number },
): Promise<PluginRunResult> {
  const now = deps?.nowMs ?? Date.now()
  if (p.provider === 'claude' && claudeCache && now - claudeLiveAt < CLAUDE_LIVE_FRESH_MS) {
    return { ok: true, type: 'statusbar-usage', data: claudeCache }
  }
  const fetchers = deps?.fetchers ?? DEFAULT_FETCHERS
  // Build the default client with the app's configured proxy so calls survive proxy-only networks.
  const http = deps?.http ?? makeHttp(fetch, 10_000, effectiveProxy(readSettings().agentProxy))
  const fetcher = p.provider ? fetchers[p.provider] : undefined
  if (!fetcher) return { ok: false, error: `不支持的 provider: ${p.provider ?? '?'}` }
  // A user-pasted credential overrides the provider's auto-read source.
  const cred = p.provider ? readSettings().pluginCreds?.[p.provider] : undefined
  try {
    const data = await fetcher(http, cred)
    if (p.provider === 'claude') claudeCache = data
    return { ok: true, type: 'statusbar-usage', data }
  } catch (e) {
    // Surface the server's own cooldown when it gave one (429/503) so the scheduler stops hammering.
    const retryAfterSec = e instanceof UsageHttpError ? e.retryAfterSec : undefined
    return { ok: false, error: friendly(sanitize(e)), ...(retryAfterSec !== undefined ? { retryAfterSec } : {}) }
  }
}

type RunFn = (p: InstalledPlugin) => Promise<PluginRunResult>

export function makeRun(deps: { runUsage?: RunFn; runHost: RunFn }): RunFn {
  const runUsage = deps.runUsage ?? ((p) => runUsagePlugin(p))
  return (p) => (isNativeUsage(p) ? runUsage(p) : deps.runHost(p))
}
