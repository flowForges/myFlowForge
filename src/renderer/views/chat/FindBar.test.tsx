import { render, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { createRef } from 'react'
import type { ChatMessage } from '@shared/types'
import { FindBar, openFindInSession } from './FindBar'

const m = (id: string, who: 'user' | 'ai', text: string, tools?: ChatMessage['tools']): ChatMessage => ({ id, who, text, ts: '', tools } as ChatMessage)
const msgs = [
  m('1', 'user', '部署脚本报错'),
  m('2', 'ai', '看了部署日志', [{ id: 't', title: 'Bash', status: 'ok', output: '部署 部署' }]),
  m('3', 'ai', '部署好了'),
]
const setup = (resetKey = '/w::s1') => {
  const ensureShown = vi.fn()
  const scrollRef = createRef<HTMLDivElement>()
  const r = render(<div ref={scrollRef}><FindBar messages={msgs} scrollRef={scrollRef} ensureShown={ensureShown} resetKey={resetKey} /></div>)
  return { ...r, ensureShown, scrollRef }
}
const input = (c: HTMLElement) => c.querySelector('.find-input') as HTMLInputElement
const count = (c: HTMLElement) => c.querySelector('.find-count')?.textContent

describe('FindBar', () => {
  it('平时不显示;⌘F 的事件打开它', () => {
    const { container } = setup()
    expect(container.querySelector('.find-bar')).toBeNull()
    act(() => openFindInSession())
    expect(container.querySelector('.find-bar')).not.toBeNull()
  })

  it('数正文里的命中,回车 / ↓ 下一处、Shift+回车 / ↑ 上一处,首尾循环;让目标消息进窗口', () => {
    const { container, ensureShown } = setup()
    act(() => openFindInSession())
    fireEvent.change(input(container), { target: { value: '部署' } })
    expect(count(container)).toBe('1 / 3')
    expect(ensureShown).toHaveBeenLastCalledWith(0)
    fireEvent.keyDown(input(container), { key: 'Enter' })
    expect(count(container)).toBe('2 / 3')
    expect(ensureShown).toHaveBeenLastCalledWith(1)
    fireEvent.keyDown(input(container), { key: 'ArrowDown' })
    fireEvent.keyDown(input(container), { key: 'ArrowDown' })
    expect(count(container)).toBe('1 / 3')
    fireEvent.keyDown(input(container), { key: 'Enter', shiftKey: true })
    expect(count(container)).toBe('3 / 3')
    fireEvent.keyDown(input(container), { key: 'ArrowUp' })
    expect(count(container)).toBe('2 / 3')
  })

  it('「含工具输出」把工具里的也算上;没有命中显示 0', () => {
    const { container } = setup()
    act(() => openFindInSession('部署'))
    expect(count(container)).toBe('1 / 3')
    fireEvent.click(container.querySelector('.find-tools')!)
    expect(count(container)).toBe('1 / 5')
    fireEvent.change(input(container), { target: { value: '没有的词' } })
    expect(count(container)).toBe('0')
    expect(container.querySelector('.find-count')?.classList.contains('none')).toBe(true)
  })

  it('Esc 关掉;换会话也关掉', () => {
    const { container, rerender, scrollRef, ensureShown } = setup()
    act(() => openFindInSession('部署'))
    fireEvent.keyDown(input(container), { key: 'Escape' })
    expect(container.querySelector('.find-bar')).toBeNull()
    act(() => openFindInSession('部署'))
    rerender(<div ref={scrollRef}><FindBar messages={msgs} scrollRef={scrollRef} ensureShown={ensureShown} resetKey="/w::s2" /></div>)
    expect(container.querySelector('.find-bar')).toBeNull()
  })

  it('要在别的会话里打开:当前会话不理,切到那个会话时带着词打开', () => {
    const { container, rerender, scrollRef, ensureShown } = setup('/w::s1')
    act(() => openFindInSession('部署', '/w::s2'))
    expect(container.querySelector('.find-bar')).toBeNull()
    rerender(<div ref={scrollRef}><FindBar messages={msgs} scrollRef={scrollRef} ensureShown={ensureShown} resetKey="/w::s2" /></div>)
    expect(container.querySelector('.find-bar')).not.toBeNull()
    expect(input(container).value).toBe('部署')
    // 只用一次:再切回来不会又自己打开
    rerender(<div ref={scrollRef}><FindBar messages={msgs} scrollRef={scrollRef} ensureShown={ensureShown} resetKey="/w::s1" /></div>)
    rerender(<div ref={scrollRef}><FindBar messages={msgs} scrollRef={scrollRef} ensureShown={ensureShown} resetKey="/w::s2" /></div>)
    expect(container.querySelector('.find-bar')).toBeNull()
  })

  it('已经在那个会话里:直接打开', () => {
    const { container } = setup('/w::s1')
    act(() => openFindInSession('部署', '/w::s1'))
    expect(input(container).value).toBe('部署')
  })
})
