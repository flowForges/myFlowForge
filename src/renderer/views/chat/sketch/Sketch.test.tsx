import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'
import { Sketch } from './Sketch'

// jsdom 没有真的 canvas:给一个够用的假 2D 上下文,画的内容由 sketchModel.test 保证。
const calls: string[] = []
beforeEach(() => {
  calls.length = 0
  HTMLCanvasElement.prototype.getContext = vi.fn(() => new Proxy({}, {
    get: (_t, k: string) => (['save', 'restore', 'setTransform', 'fillRect', 'drawImage', 'beginPath', 'moveTo', 'lineTo', 'rect', 'ellipse', 'stroke', 'fill', 'fillText'].includes(k)
      ? (...a: unknown[]) => { calls.push(`${k}(${a.join(',')})`) } : undefined),
    set: () => true,
  })) as never
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,SKETCH') as never
  HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0, toJSON: () => ({}) })) as never
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, value: 400 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, value: 300 })
})

const draw = (c: HTMLElement, from = [20, 20], to = [120, 90]) => {
  const cv = c.querySelector('canvas')!
  cv.setPointerCapture = vi.fn()
  fireEvent.pointerDown(cv, { clientX: from[0], clientY: from[1] })
  fireEvent.pointerMove(cv, { clientX: to[0], clientY: to[1] })
  fireEvent.pointerUp(cv)
}

describe('Sketch', () => {
  it('画一笔后「添加到对话」给出 PNG 的 base64(不带 data: 前缀)', async () => {
    const onDone = vi.fn()
    const { container } = render(<Sketch onDone={onDone} onClose={vi.fn()} />)
    expect((container.querySelector('[data-act="clear"]') as HTMLButtonElement).disabled).toBe(true)
    draw(container)
    expect((container.querySelector('[data-act="clear"]') as HTMLButtonElement).disabled).toBe(false)
    await act(async () => { fireEvent.click(container.querySelector('.sk-btn.pri') as HTMLElement) })
    await act(async () => { await new Promise(r => requestAnimationFrame(r)) })
    expect(onDone).toHaveBeenCalledWith('SKETCH')
  })

  it('点一下不留痕(没拖动的形状不进画面)', () => {
    const { container } = render(<Sketch onDone={vi.fn()} onClose={vi.fn()} />)
    const cv = container.querySelector('canvas')!
    cv.setPointerCapture = vi.fn()
    fireEvent.pointerDown(cv, { clientX: 10, clientY: 10 })
    fireEvent.pointerUp(cv)
    expect((container.querySelector('[data-act="clear"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('撤销 / 重做 / 清空', () => {
    const { container } = render(<Sketch onDone={vi.fn()} onClose={vi.fn()} />)
    const undo = () => container.querySelector('[data-act="undo"]') as HTMLButtonElement
    const redo = () => container.querySelector('[data-act="redo"]') as HTMLButtonElement
    expect(undo().disabled).toBe(true)
    draw(container)
    draw(container, [30, 30], [80, 80])
    expect(undo().disabled).toBe(false)
    fireEvent.click(undo())
    expect(redo().disabled).toBe(false)
    fireEvent.click(redo())
    expect(redo().disabled).toBe(true)
    fireEvent.click(container.querySelector('[data-act="clear"]') as HTMLElement)
    expect(undo().disabled).toBe(true)
  })

  it('文字工具:点一下出输入框,回车落字', () => {
    const { container } = render(<Sketch onDone={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(container.querySelector('[data-tool="text"]') as HTMLElement)
    fireEvent.pointerDown(container.querySelector('canvas')!, { clientX: 40, clientY: 50 })
    const ta = container.querySelector('.sk-text-in') as HTMLTextAreaElement
    expect(ta).not.toBeNull()
    fireEvent.change(ta, { target: { value: '按钮放这里' } })
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(container.querySelector('.sk-text-in')).toBeNull()
    expect(calls.some(c => c.startsWith('fillText(按钮放这里'))).toBe(true)
  })

  it('换工具和颜色会标在按钮上', () => {
    const { container } = render(<Sketch onDone={vi.fn()} onClose={vi.fn()} />)
    expect(container.querySelector('[data-tool="pen"]')?.className).toContain('on')
    fireEvent.click(container.querySelector('[data-tool="arrow"]') as HTMLElement)
    expect(container.querySelector('[data-tool="arrow"]')?.className).toContain('on')
    expect(container.querySelector('[data-tool="pen"]')?.className).not.toContain('on')
    fireEvent.click(container.querySelector('[data-color="#e5484d"]') as HTMLElement)
    expect(container.querySelector('[data-color="#e5484d"]')?.className).toContain('on')
  })

  it('Esc 关闭;正在打字时 Esc 只收输入框', () => {
    const onClose = vi.fn()
    const { container } = render(<Sketch onDone={vi.fn()} onClose={onClose} />)
    fireEvent.click(container.querySelector('[data-tool="text"]') as HTMLElement)
    fireEvent.pointerDown(container.querySelector('canvas')!, { clientX: 10, clientY: 10 })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(container.querySelector('.sk-text-in')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
  })
})
