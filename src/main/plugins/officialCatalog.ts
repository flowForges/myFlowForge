import type { CatalogEntry } from '@shared/plugins'
import type { InstalledPlugin } from './pluginSchema'
import { PluginsFileSchema } from './pluginSchema'
import { readPlugins } from './pluginStore'
import { readJson, writeJson } from '../config/store'
import { pluginsFile } from '../config/paths'
import { PET_MARKET_PLUGIN_ID } from '@shared/codexPetMarket'
import { pluginBlocklist, type BlocklistFetch } from './blocklist'
import { readFileSync, writeFileSync } from 'node:fs'

interface OfficialDef { provider: string; name: string; description: string }

export const OFFICIAL_PROVIDERS: OfficialDef[] = [
  { provider: 'codex',  name: 'Codex 额度 · 官方',  description: '读取本机 Codex 登录态，显示真实 5 小时 / 每周额度与重置时间。' },
  { provider: 'claude', name: 'Claude 额度 · 官方', description: '读取本机 Claude 登录态（macOS 走钥匙串，首次需授权；Windows / Linux 读 .credentials.json），显示真实额度。' },
  { provider: 'gemini', name: 'Gemini 额度 · 官方', description: '读取 Gemini CLI 登录态，显示配额剩余与重置时间。' },
  { provider: 'cursor', name: 'Cursor 额度 · 官方', description: '读取本机 Cursor 登录态，显示套餐用量与账单周期。' },
  { provider: 'qoder',  name: 'Qoder 额度 · 官方',  description: '通过本机 qodercli 的登录查询积分用量；没装 qodercli 可粘贴个人访问令牌。' },
  { provider: 'copilot', name: 'Copilot 额度 · 官方', description: '读取 Copilot CLI / gh 的登录，显示每月高级请求剩余。' },
  { provider: 'kimi',   name: 'Kimi 额度 · 官方',   description: '读取 Kimi Code 的登录，显示 5 小时 / 每周额度。' },
  { provider: 'reasonix', name: 'DeepSeek 余额 · Reasonix', description: '用 Reasonix 配置的 DeepSeek API key 查询账户余额。' },
  { provider: 'deepseek', name: 'DeepSeek 余额 · dsh', description: '用 dsh 配置的 DeepSeek API key 查询账户余额。' },
]

// 「功能」官方插件(非 statusbar-usage provider):启用后解锁一块 App 内功能。目前只有 codex 宠物市场——
// 装/启用它 → 设置里出现「宠物市场」页(App 据 plugins 里它是否 enabled 决定,见 PET_MARKET_PLUGIN_ID)。
interface OfficialFeatureDef { id: string; name: string; description: string; type: string; icon: string }
export const OFFICIAL_FEATURES: OfficialFeatureDef[] = [
  {
    id: PET_MARKET_PLUGIN_ID, name: 'codex 宠物市场', type: 'pet-market', icon: 'gauge',
    description: '浏览并一键安装 codex-pets.net 社区宠物(第三方来源,已标注作者)。启用后在设置里出现「宠物市场」页。',
  },
]

const idFor = (provider: string) => `forge-official-${provider}-usage`

// 插件广场目录。传入 fetchImpl(走用户代理的注入 fetch)时,会先拉一次远程「下架名单」,把被下架且用户「尚未
// 安装」的插件从广场里隐藏 —— 已安装的仍保留(既能看到状态也能管理),完全不影响其运行。不传 fetchImpl(或
// Worker 未配置)时不做任何过滤,行为与从前一致。fail-open:拉名单失败就照常显示全部(见 blocklist.ts)。
export async function listCatalog(fetchImpl?: BlocklistFetch): Promise<CatalogEntry[]> {
  const installed = new Set(readPlugins().map(p => p.id))
  const providers: CatalogEntry[] = OFFICIAL_PROVIDERS.map(d => ({
    id: idFor(d.provider),
    name: d.name,
    description: d.description,
    icon: 'gauge',
    type: 'statusbar-usage',
    provider: d.provider,
    installed: installed.has(idFor(d.provider)),
    available: true,
  }))
  const features: CatalogEntry[] = OFFICIAL_FEATURES.map(f => ({
    id: f.id, name: f.name, description: f.description, icon: f.icon, type: f.type,
    installed: installed.has(f.id), available: true,
  }))
  const all = [...providers, ...features]
  if (!fetchImpl) return all
  const blocked = await pluginBlocklist(fetchImpl)
  // 已安装的即使被下架也保留;只把「未安装 + 被下架」的隐藏 → 新用户看不到、装不了,老用户不受影响。
  return all.filter(e => e.installed || !blocked.has(e.id))
}

export function installOfficial(id: string): { ok: true } | { ok: false; error: string } {
  const feature = OFFICIAL_FEATURES.find(f => f.id === id)
  const provider = OFFICIAL_PROVIDERS.find(d => idFor(d.provider) === id)
  if (!feature && !provider) return { ok: false, error: '未知官方插件: ' + id }
  const existing = readPlugins()
  const prior = existing.find(p => p.id === id)
  const plugin: InstalledPlugin = feature
    ? { id, dir: '', type: feature.type, name: feature.name, entry: 'native', refreshSec: 300, enabled: prior?.enabled ?? true, native: true }
    : { id, dir: '', type: 'statusbar-usage', provider: provider!.provider, name: provider!.name, entry: 'native', refreshSec: 300, enabled: prior?.enabled ?? true, native: true }
  const updated = prior ? existing.map(p => (p.id === id ? plugin : p)) : [...existing, plugin]
  writeJson(pluginsFile(), PluginsFileSchema.parse({ plugins: updated }))
  return { ok: true }
}

/**
 * ★★额度显示原来要先去「能力扩展 → 插件」里装官方「额度」插件 —— 用户根本不知道,于是状态栏一直没有额度
 *  (2026-12-23:「在哪显示?点击没显示」)。现在第一次启动时,本机装了哪个 CLI 就替它装上对应的额度插件。
 * ★每个 provider 只自动装**一次**(记在 usage-autoinstall.json):用户之后卸掉了,不会再被装回来。
 */
export function autoInstallUsagePlugins(installedProviders: readonly string[], markerFile: string): string[] {
  let done: string[] = []
  try { done = JSON.parse(readFileSync(markerFile, 'utf8')) as string[] } catch { /* 第一次 */ }
  const have = new Set(readPlugins().map(p => p.id))
  const added: string[] = []
  for (const d of OFFICIAL_PROVIDERS) {
    if (done.includes(d.provider) || !installedProviders.includes(d.provider)) continue
    done.push(d.provider)
    if (have.has(idFor(d.provider))) continue
    if (installOfficial(idFor(d.provider)).ok) added.push(d.provider)
  }
  try { writeFileSync(markerFile, JSON.stringify(done)) } catch { /* 写不了下次再试 */ }
  return added
}
