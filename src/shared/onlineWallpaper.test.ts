import { describe, it, expect } from 'vitest'
import { wallhavenUrl, bingUrl, parseWallhaven, parseBing, onlineId } from './onlineWallpaper'

describe('wallhavenUrl', () => {
  it('永远只要 SFW;默认按最新排', () => {
    const u = new URL(wallhavenUrl({ source: 'wallhaven' }))
    expect(u.searchParams.get('purity')).toBe('100')
    expect(u.searchParams.get('sorting')).toBe('date_added')
    expect(u.searchParams.get('q')).toBeNull()
  })
  it('搜索词、排序、横竖屏、翻页', () => {
    const u = new URL(wallhavenUrl({ source: 'wallhaven', q: '  雪山 ', sort: 'toplist', ratio: 'landscape', page: 3 }))
    expect(u.searchParams.get('q')).toBe('雪山')
    expect(u.searchParams.get('sorting')).toBe('toplist')
    expect(u.searchParams.get('ratios')).toBe('16x9,16x10')
    expect(u.searchParams.get('page')).toBe('3')
    expect(new URL(wallhavenUrl({ source: 'wallhaven', ratio: 'portrait' })).searchParams.get('ratios')).toBe('9x16,10x16')
  })
})

describe('bingUrl', () => {
  it('最多 8 天,最少 1 天', () => {
    expect(new URL(bingUrl(99)).searchParams.get('n')).toBe('8')
    expect(new URL(bingUrl(0)).searchParams.get('n')).toBe('1')
    expect(new URL(bingUrl(8, 'en-US')).searchParams.get('mkt')).toBe('en-US')
  })
})

describe('parseWallhaven', () => {
  it('取出 id / 整图 / 缩略图 / 分辨率 / 原页地址', () => {
    const got = parseWallhaven({ data: [
      { id: 'abc123', path: 'https://w.wallhaven.cc/full/ab/x.jpg', resolution: '3840x2160', short_url: 'https://whvn.cc/abc123', thumbs: { small: 'https://th.wallhaven.cc/small/ab/x.jpg' } },
      { id: 'noimg', resolution: '1x1' },                 // 没有整图 → 丢掉
      { path: 'https://x/y.jpg', thumbs: { small: 't' } }, // 没有 id → 丢掉
    ] })
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ id: 'abc123', source: 'wallhaven', name: '3840x2160', credit: 'https://whvn.cc/abc123' })
    expect(onlineId(got[0])).toBe('wallhaven:abc123')
  })
  it('接口形状不对时给空数组,不抛', () => {
    expect(parseWallhaven(null)).toEqual([])
    expect(parseWallhaven({ data: 'nope' })).toEqual([])
  })
})

describe('parseBing', () => {
  it('相对地址补成完整地址,缩略图用 urlbase 拼小图;标题和版权带上', () => {
    const got = parseBing({ images: [
      { url: '/th?id=OHR.A_ZH-CN123_1920x1080.jpg', urlbase: '/th?id=OHR.A_ZH-CN123', title: '童话般的全景', copyright: '渔人堡 (© X/Getty Images)', enddate: '20261206' },
    ] })
    expect(got).toEqual([{
      id: '20261206', source: 'bing',
      url: 'https://www.bing.com/th?id=OHR.A_ZH-CN123_1920x1080.jpg',
      thumb: 'https://www.bing.com/th?id=OHR.A_ZH-CN123_400x240.jpg',
      name: '童话般的全景', credit: '渔人堡 (© X/Getty Images)',
    }])
  })
  it('没有标题时用日期兜底;形状不对给空数组', () => {
    expect(parseBing({ images: [{ url: 'https://x/y.jpg', enddate: '20261201' }] })[0].name).toBe('每日一图 20261201')
    expect(parseBing({})).toEqual([])
  })
})
