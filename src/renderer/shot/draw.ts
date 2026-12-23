// 截图标注:数据结构、命中测试、绘制。预览和导出走**同一个** drawAnn,画出来什么样,发出去就什么样。
// 坐标一律是这块屏幕内的逻辑点(DIP);截图原图是物理像素,k = 原图宽 / 屏幕宽。

export type Pt = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }
export type Tool = 'rect' | 'ellipse' | 'arrow' | 'pen' | 'text' | 'mosaic'
export type Size = 0 | 1 | 2

export type Ann = {
  id: number
  kind: Tool
  color: string
  size: Size
  /** rect / ellipse / mosaic:两个对角;arrow:起点 → 终点;text:左上角(b = 右下角,量好的) */
  a: Pt
  b: Pt
  pts?: Pt[]
  text?: string
}

export const COLORS = ['#ff3b30', '#ffcc00', '#34c759', '#0a84ff', '#ffffff', '#1c1c1e'] as const
export const STROKE = [2, 4, 7] as const
export const FONT = [16, 22, 30] as const
export const MOSAIC = [8, 13, 20] as const
export const FONT_FAMILY = '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
const LINE_H = 1.3

export function norm(a: Pt, b: Pt): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

export function clampRect(r: Rect, W: number, H: number): Rect {
  const w = Math.min(r.w, W), h = Math.min(r.h, H)
  return { x: Math.min(Math.max(r.x, 0), W - w), y: Math.min(Math.max(r.y, 0), H - h), w, h }
}

export function inside(r: Rect, p: Pt, pad = 0): boolean {
  return p.x >= r.x - pad && p.x <= r.x + r.w + pad && p.y >= r.y - pad && p.y <= r.y + r.h + pad
}

function distSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y
  const L = dx * dx + dy * dy
  const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function bbox(a: Ann): Rect {
  if (a.kind === 'pen' && a.pts?.length) {
    const xs = a.pts.map((p) => p.x), ys = a.pts.map((p) => p.y)
    const x = Math.min(...xs), y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  return norm(a.a, a.b)
}

/** 鼠标点在这个标注上了吗。空心的(框、椭圆、箭头、画笔)只认线条附近,免得在框里面画不了新的。 */
export function hit(a: Ann, p: Pt): boolean {
  const tol = 6 + STROKE[a.size]
  const r = bbox(a)
  switch (a.kind) {
    case 'text':
    case 'mosaic':
      return inside(r, p, 4)
    case 'rect': {
      if (!inside(r, p, tol)) return false
      const inner = { x: r.x + tol, y: r.y + tol, w: r.w - 2 * tol, h: r.h - 2 * tol }
      return inner.w <= 0 || inner.h <= 0 || !inside(inner, p)
    }
    case 'ellipse': {
      const rx = r.w / 2, ry = r.h / 2
      if (rx < 1 || ry < 1) return inside(r, p, tol)
      const cx = r.x + rx, cy = r.y + ry
      const d = Math.hypot((p.x - cx) / rx, (p.y - cy) / ry)
      return Math.abs(d - 1) * Math.min(rx, ry) <= tol
    }
    case 'arrow':
      return distSeg(p, a.a, a.b) <= tol
    case 'pen': {
      const pts = a.pts ?? []
      for (let i = 1; i < pts.length; i++) if (distSeg(p, pts[i - 1], pts[i]) <= tol) return true
      return pts.length === 1 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol
    }
  }
}

/** 从前往后找(后画的在上面) */
export function hitAny(anns: Ann[], p: Pt): Ann | null {
  for (let i = anns.length - 1; i >= 0; i--) if (hit(anns[i], p)) return anns[i]
  return null
}

export function moved(a: Ann, dx: number, dy: number): Ann {
  const m = (p: Pt) => ({ x: p.x + dx, y: p.y + dy })
  return { ...a, a: m(a.a), b: m(a.b), pts: a.pts?.map(m) }
}

/** 太小的(手抖点了一下)不算一个标注 */
export function meaningful(a: Ann): boolean {
  if (a.kind === 'text') return !!a.text?.trim()
  if (a.kind === 'pen') return (a.pts?.length ?? 0) >= 2
  const r = bbox(a)
  return a.kind === 'arrow' ? Math.hypot(r.w, r.h) >= 6 : r.w >= 4 && r.h >= 4
}

export function textFont(size: Size): string { return `600 ${FONT[size]}px ${FONT_FAMILY}` }

/** 量文字的框(写进 b),换行按 \n */
export function measureText(ctx: Pick<CanvasRenderingContext2D, 'font' | 'measureText'>, text: string, size: Size): { w: number; h: number } {
  ctx.font = textFont(size)
  const lines = text.split('\n')
  const w = Math.max(1, ...lines.map((l) => ctx.measureText(l).width))
  return { w: Math.ceil(w), h: Math.ceil(lines.length * FONT[size] * LINE_H) }
}

/** 画一个标注。ctx 的坐标系已经是屏幕逻辑点;img + k 给马赛克取原图像素用。 */
export function drawAnn(ctx: CanvasRenderingContext2D, a: Ann, img: CanvasImageSource, k: number): void {
  const lw = STROKE[a.size]
  ctx.save()
  ctx.strokeStyle = a.color
  ctx.fillStyle = a.color
  ctx.lineWidth = lw
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const r = norm(a.a, a.b)
  switch (a.kind) {
    case 'rect':
      ctx.strokeRect(r.x, r.y, r.w, r.h)
      break
    case 'ellipse':
      ctx.beginPath()
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w / 2, 0.5), Math.max(r.h / 2, 0.5), 0, 0, Math.PI * 2)
      ctx.stroke()
      break
    case 'arrow': {
      const { a: s, b: e } = a
      const ang = Math.atan2(e.y - s.y, e.x - s.x)
      const head = 10 + lw * 2.6
      const len = Math.hypot(e.x - s.x, e.y - s.y)
      const back = Math.min(head * 0.8, len)
      ctx.beginPath()
      ctx.moveTo(s.x, s.y)
      ctx.lineTo(e.x - Math.cos(ang) * back, e.y - Math.sin(ang) * back)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(e.x, e.y)
      ctx.lineTo(e.x - head * Math.cos(ang - 0.42), e.y - head * Math.sin(ang - 0.42))
      ctx.lineTo(e.x - head * Math.cos(ang + 0.42), e.y - head * Math.sin(ang + 0.42))
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'pen': {
      const pts = a.pts ?? []
      if (!pts.length) break
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2, my = (pts[i].y + pts[i + 1].y) / 2
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my)
      }
      const last = pts[pts.length - 1]
      ctx.lineTo(last.x, last.y)
      ctx.stroke()
      break
    }
    case 'text': {
      ctx.font = textFont(a.size)
      ctx.textBaseline = 'top'
      const lines = (a.text ?? '').split('\n')
      // 白字配深描边、深字配浅描边,放在什么背景上都看得清
      ctx.lineWidth = 3
      ctx.strokeStyle = a.color === '#ffffff' || a.color === '#ffcc00' ? 'rgba(0,0,0,.55)' : 'rgba(255,255,255,.75)'
      lines.forEach((l, i) => {
        const y = a.a.y + i * FONT[a.size] * LINE_H
        ctx.strokeText(l, a.a.x, y)
        ctx.fillText(l, a.a.x, y)
      })
      break
    }
    case 'mosaic': {
      if (r.w < 1 || r.h < 1) break
      const B = MOSAIC[a.size]
      const cw = Math.max(1, Math.ceil(r.w / B)), chh = Math.max(1, Math.ceil(r.h / B))
      const off = document.createElement('canvas')
      off.width = cw; off.height = chh
      const o = off.getContext('2d')
      if (!o) break
      o.drawImage(img, r.x * k, r.y * k, r.w * k, r.h * k, 0, 0, cw, chh)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(off, 0, 0, cw, chh, r.x, r.y, cw * B, chh * B)
      break
    }
  }
  ctx.restore()
}

/** 工具条放哪:选框下方右对齐;下面放不下放上面;都不行放选框里面底部。 */
export function toolbarPos(sel: Rect, W: number, H: number, tw: number, th: number): Pt {
  const gap = 8
  let y = sel.y + sel.h + gap
  if (y + th > H - 4) y = sel.y - th - gap
  if (y < 4) y = sel.y + sel.h - th - gap
  let x = sel.x + sel.w - tw
  x = Math.min(Math.max(x, 4), W - tw - 4)
  return { x, y: Math.min(Math.max(y, 4), H - th - 4) }
}

/** 选框的 8 个拉手 */
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
export const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

export function handlePt(r: Rect, h: Handle): Pt {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2
  const x = h.includes('w') ? r.x : h.includes('e') ? r.x + r.w : cx
  const y = h.includes('n') ? r.y : h.includes('s') ? r.y + r.h : cy
  return { x, y }
}

export function hitHandle(r: Rect, p: Pt): Handle | null {
  for (const h of HANDLES) { const q = handlePt(r, h); if (Math.abs(p.x - q.x) <= 7 && Math.abs(p.y - q.y) <= 7) return h }
  return null
}

/** 拖拉手改选框(拖过头会翻过来,和截图工具一样) */
export function resizeBy(r: Rect, h: Handle, p: Pt): Rect {
  let x1 = r.x, y1 = r.y, x2 = r.x + r.w, y2 = r.y + r.h
  if (h.includes('w')) x1 = p.x
  if (h.includes('e')) x2 = p.x
  if (h.includes('n')) y1 = p.y
  if (h.includes('s')) y2 = p.y
  return norm({ x: x1, y: y1 }, { x: x2, y: y2 })
}

export const HANDLE_CURSOR: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' }
