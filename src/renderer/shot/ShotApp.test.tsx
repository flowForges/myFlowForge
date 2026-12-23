import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ShotInit } from '@shared/shotArg'
import { ShotApp, type ShotApi } from './ShotApp'

function setup() {
  let push: (i: ShotInit) => void = () => {}
  const api: ShotApi = { onInit: (cb) => { push = cb; return () => {} }, ready: vi.fn(async () => {}), done: vi.fn(async () => {}) }
  ;(URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:x'
  const r = render(<ShotApp api={api} />)
  act(() => push({ image: new Uint8Array([1]), width: 1000, height: 800, windows: [{ x: 100, y: 100, w: 300, h: 200, name: '终端' }] }))
  const root = r.container.querySelector('.shot-root') as HTMLElement
  return { api, root, r }
}

describe('ShotApp', () => {
  it('鼠标停在窗口上显示它的名字,单击就框住它,出工具条', () => {
    const { root, r } = setup()
    fireEvent.pointerMove(root, { clientX: 150, clientY: 150 })
    expect(screen.getByText('终端')).toBeTruthy()
    fireEvent.pointerDown(root, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
    fireEvent.pointerUp(root, { button: 0, clientX: 150, clientY: 150, pointerId: 1 })
    expect(r.container.querySelector('.shot-bar')).toBeTruthy()
    expect(screen.getByText('300 × 200')).toBeTruthy()
    expect(screen.getByText('发给 AI')).toBeTruthy()
  })
  it('拖出一块区域;右键重新框选;Esc 取消', () => {
    const { api, root, r } = setup()
    fireEvent.pointerDown(root, { button: 0, clientX: 500, clientY: 400, pointerId: 1 })
    fireEvent.pointerMove(root, { clientX: 600, clientY: 450, pointerId: 1 })
    fireEvent.pointerUp(root, { button: 0, clientX: 600, clientY: 450, pointerId: 1 })
    expect(screen.getByText('100 × 50')).toBeTruthy()
    fireEvent.contextMenu(root)
    expect(r.container.querySelector('.shot-bar')).toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(api.done).toHaveBeenCalledWith({ action: 'cancel' })
  })
})
