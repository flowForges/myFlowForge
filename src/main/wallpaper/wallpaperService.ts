import { wallpaperBlocklist } from './wallpaperBlocklist'
import { WALLPAPER_CATALOG_URL, type WallpaperCatalog, type WallpaperItem } from '../../shared/wallpaper'
import { storeBackgroundFromBytes, backgroundImageUrl } from '../appearance/backgroundStore'
import type { PreviewCache } from '../appearance/previewCache'

// Built-in wallpapers. Unlike NSFW content there is no activation code and no Worker — we fetch the public
// catalog + images straight from jsDelivr. The injected fetch is proxy-aware in prod and faked in tests,
// and is structurally identical to NsfwFetch so both can share the same makeProxyFetch instance.
export type WallpaperFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
  arrayBuffer(): Promise<ArrayBuffer>
  headers: { get(name: string): string | null }
}>

const CT_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/gif': 'gif', 'image/jpeg': 'jpg' }

// A catalog entry is only usable if it carries the id/name/url the gallery + installer need. `thumb` is
// optional — if a (possibly stale/cached) catalog lacks it, the preview falls back to the full-res url.
function validItem(w: unknown): w is WallpaperItem {
  const o = w as Partial<WallpaperItem>
  return !!o && typeof o.id === 'string' && typeof o.url === 'string' && typeof o.name === 'string'
}

/**
 * 目录(catalog.json)的内存缓存。★壁纸库每打开一次就重新拉一遍目录 + 下架名单 —— 目录钉在 tag 上,
 *  一个版本内**根本不会变**,所以缓存住,这个进程里只拉一次。失败不缓存(下次还要再试)。
 */
let catalogCache: { at: number; value: WallpaperCatalog } | null = null
const CATALOG_TTL_MS = 6 * 60 * 60 * 1000
/** 只给测试用。 */
export function _resetWallpaperCatalogCache(): void { catalogCache = null }

export async function wallpaperCatalog(fetchImpl: WallpaperFetch, opts?: { force?: boolean }): Promise<WallpaperCatalog | { error: string }> {
  if (!opts?.force && catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) return catalogCache.value
  try {
    const res = await fetchImpl(WALLPAPER_CATALOG_URL)
    if (!res.ok) return { error: `获取壁纸目录失败(${res.status})` }
    const c = (await res.json()) as Partial<WallpaperCatalog>
    // 下架名单 = 编译进包的基础名单 ∪ 远程名单(见 wallpaperBlocklist)。远程那份让「某张图有版权问题」
    // 能立刻对所有历史版本生效,不必等发版 —— 而目录本身仍然钉在 tag 上(每批壁纸打新 tag)。
    const blocked = await wallpaperBlocklist(fetchImpl)
    const wallpapers = Array.isArray(c.wallpapers)
      ? c.wallpapers.filter(validItem).filter((w) => !blocked.has(w.id))
      : []
    const value = { wallpapers }
    catalogCache = { at: Date.now(), value }
    return value
  } catch { return { error: '无法连接壁纸服务' } }
}

async function fetchImage(url: string, fetchImpl: WallpaperFetch): Promise<{ buf: Buffer; ext: string } | { error: string }> {
  try {
    const res = await fetchImpl(url)
    if (!res.ok) return { error: `下载失败(${res.status})` }
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim()
    return { buf: Buffer.from(await res.arrayBuffer()), ext: CT_EXT[ct] || 'jpg' }
  } catch { return { error: '下载失败' } }
}

// Download the small thumbnail for on-screen preview and cache it on disk → forge-bg:// URL. Content-
// addressed, so applying the same thumbnail (or the full image, if identical bytes) reuses the file.
export async function wallpaperPreview(item: WallpaperItem, fetchImpl: WallpaperFetch, cache?: PreviewCache): Promise<{ url: string } | { error: string }> {
  // Prefer the catalog's thumb. If it's missing (e.g. a stale-cached catalog.json), derive the thumb path
  // from the full url by convention (…/bg/<id>.<ext> → …/thumb/<id>.<ext>); the thumb files are served
  // fresh even when catalog.json is cached. Falls back to the full url if neither yields a thumb.
  const derived = item.url.includes('/bg/') ? item.url.replace('/bg/', '/thumb/') : ''
  const src = item.thumb || derived || item.url
  // Cache key is the thumb URL (public, no secret). A hit returns the already-downloaded file → no refetch.
  const cached = cache?.lookup(src)
  if (cached) return { url: backgroundImageUrl(cached) }
  const r = await fetchImage(src, fetchImpl)
  if ('error' in r) return r
  const stored = storeBackgroundFromBytes(r.buf, r.ext)
  if ('error' in stored) return stored
  cache?.record(src, stored.rel)
  return { url: backgroundImageUrl(stored.rel) }
}

/**
 * 下载整图、存进 ~/.myFlowForge/backgrounds,拿到一个 forge-bg:// 地址。
 *
 * ★★走和缩略图同一份磁盘缓存(键 = 整图 URL):同一张壁纸**只下载一次**,之后再选它、
 *  自动切换再轮到它,都是零网络。用户原话:「可以直接点击缓存到本地,这样就可以不用一直去拉」。
 *  (缓存里的文件被清理掉时 lookup 自己会发现并返回 null,于是重新下。)
 */
export async function wallpaperInstall(item: WallpaperItem, fetchImpl: WallpaperFetch, cache?: PreviewCache): Promise<{ url: string } | { error: string }> {
  const cached = cache?.lookup(item.url)
  if (cached) return { url: backgroundImageUrl(cached) }
  const r = await fetchImage(item.url, fetchImpl)
  if ('error' in r) return r
  const stored = storeBackgroundFromBytes(r.buf, r.ext)
  if ('error' in stored) return stored
  cache?.record(item.url, stored.rel)
  return { url: backgroundImageUrl(stored.rel) }
}
