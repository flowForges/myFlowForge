import { existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { sysFile } from '../config/paths'
import { resolveBackgroundAbs, backgroundImageUrl, storeBackgroundFromPath } from '../appearance/backgroundStore'

/**
 * 「已经缓存在本机的壁纸」清单 —— 自动换壁纸就在这里面轮换。
 *
 * ★为什么单独记一份,而不是去数 backgrounds/ 目录:那个目录里还有用户自己上传的图、粘贴的截图、
 *  缩略图缓存。这份清单只记「真的被当成壁纸装过的那些」,并且带着名字和来源,设置页能直接列出来。
 * ★每装一张壁纸(内置库 / 在线)就自动进这份清单 —— 这就是用户说的「点一下就缓存到本地,
 *  之后不用一直去拉」:再选它、自动换轮到它,都是零网络。
 */
export interface PoolItem {
  /** 全局 id:内置壁纸是它的 id,在线的是 `wallhaven:xxx` / `bing:20261206`。 */
  id: string
  name: string
  source: 'builtin' | 'wallhaven' | 'bing' | 'local'
  /** backgrounds/ 下的相对路径。 */
  rel: string
  at: number
}

/** 上限:超过就丢最早的(连同它在磁盘上的文件,由背景目录的 GC 照常回收)。 */
export const POOL_MAX = 60

interface Persisted { version: 1; items: PoolItem[] }
const poolPath = () => sysFile('wallpaper-pool.json')

function load(path: string): PoolItem[] {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Persisted
    if (raw && Array.isArray(raw.items)) {
      return raw.items.filter(i => i && typeof i.id === 'string' && typeof i.rel === 'string')
    }
  } catch { /* 没有 / 坏了 → 从空开始 */ }
  return []
}

function save(path: string, items: PoolItem[]): void {
  try { writeFileSync(path, JSON.stringify({ version: 1, items } satisfies Persisted)) } catch { /* 尽力而为 */ }
}

/** 列出还在磁盘上的那些(文件被清理掉的自动剔除)。 */
export function poolList(path = poolPath(), bgDir?: string): (PoolItem & { url: string })[] {
  const items = load(path)
  const alive = items.filter(i => { const abs = resolveBackgroundAbs(i.rel, bgDir); return !!abs && existsSync(abs) })
  if (alive.length !== items.length) save(path, alive)
  return alive.map(i => ({ ...i, url: backgroundImageUrl(i.rel) }))
}

/** 装了一张壁纸 → 记进清单(同 id 覆盖,重排到最后)。 */
export function poolAdd(item: Omit<PoolItem, 'at'>, path = poolPath()): void {
  const items = load(path).filter(i => i.id !== item.id)
  items.push({ ...item, at: Date.now() })
  save(path, items.slice(Math.max(0, items.length - POOL_MAX)))
}

export function poolRemove(id: string, path = poolPath()): void {
  save(path, load(path).filter(i => i.id !== id))
}

export function poolClear(path = poolPath()): void { save(path, []) }

/** 清单里所有文件的相对路径 —— 并进背景目录 GC 的保留名单,别把壁纸池清掉了。 */
export function poolKeepRels(path = poolPath()): string[] { return load(path).map(i => i.rel) }

const IMG = /\.(png|jpe?g|webp|avif|bmp)$/i

/** 本地文件夹里的图片(不递归,按名字排序)。这个来源完全不联网。 */
export function folderImages(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter(n => IMG.test(n))
      .map(n => join(dir, n))
      .filter(p => { try { return statSync(p).isFile() } catch { return false } })
      .sort()
  } catch { return [] }
}

/** 把本地文件夹里的某张图复制进背景目录(内容寻址,重复的不会多占空间)。 */
export function storeFolderImage(absPath: string): { url: string; rel: string } | { error: string } {
  const stored = storeBackgroundFromPath(absPath)
  if ('error' in stored) return stored
  return { url: backgroundImageUrl(stored.rel), rel: stored.rel }
}
