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
 * Offset from the centred position. The window may move partly off-screen, but at least `grab` px of the
 * header stays inside the app window on every side, so it can always be dragged back.
 */
export function clampOffset(o: Offset, size: Size, vw: number, vh: number, grab = 80): Offset {
  const left0 = (vw - size.w) / 2
  const top0 = (vh - size.h) / 2
  const minX = grab - size.w - left0
  const maxX = vw - grab - left0
  const minY = -top0
  const maxY = vh - 50 - top0
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, o.x))),
    y: Math.round(Math.min(maxY, Math.max(minY, o.y))),
  }
}

export function parseSize(raw: string | null): Size | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<Size>
    return typeof v.w === 'number' && typeof v.h === 'number' && v.w > 0 && v.h > 0 ? { w: v.w, h: v.h } : null
  } catch { return null }
}
