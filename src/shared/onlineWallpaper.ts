// 在线壁纸:除了我们自己那套内置壁纸库(shared/wallpaper.ts),再接两个**免费、不用注册**的来源。
//
// 为什么是这两个(2026-12 逐条核对过各家文档):
//  · wallhaven  搜索接口不要密钥、每分钟 45 次;没有密钥时它只返回普通级别(SFW)的内容 —— 正好。
//               原文:「NSFW wallpapers are blocked to guests.」我们也**只请求 SFW**,不给任何开关。
//  · Bing       每日一图,公开的 HPImageArchive 接口,不要密钥,最近 8 天。图质量稳定、尺寸正好是壁纸。
//  · Unsplash   要密钥。密钥只能打包进 app,人人可从安装包里挖出来,而且**所有用户共用一份额度**
//               (未审核 50 次/小时)—— 用的人一多就全都不能用。不接。
//  · Pexels     文档明确禁止:「You may not … making Pexels content available as a wallpaper app」。不接。
//
// ★隐私:只在用户打开「在线壁纸」那一页时才发请求;除了搜索词之外不带任何东西,不带任何用户标识。

export type OnlineSource = 'wallhaven' | 'bing'

export interface OnlineWallpaper {
  /** 来源内唯一;加上来源前缀后全局唯一(见 onlineId)。 */
  id: string
  source: OnlineSource
  /** 整图地址(应用时下载)。 */
  url: string
  /** 缩略图地址。 */
  thumb: string
  /** 一句话标题(Bing 有真标题;wallhaven 用分辨率顶上)。 */
  name: string
  /** 版权 / 作者。Bing 带原文,wallhaven 给原页地址。 */
  credit?: string
}

export type OnlineSort = 'latest' | 'toplist' | 'random'
export interface OnlineQuery {
  source: OnlineSource
  /** 搜索词。Bing 不支持搜索,忽略。 */
  q?: string
  sort?: OnlineSort
  /** 只要横屏 / 只要竖屏;不给 = 不限。 */
  ratio?: 'landscape' | 'portrait'
  page?: number
}

/** 全局唯一 id(存进 appearance.bgWallpaperId,用来在画廊里高亮当前这张)。 */
export const onlineId = (w: { source: OnlineSource; id: string }): string => `${w.source}:${w.id}`

const WALLHAVEN_API = 'https://wallhaven.cc/api/v1/search'
const BING_API = 'https://www.bing.com/HPImageArchive.aspx'

/**
 * 拼 wallhaven 的查询。
 * ★`purity=100` = 只要 SFW。没有密钥时它本来就只给 SFW,这里再钉一次 —— 以后万一加了密钥也不会漏。
 * ★`categories=111` = 常规 / 动漫 / 人物都要。
 */
export function wallhavenUrl(q: OnlineQuery): string {
  const p = new URLSearchParams({ purity: '100', categories: '111' })
  if (q.q?.trim()) p.set('q', q.q.trim())
  p.set('sorting', q.sort === 'toplist' ? 'toplist' : q.sort === 'random' ? 'random' : 'date_added')
  if (q.ratio === 'landscape') p.set('ratios', '16x9,16x10')
  else if (q.ratio === 'portrait') p.set('ratios', '9x16,10x16')
  if (q.page && q.page > 1) p.set('page', String(q.page))
  return `${WALLHAVEN_API}?${p.toString()}`
}

/** Bing 每日一图:最近 n 天(接口最多给 8 天)。mkt 跟界面语言走。 */
export function bingUrl(n = 8, mkt = 'zh-CN'): string {
  return `${BING_API}?format=js&idx=0&n=${Math.min(8, Math.max(1, n))}&mkt=${encodeURIComponent(mkt)}`
}

interface WallhavenRow { id?: unknown; path?: unknown; resolution?: unknown; short_url?: unknown; thumbs?: { small?: unknown; original?: unknown } }

export function parseWallhaven(body: unknown): OnlineWallpaper[] {
  const rows = (body as { data?: unknown })?.data
  if (!Array.isArray(rows)) return []
  const out: OnlineWallpaper[] = []
  for (const r of rows as WallhavenRow[]) {
    const id = typeof r?.id === 'string' ? r.id : ''
    const url = typeof r?.path === 'string' ? r.path : ''
    const thumb = typeof r?.thumbs?.small === 'string' ? r.thumbs.small : (typeof r?.thumbs?.original === 'string' ? r.thumbs.original : '')
    if (!id || !url || !thumb) continue
    out.push({
      id, source: 'wallhaven', url, thumb,
      name: typeof r.resolution === 'string' ? r.resolution : id,
      ...(typeof r.short_url === 'string' ? { credit: r.short_url } : {}),
    })
  }
  return out
}

interface BingRow { url?: unknown; urlbase?: unknown; title?: unknown; copyright?: unknown; enddate?: unknown; startdate?: unknown }

export function parseBing(body: unknown): OnlineWallpaper[] {
  const rows = (body as { images?: unknown })?.images
  if (!Array.isArray(rows)) return []
  const out: OnlineWallpaper[] = []
  for (const r of rows as BingRow[]) {
    const rel = typeof r?.url === 'string' ? r.url : ''
    const base = typeof r?.urlbase === 'string' ? r.urlbase : ''
    if (!rel) continue
    const date = typeof r.enddate === 'string' ? r.enddate : (typeof r.startdate === 'string' ? r.startdate : rel.slice(-12))
    // 接口给的是相对路径;缩略图用 urlbase 拼一个小尺寸,省流量。
    const full = rel.startsWith('http') ? rel : `https://www.bing.com${rel}`
    const thumb = base ? `https://www.bing.com${base}_400x240.jpg` : full
    out.push({
      id: `${date}`, source: 'bing', url: full, thumb,
      name: typeof r.title === 'string' && r.title ? r.title : `每日一图 ${date}`,
      ...(typeof r.copyright === 'string' ? { credit: r.copyright } : {}),
    })
  }
  return out
}
