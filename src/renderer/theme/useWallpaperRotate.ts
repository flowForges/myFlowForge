import { useEffect, useRef } from 'react'
import type { Appearance } from '@shared/types'
import { pickNext, rotateDue, type RotateEvery } from '@shared/wallpaperRotate'

/**
 * 自动换壁纸。每分钟看一眼「到点了没」,到了就从**已经缓存在本机**的壁纸里随机挑一张换上。
 *
 * ★为什么不在这里下载:每隔几分钟去拉几 MB 是不礼貌的,离线时还会直接失败。池子里是用户用过 /
 *  主动缓存过的那些(main/wallpaper/wallpaperPool.ts),换壁纸因此是纯本地操作、瞬间完成。
 * ★「本地文件夹」来源不进池子:每次随机挑一张,主进程按需复制进背景目录(内容寻址,不会重复占地方)。
 * ★主题色跟不跟着换:**不另给开关** —— 跟随用户本来就有的「跟随壁纸配色」。这里只换 bgImage,
 *  取色那条链路(applyTheme 的 autoWallpaperTheme)照常自己跑。
 * ★只有一张能换时就不动(pickNext 返回当前那张 = 不写设置),避免每分钟白写一次配置。
 */
const TICK_MS = 60_000

export function useWallpaperRotate(
  appearance: Appearance | undefined,
  onChange: (partial: Partial<Appearance>) => void,
): void {
  // 最新值放 ref:定时器只挂一次,不随设置变化重挂(否则改任何一项外观都会把计时清零)。
  const ref = useRef({ appearance, onChange })
  ref.current = { appearance, onChange }
  const busy = useRef(false)

  useEffect(() => {
    let alive = true
    const tick = async () => {
      const { appearance: a, onChange: set } = ref.current
      if (!a || busy.current) return
      const every = (a.bgRotate ?? 'off') as RotateEvery
      if (every === 'off') return
      // 'launch' 没有定时:每次启动时下面那一发就是它的全部
      if (every !== 'launch' && !rotateDue(every, a.bgRotateAt ?? 0, Date.now())) return
      busy.current = true
      try {
        const next = await pickNextWallpaper(a)
        if (!alive || !next) return
        set({ bgImage: next.url, bgWallpaperId: next.id, bgRotateAt: Date.now(), ...(a.bgScope === 'off' ? { bgScope: 'app' as const } : {}) })
      } finally { busy.current = false }
    }
    // 启动先跑一发('launch' 靠它;其它档位靠它把「关着 app 的那段时间」补上)
    void tick()
    const id = setInterval(() => { void tick() }, TICK_MS)
    return () => { alive = false; clearInterval(id) }
  }, [])
}

/** 挑下一张并把它准备好(本地文件夹来源要先复制进背景目录)。挑不出来返回 null。 */
async function pickNextWallpaper(a: Appearance): Promise<{ id: string; url: string } | null> {
  const skip = a.bgRotateSkip ?? []
  const current = a.bgWallpaperId ?? ''
  if ((a.bgRotateSource ?? 'builtin') === 'folder') {
    const dir = a.bgRotateFolder ?? ''
    if (!dir) return null
    const c = await window.forge.wallpaperFolderCount?.(dir).catch(() => null)
    if (!c?.count) return null
    const r = await window.forge.wallpaperFolderPick?.(dir, Math.floor(Math.random() * c.count)).catch(() => null)
    return r && 'url' in r ? { id: r.id, url: r.url } : null
  }
  const pool = await window.forge.wallpaperPoolList?.().catch(() => [])
  const rows = Array.isArray(pool) ? pool : []
  const got = pickNext(rows, r => r.id, current, skip)
  // 只剩当前这张 → 不写设置(每分钟白写一次配置没意义)
  return got && got.id !== current ? { id: got.id, url: got.url } : null
}
