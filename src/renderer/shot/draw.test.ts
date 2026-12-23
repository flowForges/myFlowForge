import { describe, expect, it } from 'vitest'
import { hit, hitAny, hitHandle, meaningful, moved, norm, resizeBy, toolbarPos, clampRect, type Ann } from './draw'

const ann = (p: Partial<Ann>): Ann => ({ id: 1, kind: 'rect', color: '#f00', size: 1, a: { x: 100, y: 100 }, b: { x: 200, y: 160 }, ...p })

describe('shot draw geometry', () => {
  it('空心框只认边线,框里面还能画新的', () => {
    const r = ann({})
    expect(hit(r, { x: 100, y: 130 })).toBe(true)
    expect(hit(r, { x: 150, y: 130 })).toBe(false)
    expect(hit(ann({ kind: 'mosaic' }), { x: 150, y: 130 })).toBe(true)
  })
  it('箭头 / 画笔按线段距离命中', () => {
    expect(hit(ann({ kind: 'arrow' }), { x: 150, y: 131 })).toBe(true)
    expect(hit(ann({ kind: 'arrow' }), { x: 150, y: 100 })).toBe(false)
    const pen = ann({ kind: 'pen', pts: [{ x: 0, y: 0 }, { x: 50, y: 0 }] })
    expect(hit(pen, { x: 25, y: 3 })).toBe(true)
    expect(hit(pen, { x: 25, y: 40 })).toBe(false)
  })
  it('后画的在上面', () => {
    const a = ann({ id: 1, kind: 'mosaic' }), b = ann({ id: 2, kind: 'mosaic' })
    expect(hitAny([a, b], { x: 150, y: 130 })?.id).toBe(2)
  })
  it('移动 / 太小的不算', () => {
    expect(moved(ann({}), 10, 5).a).toEqual({ x: 110, y: 105 })
    expect(meaningful(ann({ b: { x: 101, y: 101 } }))).toBe(false)
    expect(meaningful(ann({ kind: 'text', text: '  ' }))).toBe(false)
  })
  it('选框拉手:拖过头翻过来', () => {
    const r = norm({ x: 10, y: 10 }, { x: 110, y: 60 })
    expect(hitHandle(r, { x: 110, y: 60 })).toBe('se')
    expect(resizeBy(r, 'e', { x: 0, y: 0 })).toEqual({ x: 0, y: 10, w: 10, h: 50 })
    expect(clampRect({ x: -5, y: 990, w: 100, h: 100 }, 1000, 1000)).toEqual({ x: 0, y: 900, w: 100, h: 100 })
  })
  it('工具条:下方放不下就放上方', () => {
    expect(toolbarPos({ x: 100, y: 100, w: 500, h: 200 }, 1000, 800, 400, 40)).toEqual({ x: 200, y: 308 })
    expect(toolbarPos({ x: 100, y: 500, w: 500, h: 290 }, 1000, 800, 400, 40).y).toBe(452)
  })
})
