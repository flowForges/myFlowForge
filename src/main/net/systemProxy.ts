/**
 * 「跟随系统」的代理。
 *
 * ★★2026-12-22 用户:「有些用户公司有自己的代理软件,跟开源的不一样,但是一样能代理出去,我们就设置不了」。
 *  这些软件(以及 PAC 自动配置)都会写进**系统代理**。桌面端由 Electron 问系统拿(`session.resolveProxy`,
 *  它会跑 PAC);daemon 没有 Electron,退回环境变量 HTTPS_PROXY / ALL_PROXY。
 *
 * 设置里的取值:
 *   '' 或 'system' → 跟随系统(默认)
 *   'direct'       → 不走代理
 *   其它           → 用户指定的地址
 * ★调用点都是同步读设置的(buildAgentEnv 等),所以这里缓存最近一次探测结果,后台定时刷新。
 */
export const PROXY_SYSTEM = 'system'
export const PROXY_DIRECT = 'direct'

export type ProxyResolver = (url: string) => Promise<string>

let resolver: ProxyResolver | null = null
let cached = ''
let timer: ReturnType<typeof setInterval> | null = null
const PROBE_URL = 'https://api.anthropic.com'

/** Electron 那一行 `PROXY a:1; SOCKS5 b:2; DIRECT` → 取第一个能用的,转成 URL。 */
export function pacToUrl(pac: string): string {
  for (const part of pac.split(';').map((s) => s.trim()).filter(Boolean)) {
    const [kind, hostPort] = part.split(/\s+/, 2)
    if (!hostPort) continue
    const k = kind.toUpperCase()
    if (k === 'PROXY' || k === 'HTTP') return `http://${hostPort}`
    if (k === 'HTTPS') return `https://${hostPort}`
    if (k === 'SOCKS' || k === 'SOCKS5') return `socks5://${hostPort}`
    if (k === 'SOCKS4') return `socks4://${hostPort}`
  }
  return ''
}

function fromEnv(): string {
  const e = process.env
  return (e.HTTPS_PROXY || e.https_proxy || e.ALL_PROXY || e.all_proxy || e.HTTP_PROXY || e.http_proxy || '').trim()
}

export async function refreshSystemProxy(): Promise<string> {
  if (!resolver) { cached = fromEnv(); return cached }
  try { cached = pacToUrl(await resolver(PROBE_URL)) } catch { /* 保留上次的 */ }
  return cached
}

/** 桌面端启动时装上 Electron 的解析器。每分钟刷一次 —— 用户在系统里切了代理,不用重启 app。 */
export function installSystemProxyResolver(r: ProxyResolver, everyMs = 60_000): void {
  resolver = r
  void refreshSystemProxy()
  if (timer) clearInterval(timer)
  timer = setInterval(() => { void refreshSystemProxy() }, everyMs)
  timer.unref?.()
}

/** 现在系统代理是什么(可能是 '',表示系统里没配)。 */
export function systemProxyNow(): string {
  return resolver ? cached : fromEnv()
}

/** 设置里的值 → 实际要用的代理地址('' = 直连)。 */
export function effectiveProxy(setting: string | undefined): string {
  const v = (setting ?? '').trim()
  if (v === '' || v === PROXY_SYSTEM) return systemProxyNow()
  if (v === PROXY_DIRECT) return ''
  return v
}
