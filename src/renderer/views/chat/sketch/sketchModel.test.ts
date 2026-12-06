import { describe, it, expect } from 'vitest'
import { startShape, extendShape, isEmptyShape, normRect, arrowHead, drawShapes, type Shape } from './sketchModel'

describe('sketchModel', () => {
  it('画笔累积点,形状只更新终点,文字不受拖动影响', () => {
    let pen = startShape('pen', '#000', { x: 1, y: 1 })
    pen = extendShape(extendShape(pen, { x: 2, y: 2 }), { x: 3, y: 3 })
    expect(pen).toMatchObject({ kind: 'pen', pts: [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }] })
    const r = extendShape(startShape('rect', '#000', { x: 0, y: 0 }), { x: 9, y: 4 })
    expect(r).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 9, y: 4 } })
    const t = startShape('text', '#000', { x: 5, y: 5 })
    expect(extendShape(t, { x: 50, y: 50 })).toBe(t)
  })

  it('点一下不留痕:没拖动的形状、空文字、只有一个点的笔画都算空', () => {
    expect(isEmptyShape(startShape('pen', '#000', { x: 0, y: 0 }))).toBe(true)
    expect(isEmptyShape(startShape('rect', '#000', { x: 0, y: 0 }))).toBe(true)
    expect(isEmptyShape(startShape('text', '#000', { x: 0, y: 0 }))).toBe(true)
    expect(isEmptyShape({ kind: 'text', color: '#000', size: 16, at: { x: 0, y: 0 }, text: 'hi' })).toBe(false)
    expect(isEmptyShape(extendShape(startShape('rect', '#000', { x: 0, y: 0 }), { x: 40, y: 20 }))).toBe(false)
  })

  it('往左上拖也能画出矩形', () => {
    expect(normRect({ x: 50, y: 40 }, { x: 10, y: 10 })).toEqual({ x: 10, y: 10, w: 40, h: 30 })
  })

  it('箭头头在终点那一侧,线很短时也有个看得见的头', () => {
    const [h1, h2] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 })
    expect(h1.x).toBeLessThan(100)
    expect(h2.x).toBeLessThan(100)
    expect(Math.sign(h1.y)).toBe(-Math.sign(h2.y))
    const [s1] = arrowHead({ x: 0, y: 0 }, { x: 3, y: 0 })
    expect(Math.hypot(3 - s1.x, -s1.y)).toBeGreaterThan(4)
  })

  it('drawShapes 把每种形状都画出去', () => {
    const calls: string[] = []
    const ctx = new Proxy({} as CanvasRenderingContext2D, {
      get: (_t, k: string) => (typeof k === 'string' && ['lineCap', 'lineJoin', 'strokeStyle', 'fillStyle', 'lineWidth', 'font', 'textBaseline'].includes(k)
        ? undefined : (...a: unknown[]) => { calls.push(`${k}(${a.join(',')})`) }),
      set: () => true,
    })
    const shapes: Shape[] = [
      { kind: 'pen', color: '#000', w: 2, pts: [{ x: 0, y: 0 }, { x: 5, y: 5 }] },
      { kind: 'rect', color: '#000', w: 2, a: { x: 0, y: 0 }, b: { x: 10, y: 10 } },
      { kind: 'ellipse', color: '#000', w: 2, a: { x: 0, y: 0 }, b: { x: 10, y: 10 } },
      { kind: 'arrow', color: '#000', w: 2, a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
      { kind: 'text', color: '#000', size: 16, at: { x: 2, y: 3 }, text: '第一行\n第二行' },
    ]
    drawShapes(ctx, shapes)
    expect(calls.filter(c => c.startsWith('stroke('))).toHaveLength(4)
    expect(calls).toContain('rect(0,0,10,10)')
    expect(calls.filter(c => c.startsWith('fillText('))).toEqual(['fillText(第一行,2,3)', 'fillText(第二行,2,24.6)'])
  })
})
