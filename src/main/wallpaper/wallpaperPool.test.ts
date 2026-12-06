import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { poolAdd, poolList, poolRemove, poolClear, poolKeepRels, folderImages, POOL_MAX } from './wallpaperPool'

let dir: string, path: string, bg: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ff-pool-'))
  path = join(dir, 'pool.json')
  bg = join(dir, 'backgrounds')
  mkdirSync(bg, { recursive: true })
})
const file = (rel: string) => { writeFileSync(join(bg, rel), 'x'); return rel }

describe('壁纸池', () => {
  it('装过的壁纸记下来,列出来带 forge-bg 地址', () => {
    poolAdd({ id: 'w1', name: '雪山', source: 'builtin', rel: file('a.jpg') }, path)
    const got = poolList(path, bg)
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ id: 'w1', name: '雪山', source: 'builtin' })
    expect(got[0].url.startsWith('forge-bg://')).toBe(true)
  })

  it('同一张再装一次不会重复', () => {
    poolAdd({ id: 'w1', name: '旧名', source: 'builtin', rel: file('a.jpg') }, path)
    poolAdd({ id: 'w1', name: '新名', source: 'builtin', rel: file('b.jpg') }, path)
    expect(poolList(path, bg).map(i => i.name)).toEqual(['新名'])
  })

  it('文件被清理掉的自动剔除', () => {
    poolAdd({ id: 'w1', name: 'a', source: 'builtin', rel: file('a.jpg') }, path)
    poolAdd({ id: 'w2', name: 'b', source: 'bing', rel: file('b.jpg') }, path)
    rmSync(join(bg, 'a.jpg'))
    expect(poolList(path, bg).map(i => i.id)).toEqual(['w2'])
  })

  it('超过上限丢最早的', () => {
    for (let i = 0; i < POOL_MAX + 5; i++) poolAdd({ id: `w${i}`, name: `${i}`, source: 'builtin', rel: file(`f${i}.jpg`) }, path)
    const got = poolList(path, bg)
    expect(got).toHaveLength(POOL_MAX)
    expect(got[0].id).toBe('w5')
  })

  it('删一张 / 清空 / GC 保留名单', () => {
    poolAdd({ id: 'w1', name: 'a', source: 'builtin', rel: file('a.jpg') }, path)
    poolAdd({ id: 'w2', name: 'b', source: 'bing', rel: file('b.jpg') }, path)
    expect(poolKeepRels(path).sort()).toEqual(['a.jpg', 'b.jpg'])
    poolRemove('w1', path)
    expect(poolList(path, bg).map(i => i.id)).toEqual(['w2'])
    poolClear(path)
    expect(poolList(path, bg)).toEqual([])
  })

  it('坏掉的清单文件不炸,当成空的', () => {
    writeFileSync(path, '{not json')
    expect(poolList(path, bg)).toEqual([])
  })
})

describe('本地文件夹来源', () => {
  it('只认图片、不递归、按名字排序;目录不存在给空数组', () => {
    const f = join(dir, 'pics')
    mkdirSync(join(f, 'sub'), { recursive: true })
    for (const n of ['b.png', 'a.JPG', 'note.txt', 'c.webp']) writeFileSync(join(f, n), 'x')
    writeFileSync(join(f, 'sub', 'deep.png'), 'x')
    expect(folderImages(f).map(p => p.split('/').pop())).toEqual(['a.JPG', 'b.png', 'c.webp'])
    expect(folderImages(join(dir, 'nope'))).toEqual([])
  })
})
