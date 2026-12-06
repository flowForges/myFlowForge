import { bingUrl, parseBing, parseWallhaven, wallhavenUrl, type OnlineQuery, type OnlineWallpaper } from '../../shared/onlineWallpaper'
import { storeBackgroundFromBytes, backgroundImageUrl } from '../appearance/backgroundStore'
import type { PreviewCache } from '../appearance/previewCache'
import type { WallpaperFetch } from './wallpaperService'

/**
 * 在线壁纸(wallhaven / Bing 每日一图)。两家都**不要密钥**,见 shared/onlineWallpaper.ts 顶部的取舍。
 *
 * ★只在用户打开那一页时才发请求。缩略图和整图都走和内置壁纸同一个磁盘缓存 —— 同一张只下载一次。
 */
const CT_EXT: Record<string, string> = { 'image/webp': 'webp', 'image/png': 'png', 'image/gif': 'gif', 'image/jpeg': 'jpg' }

export async function onlineWallpaperList(q: OnlineQuery, fetchImpl: WallpaperFetch): Promise<{ items: OnlineWallpaper[] } | { error: string }> {
  const url = q.source === 'bing' ? bingUrl(8) : wallhavenUrl(q)
  try {
    const res = await fetchImpl(url)
    // 429 = 打得太快(wallhaven 每分钟 45 次)。说清楚是「太快了」,别只甩一个数字。
    if (res.status === 429) return { error: '请求太频繁,稍等一下再试' }
    if (!res.ok) return { error: `获取在线壁纸失败(${res.status})` }
    const body = await res.json()
    return { items: q.source === 'bing' ? parseBing(body) : parseWallhaven(body) }
  } catch { return { error: '连不上在线壁纸服务' } }
}

async function fetchTo(url: string, fetchImpl: WallpaperFetch, cache?: PreviewCache): Promise<{ url: string } | { error: string }> {
  const hit = cache?.lookup(url)
  if (hit) return { url: backgroundImageUrl(hit) }
  try {
    const res = await fetchImpl(url)
    if (!res.ok) return { error: `下载失败(${res.status})` }
    const ct = (res.headers.get('content-type') || '').split(';')[0].trim()
    const stored = storeBackgroundFromBytes(Buffer.from(await res.arrayBuffer()), CT_EXT[ct] || 'jpg')
    if ('error' in stored) return stored
    cache?.record(url, stored.rel)
    return { url: backgroundImageUrl(stored.rel) }
  } catch { return { error: '下载失败' } }
}

/** 画廊里的小图。 */
export const onlineWallpaperPreview = (item: OnlineWallpaper, fetchImpl: WallpaperFetch, cache?: PreviewCache) =>
  fetchTo(item.thumb, fetchImpl, cache)

/** 应用这一张:下整图、落盘、给回 forge-bg:// 地址。 */
export const onlineWallpaperInstall = (item: OnlineWallpaper, fetchImpl: WallpaperFetch, cache?: PreviewCache) =>
  fetchTo(item.url, fetchImpl, cache)
