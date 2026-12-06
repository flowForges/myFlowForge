import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { useWallpaperRotate } from './useWallpaperRotate'
import type { Appearance } from '@shared/types'

const base = { bgScope: 'app', bgWallpaperId: 'w1' } as unknown as Appearance
const pool = [
  { id: 'w1', name: 'a', url: 'forge-bg://a.jpg', source: 'builtin', rel: 'a.jpg', at: 0 },
  { id: 'w2', name: 'b', url: 'forge-bg://b.jpg', source: 'bing', rel: 'b.jpg', at: 0 },
]
let onChange: ReturnType<typeof vi.fn<(p: Partial<Appearance>) => void>>
const Probe = ({ a }: { a: Appearance }) => { useWallpaperRotate(a, onChange); return null }
const tick = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve() }) }

beforeEach(() => {
  vi.useFakeTimers()
  onChange = vi.fn()
  ;(window as any).forge = {
    wallpaperPoolList: vi.fn(async () => pool),
    wallpaperFolderCount: vi.fn(async () => ({ count: 3 })),
    wallpaperFolderPick: vi.fn(async () => ({ url: 'forge-bg://local.jpg', id: 'local:/p/x.png', name: 'x.png', count: 3 })),
  }
})
afterEach(() => { vi.useRealTimers() })

describe('自动换壁纸', () => {
  it('关着的时候什么都不做', async () => {
    render(<Probe a={{ ...base, bgRotate: 'off' } as Appearance} />)
    await tick()
    expect((window as any).forge.wallpaperPoolList).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('开着且从没换过 → 立刻换一张(不会换回当前这张)', async () => {
    render(<Probe a={{ ...base, bgRotate: '30m', bgRotateAt: 0 } as Appearance} />)
    await tick()
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange.mock.calls[0][0]).toMatchObject({ bgImage: 'forge-bg://b.jpg', bgWallpaperId: 'w2' })
    expect(onChange.mock.calls[0][0].bgRotateAt).toBeGreaterThan(0)
  })

  it('没到点不换,到点才换', async () => {
    const now = Date.now()
    render(<Probe a={{ ...base, bgRotate: '30m', bgRotateAt: now } as Appearance} />)
    await tick()
    expect(onChange).not.toHaveBeenCalled()
    vi.setSystemTime(now + 31 * 60_000)
    await act(async () => { vi.advanceTimersByTime(60_000) })
    await tick()
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('池子里只剩当前这一张 → 不写设置(不每分钟白写一次)', async () => {
    ;(window as any).forge.wallpaperPoolList = vi.fn(async () => [pool[0]])
    render(<Probe a={{ ...base, bgRotate: '5m', bgRotateAt: 0 } as Appearance} />)
    await tick()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('排除掉的那张不会被选中', async () => {
    render(<Probe a={{ ...base, bgRotate: '5m', bgRotateAt: 0, bgRotateSkip: ['w2'] } as Appearance} />)
    await tick()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('本地文件夹来源:随机挑一张,完全不碰壁纸池', async () => {
    render(<Probe a={{ ...base, bgRotate: '1h', bgRotateAt: 0, bgRotateSource: 'folder', bgRotateFolder: '/p' } as Appearance} />)
    await tick()
    expect((window as any).forge.wallpaperPoolList).not.toHaveBeenCalled()
    expect(onChange.mock.calls[0][0]).toMatchObject({ bgImage: 'forge-bg://local.jpg', bgWallpaperId: 'local:/p/x.png' })
  })

  it('本地文件夹没选 / 空文件夹 → 什么都不做', async () => {
    const { unmount } = render(<Probe a={{ ...base, bgRotate: '1h', bgRotateAt: 0, bgRotateSource: 'folder', bgRotateFolder: '' } as Appearance} />)
    await tick()
    expect(onChange).not.toHaveBeenCalled()
    unmount()
    ;(window as any).forge.wallpaperFolderCount = vi.fn(async () => ({ count: 0 }))
    render(<Probe a={{ ...base, bgRotate: '1h', bgRotateAt: 0, bgRotateSource: 'folder', bgRotateFolder: '/p' } as Appearance} />)
    await tick()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('背景本来是关的 → 换壁纸时顺手把它打开(否则换了也看不见)', async () => {
    render(<Probe a={{ ...base, bgScope: 'off', bgRotate: '5m', bgRotateAt: 0 } as Appearance} />)
    await tick()
    expect(onChange.mock.calls[0][0]).toMatchObject({ bgScope: 'app' })
  })
})
