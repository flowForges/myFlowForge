/**
 * 绘图(草图)的纯数据模型 —— 不碰 DOM,好测。
 * 画的东西存成一串形状,每次重绘整张;撤销 = 去掉最后一个形状,所以不需要保存位图快照。
 */
export type SketchTool = 'pen' | 'rect' | 'ellipse' | 'arrow' | 'text'

export interface Pt { x: number; y: number }

export type Shape =
  | { kind: 'pen'; color: string; w: number; pts: Pt[] }
  | { kind: 'rect'; color: string; w: number; a: Pt; b: Pt }
  | { kind: 'ellipse'; color: string; w: number; a: Pt; b: Pt }
  | { kind: 'arrow'; color: string; w: number; a: Pt; b: Pt }
  | { kind: 'text'; color: string; size: number; at: Pt; text: string }

/** 画笔粗细(线宽)。文字按这个推出字号。 */
export const STROKE_W = 2.5
export const TEXT_SIZE = 16

export function startShape(tool: SketchTool, color: string, at: Pt): Shape {
  switch (tool) {
    case 'pen': return { kind: 'pen', color, w: STROKE_W, pts: [at] }
    case 'text': return { kind: 'text', color, size: TEXT_SIZE, at, text: '' }
    default: return { kind: tool, color, w: STROKE_W, a: at, b: at }
  }
}

/** 拖动时更新最后一个形状(不改原对象,方便 React 比较)。 */
export function extendShape(s: Shape, at: Pt): Shape {
  if (s.kind === 'pen') return { ...s, pts: [...s.pts, at] }
  if (s.kind === 'text') return s
  return { ...s, b: at }
}

/** 一点没动过的形状不留下(点一下不该留个 0 像素的方块;空文字同理)。 */
export function isEmptyShape(s: Shape): boolean {
  if (s.kind === 'pen') return s.pts.length < 2
  if (s.kind === 'text') return s.text.trim() === ''
  return Math.abs(s.a.x - s.b.x) < 2 && Math.abs(s.a.y - s.b.y) < 2
}

/** 左上角 + 宽高(往任意方向拖都要能画)。 */
export function normRect(a: Pt, b: Pt): { x: number; y: number; w: number; h: number } {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

/** 箭头两撇的端点(头在 b)。线太短时也给一个能看见的头。 */
export function arrowHead(a: Pt, b: Pt, size = 12): [Pt, Pt] {
  const ang = Math.atan2(b.y - a.y, b.x - a.x)
  const d = Math.max(8, Math.min(size, Math.hypot(b.x - a.x, b.y - a.y) * 0.4))
  const w = 0.42
  return [
    { x: b.x - d * Math.cos(ang - w), y: b.y - d * Math.sin(ang - w) },
    { x: b.x - d * Math.cos(ang + w), y: b.y - d * Math.sin(ang + w) },
  ]
}

/** 把一串形状画到 2D 画布上。背景由调用方负责(白底或那张图)。 */
export function drawShapes(ctx: CanvasRenderingContext2D, shapes: readonly Shape[]): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const s of shapes) {
    ctx.strokeStyle = s.kind === 'text' ? s.color : s.color
    ctx.fillStyle = s.color
    if (s.kind !== 'text') ctx.lineWidth = s.w
    ctx.beginPath()
    if (s.kind === 'pen') {
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
      ctx.stroke()
    } else if (s.kind === 'rect') {
      const r = normRect(s.a, s.b)
      ctx.rect(r.x, r.y, r.w, r.h)
      ctx.stroke()
    } else if (s.kind === 'ellipse') {
      const r = normRect(s.a, s.b)
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
      ctx.stroke()
    } else if (s.kind === 'arrow') {
      ctx.moveTo(s.a.x, s.a.y)
      ctx.lineTo(s.b.x, s.b.y)
      const [h1, h2] = arrowHead(s.a, s.b)
      ctx.moveTo(h1.x, h1.y); ctx.lineTo(s.b.x, s.b.y); ctx.lineTo(h2.x, h2.y)
      ctx.stroke()
    } else {
      ctx.font = `600 ${s.size}px -apple-system, "PingFang SC", sans-serif`
      ctx.textBaseline = 'top'
      s.text.split('\n').forEach((line, i) => ctx.fillText(line, s.at.x, s.at.y + i * s.size * 1.35))
    }
  }
}
