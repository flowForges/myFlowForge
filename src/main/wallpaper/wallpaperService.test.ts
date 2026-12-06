import { describe, it, expect, beforeEach, vi } from 'vitest'
import { wallpaperCatalog, wallpaperPreview, wallpaperInstall, _resetWallpaperCatalogCache, type WallpaperFetch } from './wallpaperService'
import type { WallpaperItem } from '../../shared/wallpaper'

function fakeFetch(handler: (url: string) => {
  ok: boolean; status: number; body?: unknown; bytes?: Uint8Array; ct?: string
}): WallpaperFetch {
  return async (url) => {
    const r = handler(url)
    return {
      ok: r.ok,
      status: r.status,
      json: async () => r.body,
      arrayBuffer: async () => (r.bytes ?? new Uint8Array()).buffer as ArrayBuffer,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? (r.ct ?? 'image/jpeg') : null) },
    }
  }
}

// 目录在进程里缓存 6 小时(壁纸库反复开关不再重复拉),每个用例要从干净状态开始。
beforeEach(() => { _resetWallpaperCatalogCache() })

const item: WallpaperItem = {
  id: 'fj01', cat: '风景游戏', name: 'A',
  url: 'https://cdn/bg/fj01.jpg', thumb: 'https://cdn/thumb/fj01.jpg', desc: 'd',
}

describe('wallpaperCatalog', () => {
  it('returns valid wallpapers', async () => {
    const f = fakeFetch(() => ({ ok: true, status: 200, body: { wallpapers: [item] } }))
    expect(await wallpaperCatalog(f)).toEqual({ wallpapers: [item] })
  })
  it('filters out entries missing required fields (id/url/name), keeps thumb-less ones', async () => {
    const noThumb = { id: 'cm09', cat: '纯美', name: 'B', url: 'u/cm09' } // valid even without thumb
    const f = fakeFetch(() => ({ ok: true, status: 200, body: { wallpapers: [item, noThumb, { id: 'x' }, { name: 'no-url' }] } }))
    expect(await wallpaperCatalog(f)).toEqual({ wallpapers: [item, noThumb] })
  })
  it('drops blocklisted ids (WALLPAPER_EXCLUDED_IDS) — e.g. cm01 银发白衣仙侠少女', async () => {
    const cm01 = { id: 'cm01', cat: '纯美', name: '【纯美】银发白衣仙侠少女', url: 'u/cm01', thumb: 't/cm01' }
    const f = fakeFetch(() => ({ ok: true, status: 200, body: { wallpapers: [item, cm01] } }))
    expect(await wallpaperCatalog(f)).toEqual({ wallpapers: [item] })  // cm01 filtered out
  })
  it('malformed body → empty array', async () => {
    const f = fakeFetch(() => ({ ok: true, status: 200, body: { junk: 1 } }))
    expect(await wallpaperCatalog(f)).toEqual({ wallpapers: [] })
  })
  it('non-200 → error', async () => {
    const f = fakeFetch(() => ({ ok: false, status: 404 }))
    expect(await wallpaperCatalog(f)).toEqual({ error: '获取壁纸目录失败(404)' })
  })
  it('network error → friendly message', async () => {
    const f: WallpaperFetch = async () => { throw new Error('net') }
    expect(await wallpaperCatalog(f)).toEqual({ error: '无法连接壁纸服务' })
  })
})

describe('wallpaper preview/install error paths (no file writes)', () => {
  it('preview 404 → error before writing', async () => {
    const f = fakeFetch(() => ({ ok: false, status: 404 }))
    expect(await wallpaperPreview(item, f)).toEqual({ error: '下载失败(404)' })
  })
  it('preview derives /thumb/ from a /bg/ url when thumb is absent', async () => {
    const fetched: string[] = []
    const f = fakeFetch((url) => { fetched.push(url); return { ok: false, status: 404 } })
    await wallpaperPreview({ id: 'fj01', cat: '风景游戏', name: 'A', url: 'https://cdn/gh/x@v1/bg/fj01.jpg' }, f)
    expect(fetched).toEqual(['https://cdn/gh/x@v1/thumb/fj01.jpg'])
  })
  it('preview falls back to full url when no thumb and url has no /bg/ segment', async () => {
    const fetched: string[] = []
    const f = fakeFetch((url) => { fetched.push(url); return { ok: false, status: 404 } })
    await wallpaperPreview({ id: 'cm09', cat: '纯美', name: 'B', url: 'u/cm09' }, f)
    expect(fetched).toEqual(['u/cm09'])
  })
  it('a preview-cache HIT returns the cached file with ZERO network', async () => {
    const fetched: string[] = []
    const f = fakeFetch((url) => { fetched.push(url); return { ok: true, status: 200, bytes: new Uint8Array([1]), ct: 'image/jpeg' } })
    // cache keyed by the resolved thumb src (item.thumb here).
    const cache = { lookup: (k: string) => (k === item.thumb ? 'cachedwp.jpg' : null), record: () => {} }
    const r = await wallpaperPreview(item, f, cache)
    expect(r).toEqual({ url: 'forge-bg://img/cachedwp.jpg' })
    expect(fetched).toEqual([])                 // no network on a hit
  })
  it('install 404 → error before writing', async () => {
    const f = fakeFetch(() => ({ ok: false, status: 404 }))
    expect(await wallpaperInstall(item, f)).toEqual({ error: '下载失败(404)' })
  })
})

describe('壁纸缓存:同一张图只下载一次', () => {
  const memCache = () => {
    const m = new Map<string, string>()
    return { lookup: (k: string) => m.get(k) ?? null, record: (k: string, rel: string) => { m.set(k, rel) } }
  }

  it('装过一次的壁纸再装 = 零网络(用户:不用一直去拉)', async () => {
    const hits: string[] = []
    const f = fakeFetch((url) => { hits.push(url); return { ok: true, status: 200, bytes: new Uint8Array([1, 2, 3]), ct: 'image/jpeg' } })
    const cache = memCache()
    const a = await wallpaperInstall(item, f, cache)
    const b = await wallpaperInstall(item, f, cache)
    expect(a).toEqual(b)
    expect(hits).toHaveLength(1)
  })

  it('目录在进程里缓存,壁纸库反复打开只拉一次;force 能强制重拉', async () => {
    let calls = 0
    const f = fakeFetch((url) => {
      if (url.endsWith('catalog.json')) { calls++; return { ok: true, status: 200, body: { wallpapers: [item] } } }
      return { ok: true, status: 200, body: { blocked: [] } }
    })
    await wallpaperCatalog(f)
    await wallpaperCatalog(f)
    expect(calls).toBe(1)
    await wallpaperCatalog(f, { force: true })
    expect(calls).toBe(2)
  })

  it('拉失败不进缓存,下次还会再试', async () => {
    let calls = 0
    const bad = fakeFetch(() => { calls++; return { ok: false, status: 503 } })
    expect(await wallpaperCatalog(bad)).toMatchObject({ error: expect.stringContaining('503') })
    await wallpaperCatalog(bad)
    expect(calls).toBe(2)
  })
})
