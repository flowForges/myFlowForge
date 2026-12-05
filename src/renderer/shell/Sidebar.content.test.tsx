import { render, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { Sidebar } from './Sidebar'
import type { AgentState, ChatSession, ContentSearchHit } from '@shared/types'

const now = Date.now()
const sess = (id: string, title: string): ChatSession => ({ id, title, mode: 'chat', createdAt: now, lastMessageAt: now } as ChatSession)
const groups = [{ key: 'all', label: '全部', items: [
  { id: '/a', name: 'alpha', sub: '', status: 'idle' as AgentState },
  { id: '/b', name: 'beta', sub: '', status: 'idle' as AgentState },
] }]
const sessionsByWs = { '/a': [sess('a1', '修复登录')], '/b': [sess('b1', '整理笔记')] }
const hit = (ws: string, sid: string, extra: Partial<ContentSearchHit> = {}): ContentSearchHit =>
  ({ workspacePath: ws, sessionId: sid, count: 3, who: 'ai', pre: '我看了 ', match: 'token', post: ' 刷新逻辑', mtime: now, ...extra })
const base = { groups, activeId: '/a', onSelect: vi.fn(), onNew: vi.fn(), collapsed: false, sessionsByWs }

const type = (container: HTMLElement, v: string) => {
  const input = container.querySelector('.sb-search input') as HTMLInputElement
  fireEvent.change(input, { target: { value: v } })
}

afterEach(() => { vi.useRealTimers() })

describe('Sidebar · 对话内容', () => {
  it('停手 0.3 秒后才搜,传所有未归档工作区;结果显示几处、你/AI、命中词', async () => {
    vi.useFakeTimers()
    const searchContent = vi.fn(async () => [hit('/b', 'b1'), hit('/a', 'gone')])
    const { container } = render(<Sidebar {...base} searchContent={searchContent} />)
    type(container, 'tok')
    type(container, 'token')
    expect(searchContent).not.toHaveBeenCalled()
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(searchContent).toHaveBeenCalledTimes(1)
    expect(searchContent).toHaveBeenCalledWith(['/a', '/b'], 'token')
    const rows = [...container.querySelectorAll('.sb-hit')]
    // 对不上会话的那条(/a gone)不显示
    expect(rows).toHaveLength(1)
    expect(rows[0].querySelector('.sb-recent-title')?.textContent).toBe('整理笔记')
    expect(rows[0].querySelector('.sb-hit-n')?.textContent).toBe('3 处')
    expect(rows[0].querySelector('.sb-hit-who')?.textContent).toBe('AI')
    expect(rows[0].querySelector('mark')?.textContent).toBe('token')
  })

  it('一个字不搜', async () => {
    vi.useFakeTimers()
    const searchContent = vi.fn(async () => [])
    const { container } = render(<Sidebar {...base} searchContent={searchContent} />)
    type(container, 't')
    await act(async () => { vi.advanceTimersByTime(1000) })
    expect(searchContent).not.toHaveBeenCalled()
  })

  it('点结果:带着搜索词打开那个会话', async () => {
    vi.useFakeTimers()
    const onOpenContentHit = vi.fn()
    const { container } = render(<Sidebar {...base} searchContent={async () => [hit('/b', 'b1')]} onOpenContentHit={onOpenContentHit} />)
    type(container, ' token ')
    await act(async () => { vi.advanceTimersByTime(300) })
    fireEvent.click(container.querySelector('.sb-hit')!)
    expect(onOpenContentHit).toHaveBeenCalledWith('/b', 'b1', 'token')
  })

  it('超过 20 个会话先显示 20 个,「再显示」放出更多', async () => {
    vi.useFakeTimers()
    const many = Array.from({ length: 25 }, (_, i) => sess(`s${i}`, `会话 ${i}`))
    const hits = many.map(s => hit('/a', s.id))
    const { container } = render(<Sidebar {...base} sessionsByWs={{ '/a': many, '/b': [] }} searchContent={async () => hits} />)
    type(container, 'token')
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(container.querySelectorAll('.sb-hit')).toHaveLength(20)
    const more = container.querySelector('.sb-more') as HTMLButtonElement
    expect(more.textContent).toBe('再显示 5 个')
    fireEvent.click(more)
    expect(container.querySelectorAll('.sb-hit')).toHaveLength(25)
    expect(container.querySelector('.sb-more')).toBeNull()
  })

  it('还在搜的时候不说「没有找到」', async () => {
    vi.useFakeTimers()
    const { container } = render(<Sidebar {...base} searchContent={async () => []} />)
    type(container, 'zzzz')
    expect(container.querySelector('.sb-state')).toBeNull()
    await act(async () => { vi.advanceTimersByTime(300) })
    expect(container.querySelector('.sb-state')?.textContent).toContain('没有找到')
  })
})
