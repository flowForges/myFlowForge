import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { app } from 'electron'
import { readSettings } from '../config/store'
import { logError } from '../log/appLog'

/**
 * 设置 —— **独立窗口**(2026-12-23 用户:「设置能不能在整个屏幕里拖动,而不是在 APP 范围内」)。
 *
 * ★只有一个:已经开着就把它提到最前,并让它跳到要求的那一页。
 * ★记住上次的位置和大小;那块屏幕没了(拔了外接屏)就回到主窗口所在屏居中。
 * ★加载的是**同一份** index.html,带 `?win=settings` —— 渲染层据此只挂设置那棵树,
 *  外观、各设置页的代码和主窗口是同一份,不会出现两套样式。
 */
export type SettingsNav = { pane?: string; focusProvider?: string }

type Bounds = { x: number; y: number; width: number; height: number }
const DEFAULT = { width: 880, height: 640 }
const boundsFile = () => join(app.getPath('userData'), 'settings-window.json')

function readBounds(): Bounds | null {
  try {
    const b = JSON.parse(readFileSync(boundsFile(), 'utf8')) as Bounds
    if (![b.x, b.y, b.width, b.height].every((n) => typeof n === 'number' && Number.isFinite(n))) return null
    // 那块屏幕还在吗?窗口中心落在某块屏的工作区里才算。
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2
    const onScreen = screen.getAllDisplays().some((d) => {
      const a = d.workArea
      return cx >= a.x && cx <= a.x + a.width && cy >= a.y && cy <= a.y + a.height
    })
    return onScreen ? b : null
  } catch { return null }
}

let win: BrowserWindow | null = null

export function openSettingsWindow(nav: SettingsNav, opts: { parent?: BrowserWindow | null; onCreated: (w: BrowserWindow) => void; navigateChannel: string }): BrowserWindow {
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore()
    win.show(); win.focus()
    if (nav.pane || nav.focusProvider) win.webContents.send(opts.navigateChannel, nav)
    return win
  }
  const theme = (() => { try { return readSettings().appearance.theme } catch { return 'light' } })()
  const saved = readBounds()
  const near = opts.parent && !opts.parent.isDestroyed() ? opts.parent.getBounds() : null
  const pos = saved ?? (near
    ? { x: Math.round(near.x + (near.width - DEFAULT.width) / 2), y: Math.round(near.y + (near.height - DEFAULT.height) / 2), ...DEFAULT }
    : DEFAULT)
  win = new BrowserWindow({
    ...pos,
    minWidth: 600, minHeight: 420,
    show: false,
    title: '设置',
    // macOS:标题栏收进内容区(红绿灯还在),设置自己的顶栏当拖拽区 —— 和主窗口一个长相。
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 14, y: 14 } } : {}),
    backgroundColor: theme === 'dark' ? '#0b0b0d' : '#f4f5f7',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), contextIsolation: true, sandbox: false },
  })
  const w = win
  const save = () => { try { if (!w.isDestroyed() && !w.isMinimized()) writeFileSync(boundsFile(), JSON.stringify(w.getBounds())) } catch { /* 写不了就算了 */ } }
  w.on('resized', save)
  w.on('moved', save)
  w.on('close', save)
  w.on('closed', () => { if (win === w) win = null })
  w.webContents.on('did-fail-load', (_e, code, desc) => { logError('window', `设置窗口加载失败 ${code} ${desc}`); if (!w.isDestroyed()) w.show() })
  w.once('ready-to-show', () => w.show())
  const q = new URLSearchParams({ win: 'settings', ...(nav.pane ? { pane: nav.pane } : {}), ...(nav.focusProvider ? { focus: nav.focusProvider } : {}) }).toString()
  if (process.env['ELECTRON_RENDERER_URL']) void w.loadURL(`${process.env['ELECTRON_RENDERER_URL']}?${q}`)
  else void w.loadFile(join(__dirname, '../renderer/index.html'), { search: q })
  opts.onCreated(w)
  return w
}

export function settingsWindow(): BrowserWindow | null {
  return win && !win.isDestroyed() ? win : null
}
