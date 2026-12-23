import { app, BrowserWindow, clipboard, desktopCapturer, ipcMain, nativeImage, screen, shell, systemPreferences, type NativeImage } from 'electron'
import { execFile } from 'node:child_process'
import { SHOT_ARG, type PermCardState, type PermKind, type ShotInit, type ShotRect, type ShotResult } from '@shared/shotArg'
import { CH } from '../ipc/channels'
import { relaunchOptions } from '../computerUse/relaunch'
import { PANE_URL } from '../computerUse/permissions'
import { logError } from '../log/appLog'

/**
 * 「截图发给 AI」—— 自己的截图界面(2026-12-23 用户:系统的 ⌘⇧4 框选不好用,要微信那种:定格、自动框窗口、
 * 可调选框、标注)。
 *
 * 流程:按快捷键 → 每块屏幕先用 desktopCapturer 定格成一张图 → 每块屏幕盖一个全屏浮层(渲染层 src/renderer/shot)
 * → 用户框选、标注 → 浮层把裁好的 PNG 交回来 → 发给 AI(主窗口输入框)或复制。
 *
 * ★macOS 没有「屏幕录制」权限时,desktopCapturer 只拍得到壁纸。所以先查权限,没有就打开系统设置那一页,
 *  再在系统设置窗口下面贴一张「把 App 拖进去」的卡片(Codex 的做法),见 createPermCard。
 * ★本地签名(ad-hoc)的测试包每次重签名都会变,系统会把它当成另一个 App,列表里开着的那个不算数 —— 这正是
 *  卡片要解决的:拖进去就是当前这个包。
 */

type WinRect = ShotRect & { name: string; pid: number }

/** macOS:屏幕上的普通窗口(layer 0),从前到后。用 JXA 调 CGWindowListCopyWindowInfo —— 不用编原生程序,
 *  也不需要录屏权限(只取位置和所属 App,不取标题)。约 0.3 秒,和截屏并行跑。 */
const JXA_WINDOWS = `
ObjC.import("CoreGraphics");
const arr = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0));
const out = [];
for (let i = 0; i < arr.count; i++) {
  const d = arr.objectAtIndex(i);
  if (ObjC.unwrap(d.objectForKey("kCGWindowLayer")) !== 0) continue;
  const a = d.objectForKey("kCGWindowAlpha");
  if (a && ObjC.unwrap(a) === 0) continue;
  const b = ObjC.deepUnwrap(d.objectForKey("kCGWindowBounds"));
  out.push({ x: b.X, y: b.Y, w: b.Width, h: b.Height, pid: ObjC.unwrap(d.objectForKey("kCGWindowOwnerPID")), name: ObjC.unwrap(d.objectForKey("kCGWindowOwnerName")) || "" });
}
JSON.stringify(out)`

export function listWindows(): Promise<WinRect[]> {
  if (process.platform !== 'darwin') return Promise.resolve([])
  return new Promise((resolve) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', JXA_WINDOWS], { timeout: 3000 }, (err, out) => {
      if (err) return resolve([])
      try {
        const v = JSON.parse(String(out)) as WinRect[]
        resolve(Array.isArray(v) ? v.filter((r) => r.w >= 40 && r.h >= 40) : [])
      } catch { resolve([]) }
    })
  })
}

/** 只留和这块屏幕相交的窗口,换成这块屏幕内的坐标并裁到屏幕里。 */
export function windowsOnDisplay(wins: WinRect[], b: { x: number; y: number; width: number; height: number }): (ShotRect & { name: string })[] {
  const out: (ShotRect & { name: string })[] = []
  for (const r of wins) {
    const x1 = Math.max(r.x, b.x), y1 = Math.max(r.y, b.y)
    const x2 = Math.min(r.x + r.w, b.x + b.width), y2 = Math.min(r.y + r.h, b.y + b.height)
    if (x2 - x1 < 20 || y2 - y1 < 20) continue
    out.push({ x: x1 - b.x, y: y1 - b.y, w: x2 - x1, h: y2 - y1, name: r.name })
  }
  return out
}

export function granted(kind: PermKind): boolean {
  if (process.platform !== 'darwin') return true
  return kind === 'screen'
    ? systemPreferences.getMediaAccessStatus('screen') === 'granted'
    : systemPreferences.isTrustedAccessibilityClient(false)
}

export function shotName(d = new Date()): string {
  const p2 = (n: number) => String(n).padStart(2, '0')
  return `截图-${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`
}

type LoadPage = (w: BrowserWindow, query: string) => void

// ───────────────────────────── 截图浮层 ─────────────────────────────

export function createScreenshot(d: {
  preload: string
  loadPage: LoadPage
  onSend: (img: { name: string; dataBase64: string }) => void
  perm: PermCard
}): { start(): Promise<void> } {
  let wins: BrowserWindow[] = []
  let busy = false

  const finish = () => {
    const ws = wins
    wins = []
    busy = false
    for (const w of ws) { try { if (!w.isDestroyed()) w.destroy() } catch { /* 已经没了 */ } }
  }
  const ours = (id: number) => wins.find((w) => !w.isDestroyed() && w.webContents.id === id) ?? null

  ipcMain.handle(CH.shotReady, (e) => {
    const w = ours(e.sender.id)
    if (!w || w.isVisible()) return
    w.show()
    // 鼠标所在那块屏幕拿键盘焦点(Esc / Enter / ⌘C 要能直接按)
    const cur = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds
    const b = w.getBounds()
    if (cur.x === b.x && cur.y === b.y) {
      if (process.platform === 'darwin') app.focus({ steal: true })
      w.focus()
    }
  })
  ipcMain.handle(CH.shotDone, (e, r: ShotResult) => {
    if (!ours(e.sender.id)) return
    finish()
    if (!r || r.action === 'cancel' || !r.png) return
    const buf = Buffer.from(r.png)
    if (r.action === 'copy') clipboard.writeImage(nativeImage.createFromBuffer(buf))
    else d.onSend({ name: shotName(), dataBase64: buf.toString('base64') })
  })

  async function start(): Promise<void> {
    if (busy) { finish(); return } // 截图界面开着再按一次 = 取消
    if (!granted('screen')) { d.perm.show('screen'); return }
    busy = true
    try {
      const displays = screen.getAllDisplays()
      const maxW = Math.max(...displays.map((x) => Math.round(x.size.width * x.scaleFactor)))
      const maxH = Math.max(...displays.map((x) => Math.round(x.size.height * x.scaleFactor)))
      const [sources, winList] = await Promise.all([
        desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } }),
        listWindows(),
      ])
      if (!busy) return
      displays.forEach((disp, i) => {
        const src = sources.find((s) => s.display_id === String(disp.id)) ?? sources[i]
        if (!src || src.thumbnail.isEmpty()) return
        const b = disp.bounds
        const w = new BrowserWindow({
          x: b.x, y: b.y, width: b.width, height: b.height,
          frame: false, show: false, resizable: false, movable: false, minimizable: false, maximizable: false,
          fullscreenable: false, skipTaskbar: true, hasShadow: false, enableLargerThanScreen: true, roundedCorners: false,
          alwaysOnTop: true, backgroundColor: '#000000',
          webPreferences: { preload: d.preload, contextIsolation: true, sandbox: false, additionalArguments: [SHOT_ARG] },
        })
        try { w.excludedFromShownWindowsMenu = true } catch { /* cosmetic */ }
        w.setAlwaysOnTop(true, 'screen-saver')
        w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
        w.setBounds(b) // macOS 建窗时会把窗口挤到菜单栏下面,再设一次才盖得住菜单栏
        const init: ShotInit = { image: src.thumbnail.toPNG(), width: b.width, height: b.height, windows: windowsOnDisplay(winList, b) }
        w.webContents.once('did-finish-load', () => { if (!w.isDestroyed()) w.webContents.send(CH.shotInit, init) })
        w.webContents.on('render-process-gone', () => finish())
        // 渲染层画好了会叫 shotReady 再显示(免得先闪一下黑屏);万一没叫,1.5 秒后也显示
        setTimeout(() => { if (!w.isDestroyed() && !w.isVisible()) { w.show(); w.focus() } }, 1500)
        wins.push(w)
        d.loadPage(w, 'mode=shot')
      })
      if (!wins.length) busy = false
    } catch (e) {
      logError('screenshot', `截图失败:${String((e as Error)?.message ?? e)}`)
      finish()
    }
  }

  return { start }
}

// ───────────────────────────── 权限拖拽卡片 ─────────────────────────────

export interface PermCard {
  /** 打开系统设置对应那一页,并在它下面贴一张「把 App 拖进去」的卡片。非 macOS:只是打开设置页 */
  show(kind: PermKind): void
}

const CARD_W = 380
const CARD_H = 76
const SETTINGS_APP = /^(系统设置|System Settings|系统偏好设置|System Preferences)$/

/** 当前这个 .app 的路径(开发模式下是 Electron.app —— 拖它进去也一样能用)。 */
export function bundlePath(execPath = process.execPath): string | null {
  const i = execPath.lastIndexOf('.app/Contents/MacOS/')
  return i < 0 ? null : execPath.slice(0, i + '.app'.length)
}

/** 卡片放在系统设置窗口正下方;下面放不下就压在它底边里面;找不到系统设置就放主屏底部居中。 */
export function cardPlace(
  settings: ShotRect | null,
  work: { x: number; y: number; width: number; height: number },
): { x: number; y: number } {
  if (!settings) return { x: Math.round(work.x + (work.width - CARD_W) / 2), y: Math.round(work.y + work.height - CARD_H - 24) }
  let x = settings.x + (settings.w - CARD_W) / 2
  let y = settings.y + settings.h + 10
  if (y + CARD_H > work.y + work.height) y = settings.y + settings.h - CARD_H - 14
  x = Math.min(Math.max(x, work.x + 8), work.x + work.width - CARD_W - 8)
  y = Math.min(Math.max(y, work.y + 8), work.y + work.height - CARD_H - 8)
  return { x: Math.round(x), y: Math.round(y) }
}

export function createPermCard(d: { preload: string; loadPage: LoadPage }): PermCard {
  let w: BrowserWindow | null = null
  let kind: PermKind = 'screen'
  let icon: NativeImage | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let ticks = 0
  let wasGranted = false

  const alive = () => (w && !w.isDestroyed() ? w : null)
  const close = () => {
    if (timer) { clearInterval(timer); timer = null }
    const x = alive(); w = null
    if (x) x.destroy()
  }
  const push = () => {
    const x = alive(); if (!x) return
    const s: PermCardState = { kind, granted: wasGranted, icon: icon && !icon.isEmpty() ? icon.toDataURL() : '' }
    x.webContents.send(CH.permCardState, s)
  }
  const follow = async () => {
    const x = alive(); if (!x) return
    const list = await listWindows()
    const s = list.find((r) => SETTINGS_APP.test(r.name)) ?? null
    const work = s ? screen.getDisplayMatching({ x: s.x, y: s.y, width: s.w, height: s.h }).workArea : screen.getPrimaryDisplay().workArea
    const p = cardPlace(s, work)
    const cur = alive(); if (!cur) return
    const b = cur.getBounds()
    if (b.x !== p.x || b.y !== p.y) cur.setBounds({ x: p.x, y: p.y, width: CARD_W, height: CARD_H })
    if (!cur.isVisible()) cur.showInactive()
  }

  ipcMain.on(CH.permCardDrag, (e) => {
    const x = alive(); const file = bundlePath()
    if (!x || e.sender.id !== x.webContents.id || !file || !icon || icon.isEmpty()) return
    e.sender.startDrag({ file, icon: icon.resize({ width: 64, height: 64 }) })
  })
  ipcMain.handle(CH.permCardClose, (e) => { if (alive()?.webContents.id === e.sender.id) close() })
  ipcMain.handle(CH.permCardRelaunch, (e) => {
    if (alive()?.webContents.id !== e.sender.id) return
    close()
    const o = relaunchOptions(process.platform, app.isPackaged, process.execPath)
    app.relaunch(o)
    app.quit()
  })

  return {
    show(k) {
      kind = k
      void shell.openExternal(PANE_URL[k])
      const file = bundlePath()
      if (process.platform !== 'darwin' || !file) return
      wasGranted = granted(k)
      if (!icon) void app.getFileIcon(file, { size: 'large' }).then((im) => { icon = im; push() }).catch(() => {})
      ticks = 0
      if (!alive()) {
        const x = new BrowserWindow({
          type: 'panel', width: CARD_W, height: CARD_H, show: false, frame: false, transparent: true, resizable: false,
          minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: true,
          alwaysOnTop: true, acceptFirstMouse: true, backgroundColor: '#00000000',
          webPreferences: { preload: d.preload, contextIsolation: true, sandbox: false, additionalArguments: [SHOT_ARG] },
        })
        try { x.excludedFromShownWindowsMenu = true } catch { /* cosmetic */ }
        x.setAlwaysOnTop(true, 'floating')
        x.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
        x.webContents.on('did-finish-load', push)
        x.on('closed', () => { if (w === x) { w = null; if (timer) { clearInterval(timer); timer = null } } })
        w = x
        d.loadPage(x, 'mode=perm')
      } else push()
      // 系统设置窗口要一会儿才出来,而且用户会拖它 —— 卡片每 1.5 秒跟一次;顺便看权限开了没有
      if (timer) clearInterval(timer)
      setTimeout(() => void follow(), 700)
      timer = setInterval(() => {
        ticks++
        if (ticks > 400) { close(); return } // 10 分钟没动静就收起来
        const g = granted(kind)
        if (g !== wasGranted) { wasGranted = g; push() }
        void follow()
      }, 1500)
    },
  }
}
