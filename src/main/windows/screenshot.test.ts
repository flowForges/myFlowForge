import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: {}, BrowserWindow: class {}, clipboard: {}, desktopCapturer: {}, ipcMain: {}, nativeImage: {}, screen: {}, shell: {}, systemPreferences: {} }))
import { bundlePath, cardPlace, shotName, windowsOnDisplay } from './screenshot'

describe('screenshot helpers', () => {
  it('窗口换成这块屏幕内的坐标,裁到屏幕里,另一块屏上的丢掉', () => {
    const wins = [
      { x: 100, y: 50, w: 400, h: 300, pid: 1, name: 'A' },
      { x: 1800, y: 100, w: 400, h: 300, pid: 2, name: 'B' },
      { x: 3000, y: 0, w: 100, h: 100, pid: 3, name: 'C' },
    ]
    expect(windowsOnDisplay(wins, { x: 0, y: 0, width: 1920, height: 1080 })).toEqual([
      { x: 100, y: 50, w: 400, h: 300, name: 'A' },
      { x: 1800, y: 100, w: 120, h: 300, name: 'B' },
    ])
    expect(windowsOnDisplay(wins, { x: 1920, y: 0, width: 1920, height: 1080 }).map((w) => w.name)).toEqual(['B', 'C'])
  })
  it('卡片贴在系统设置下方;放不下压进底边;找不到就主屏底部', () => {
    const work = { x: 0, y: 25, width: 1440, height: 875 }
    expect(cardPlace({ x: 400, y: 100, w: 700, h: 600 }, work)).toEqual({ x: 560, y: 710 })
    expect(cardPlace({ x: 400, y: 100, w: 700, h: 780 }, work).y).toBe(100 + 780 - 76 - 14)
    expect(cardPlace(null, work)).toEqual({ x: 530, y: 25 + 875 - 76 - 24 })
  })
  it('从可执行文件路径找到 .app', () => {
    expect(bundlePath('/Applications/myFlowForge.app/Contents/MacOS/myFlowForge')).toBe('/Applications/myFlowForge.app')
    expect(bundlePath('/usr/bin/node')).toBeNull()
    expect(shotName(new Date(2026, 0, 1, 9, 5, 7))).toBe('截图-090507.png')
  })
})
