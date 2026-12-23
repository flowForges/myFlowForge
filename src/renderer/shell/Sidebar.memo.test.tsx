import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import type { ChatSession } from '@shared/types'

// sessionBadge 每画一行会话(按工作区 / 会话行)就调一次 —— 拿它数「这次重渲画了几行」。
const { badgeSpy } = vi.hoisted(() => ({ badgeSpy: vi.fn() }))
vi.mock('./sessionBadge', async (orig) => {
  const m = await orig<typeof import('./sessionBadge')>()
  return { sessionBadge: (s: ChatSession) => { badgeSpy(s.id); return m.sessionBadge(s) } }
})
import { Sidebar, type SidebarProps } from './Sidebar'

const N = 60
const mk = (): ChatSession[] => Array.from({ length: N }, (_, i) => ({ id: `s${i}`, title: `会话 ${i}`, mode: 'chat', createdAt: 1_000 + i, lastMessageAt: Date.now() - 3 * 86_400_000 }))
const props = (over: Partial<SidebarProps> = {}): SidebarProps => ({
  groups: [{ key: 'all', label: '', items: [{ id: '/ws', name: 'ws', sub: '', status: 'wait' }] }],
  activeId: '/ws', onSelect: () => {}, onNew: () => {}, collapsed: false,
  activeSessionId: 's1', onSwitchSession: () => {}, onToggleExpand: () => {}, onCloseSession: () => {}, onRenameSession: () => {},
  // ★每次都是新的 Set / 新的会话对象 / 新的闭包 —— 和 App 每次重渲递下来的一样
  expandedIds: new Set(['/ws']), sessionsByWs: { '/ws': mk() }, runningSessionIds: new Set(), unread: new Set(),
  ...over,
})

describe('Sidebar 会话行 memo', () => {
  beforeEach(() => badgeSpy.mockClear())

  it('上层无关重渲(新 Set / 新会话对象 / 新闭包)不重画任何会话行', () => {
    const { rerender } = render(<Sidebar {...props()} />)
    expect(badgeSpy).toHaveBeenCalledTimes(N)
    badgeSpy.mockClear()
    rerender(<Sidebar {...props({ onSwitchSession: () => {}, onCloseSession: () => {} })} />)
    expect(badgeSpy).not.toHaveBeenCalled()
  })

  it('切会话只重画选中变了的那两行,且高亮跟过去', () => {
    const { rerender, container } = render(<Sidebar {...props()} />)
    badgeSpy.mockClear()
    rerender(<Sidebar {...props({ activeSessionId: 's5' })} />)
    expect(badgeSpy.mock.calls.map(c => c[0]).sort()).toEqual(['s1', 's5'])
    const on = container.querySelectorAll('.ws-sess.on')
    expect(on).toHaveLength(1)
    expect(on[0].textContent).toContain('会话 5')
  })

  it('标题 / 时间 / 运行状态变了照样更新', () => {
    const { rerender, container } = render(<Sidebar {...props()} />)
    const ss = mk(); ss[3] = { ...ss[3], title: '改过的名字', lastMessageAt: Date.now() }
    rerender(<Sidebar {...props({ sessionsByWs: { '/ws': ss }, runningSessionIds: new Set(['s7']) })} />)
    const rows = container.querySelectorAll('.ws-sess')
    expect(rows[3].textContent).toContain('改过的名字')
    expect(rows[3].querySelector('.ws-sess-time')?.textContent).toBe('刚刚')
    expect(rows[7].classList.contains('is-running')).toBe(true)
  })

  it('回调走最新的那一个(行被 memo 挡住也不会调到旧闭包)', () => {
    const first = vi.fn(), latest = vi.fn()
    const { rerender, container } = render(<Sidebar {...props({ onSwitchSession: first })} />)
    rerender(<Sidebar {...props({ onSwitchSession: latest })} />)
    fireEvent.click(container.querySelectorAll('.ws-sess')[4])
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledWith('/ws', 's4')
  })

  it('「最近」视图:上层无关重渲不重画行,切会话高亮跟过去', () => {
    const { rerender, container } = render(<Sidebar {...props({ view: 'recent' })} />)
    const before = container.querySelectorAll('.sb-recent')
    rerender(<Sidebar {...props({ view: 'recent', activeSessionId: 's9', onSwitchSession: () => {} })} />)
    const after = container.querySelectorAll('.sb-recent')
    expect(after).toHaveLength(before.length)
    const on = container.querySelectorAll('.sb-recent.on')
    expect(on).toHaveLength(1)
    expect(on[0].textContent).toContain('会话 9')
  })

  it('「最近」视图:点行调的是最新的回调', () => {
    const first = vi.fn(), latest = vi.fn()
    const { rerender, container } = render(<Sidebar {...props({ view: 'recent', onSwitchSession: first })} />)
    rerender(<Sidebar {...props({ view: 'recent', onSwitchSession: latest })} />)
    const row = [...container.querySelectorAll('.sb-recent')].find(b => b.textContent?.includes('会话 2 '))
      ?? [...container.querySelectorAll('.sb-recent')].find(b => b.getAttribute('title')?.startsWith('会话 2 '))
    fireEvent.click(row!)
    expect(first).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledWith('/ws', 's2')
  })
})
