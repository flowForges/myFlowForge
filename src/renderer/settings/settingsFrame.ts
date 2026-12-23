/** Geometry for the movable, resizable settings window. Pure: no DOM, no storage. */
export interface Size { w: number; h: number }
export interface Offset { x: number; y: number }

export const SETTINGS_DEFAULT: Size = { w: 760, h: 560 }
export const SETTINGS_MIN: Size = { w: 560, h: 380 }
/** Margin kept between the window and the edge of the app window. */
const EDGE = 16

export function clampSize(s: Size, vw: number, vh: number): Size {
  const maxW = Math.max(SETTINGS_MIN.w, vw - EDGE * 2)
  const maxH = Math.max(SETTINGS_MIN.h, vh - EDGE * 2)
  return {
    w: Math.round(Math.min(maxW, Math.max(SETTINGS_MIN.w, s.w))),
    h: Math.round(Math.min(maxH, Math.max(SETTINGS_MIN.h, s.h))),
  }
}

/**
 * Offset from the centred position. ★整个窗口必须留在 app 里(用户:「设置不能拖动到 APP 外」)——
 * 原来只保证露出 80px 的标题栏,大半个设置窗可以被拖出 app 边缘、内容被截掉。
 * 窗口比 app 还大时(极窄的 app 窗口)居中,不再左右滑。
 */
export function clampOffset(o: Offset, size: Size, vw: number, vh: number): Offset {
  const left0 = (vw - size.w) / 2
  const top0 = (vh - size.h) / 2
  const lim = (v: number, room: number) => (room <= 0 ? 0 : Math.min(room, Math.max(-room, v)))
  const roomX = left0 - EDGE
  const roomY = top0 - EDGE
  return { x: Math.round(lim(o.x, roomX)), y: Math.round(lim(o.y, roomY)) }
}

export function parseSize(raw: string | null): Size | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<Size>
    return typeof v.w === 'number' && typeof v.h === 'number' && v.w > 0 && v.h > 0 ? { w: v.w, h: v.h } : null
  } catch { return null }
}
