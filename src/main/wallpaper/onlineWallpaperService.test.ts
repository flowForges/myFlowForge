import { describe, it, expect } from 'vitest'
import { onlineWallpaperList, onlineWallpaperPreview, onlineWallpaperInstall } from './onlineWallpaperService'
import type { WallpaperFetch } from './wallpaperService'
import type { OnlineWallpaper } from '../../shared/onlineWallpaper'

const fake = (h: (url: string) => { ok?: boolean; status?: number; body?: unknown; bytes?: Uint8Array }): WallpaperFetch =>
  async (url) => {
    const r = h(url)
    return {
      ok: r.ok ?? true, status: r.status ?? 200,
      json: async () => r.body,
      arrayBuffer: async () => (r.bytes ?? new Uint8Array([1])).buffer as ArrayBuffer,
      headers: { get: () => 'image/jpeg' },
    }
  }
const memCache = () => { const m = new Map<string, string>(); return { lookup: (k: string) => m.get(k) ?? null, record: (k: string, v: string) => { m.set(k, v) } } }
const item: OnlineWallpaper = { id: 'a', source: 'wallhaven', url: 'https://w/full.jpg', thumb: 'https://w/thumb.jpg', name: '3840x2160' }

describe('onlineWallpaperList', () => {
  it('wallhaven:只请求 SFW,结果解析成统一结构', async () => {
    let asked = ''
    const r = await onlineWallpaperList({ source: 'wallhaven', q: '雪山' }, fake((u) => {
      asked = u
      return { body: { data: [{ id: 'x1', path: 'https://w/f.jpg', resolution: '3840x2160', thumbs: { small: 'https://w/t.jpg' } }] } }
    }))
    expect(asked).toContain('purity=100')
    expect(asked).toContain('wallhaven.cc/api/v1/search')
    expect(r).toEqual({ items: [expect.objectContaining({ id: 'x1', source: 'wallhaven' })] })
  })

  it('bing:走每日一图接口,忽略搜索词', async () => {
    let asked = ''
    const r = await onlineWallpaperList({ source: 'bing', q: '随便' }, fake((u) => {
      asked = u
      return { body: { images: [{ url: '/th?id=A_1920x1080.jpg', urlbase: '/th?id=A', title: '渔人堡', enddate: '20261206' }] } }
    }))
    expect(asked).toContain('HPImageArchive.aspx')
    expect(asked).not.toContain('随便')
    expect(r).toEqual({ items: [expect.objectContaining({ source: 'bing', name: '渔人堡' })] })
  })

  it('打太快 / 服务异常 / 连不上,各有一句说得清的话', async () => {
    expect(await onlineWallpaperList({ source: 'wallhaven' }, fake(() => ({ ok: false, status: 429 })))).toEqual({ error: '请求太频繁,稍等一下再试' })
    expect(await onlineWallpaperList({ source: 'wallhaven' }, fake(() => ({ ok: false, status: 503 })))).toMatchObject({ error: expect.stringContaining('503') })
    const boom: WallpaperFetch = async () => { throw new Error('offline') }
    expect(await onlineWallpaperList({ source: 'bing' }, boom)).toEqual({ error: '连不上在线壁纸服务' })
  })
})

describe('在线壁纸的下载缓存', () => {
  it('小图和整图各自只下一次', async () => {
    const hits: string[] = []
    const f = fake((u) => { hits.push(u); return {} })
    const cache = memCache()
    await onlineWallpaperPreview(item, f, cache)
    await onlineWallpaperPreview(item, f, cache)
    await onlineWallpaperInstall(item, f, cache)
    await onlineWallpaperInstall(item, f, cache)
    expect(hits).toEqual(['https://w/thumb.jpg', 'https://w/full.jpg'])
  })

  it('下载失败说明白状态码', async () => {
    expect(await onlineWallpaperInstall(item, fake(() => ({ ok: false, status: 404 })), memCache())).toEqual({ error: '下载失败(404)' })
  })
})
