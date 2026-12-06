import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { Sidebar, FOCUS_SIDEBAR_SEARCH } from './Sidebar'
import type { AgentState, ChatSession } from '@shared/types'
import { wsHue } from '@shared/wsTile'

const now = Date.now()
const sess = (id: string, title: string, ago: number): ChatSession => ({ id, title, mode: 'chat', createdAt: now - ago, lastMessageAt: now - ago } as ChatSession)
const groups = [{ key: 'all', label: '全部', items: [
  { id: '/a', name: 'new_go_interview', sub: '1 个项目', status: 'idle' as AgentState },
  { id: '/b', name: '知识库笔记', sub: '1 个项目', status: 'idle' as AgentState },
] }]
const sessionsByWs = { '/a': [sess('a1', '修复登录', 60_000)], '/b': [sess('b1', '整理笔记', 30_000), sess('b2', '旧的', 9 * 86_400_000)] }
const base = { groups, activeId: '/a', onSelect: vi.fn(), onNew: vi.fn(), collapsed: false, sessionsByWs }

describe('Sidebar · 样式', () => {
  it('marks the style on the sidebar (default tile)', () => {
    const { container, rerender } = render(<Sidebar {...base} />)
    expect(container.querySelector('.sidebar')?.getAttribute('data-sb-style')).toBe('tile')
    rerender(<Sidebar {...base} sidebarStyle="tree" />)
    expect(container.querySelector('.sidebar')?.getAttribute('data-sb-style')).toBe('tree')
  })
  it('tiles show initials and carry the workspace hue (an override wins)', () => {
    const { container } = render(<Sidebar {...base} workspaceHues={{ '/b': 300 }} />)
    const tiles = [...container.querySelectorAll('.ws-item .ws-ava')] as HTMLElement[]
    expect(tiles.map(t => t.childNodes[0].textContent)).toEqual(['NG', '知'])
    expect(tiles[0].style.getPropertyValue('--ws-h')).toBe(String(wsHue('new_go_interview')))
    expect(tiles[1].style.getPropertyValue('--ws-h')).toBe('300')
  })
  it('tree style: the folder icon carries the workspace hue (an override wins)', () => {
    const { container } = render(<Sidebar {...base} sidebarStyle="tree" workspaceHues={{ '/b': 300 }} />)
    const folders = [...container.querySelectorAll('.ws-item .ws-folder')] as HTMLElement[]
    expect(folders[0].style.getPropertyValue('--ws-h')).toBe(String(wsHue('new_go_interview')))
    expect(folders[1].style.getPropertyValue('--ws-h')).toBe('300')
  })
  it('status badges have no emoji', () => {
    const g = [{ key: 'all', label: '全部', items: [{ ...groups[0].items[0], statusBadge: { kind: 'run' as const, count: 1 } }] }]
    const { container } = render(<Sidebar {...base} groups={g} />)
    expect(container.querySelector('.ws-status-badge')?.textContent).toBe('执行中')
  })
})

describe('Sidebar · 最近', () => {
  it('lists every workspace’s sessions newest first, with the workspace name; click switches', () => {
    const onSwitchSession = vi.fn()
    const { container } = render(<Sidebar {...base} view="recent" onSwitchSession={onSwitchSession} />)
    const rows = [...container.querySelectorAll('.sb-recent')]
    expect(rows.map(r => r.querySelector('.sb-recent-title')?.textContent)).toEqual(['整理笔记', '修复登录', '旧的'])
    expect(rows[0].querySelector('.sb-recent-ws')?.textContent).toBe('知识库笔记')
    expect(screen.getByText('今天')).toBeInTheDocument()
    expect(screen.getByText('更早')).toBeInTheDocument()
    fireEvent.click(rows[1])
    expect(onSwitchSession).toHaveBeenCalledWith('/a', 'a1')
  })
  it('the tabs ask the parent to switch view', () => {
    const onViewChange = vi.fn()
    render(<Sidebar {...base} onViewChange={onViewChange} />)
    fireEvent.click(screen.getByRole('tab', { name: '最近' }))
    expect(onViewChange).toHaveBeenCalledWith('recent')
  })
  it('正在跑的会话:时间那一格换成状态图标,不再是「运行中」三个字', () => {
    const { container } = render(<Sidebar {...base} view="recent" runningSessionIds={new Set(['a1'])} />)
    const row = [...container.querySelectorAll('.sb-recent')].find(r => r.textContent?.includes('修复登录'))!
    expect(row.querySelector('.sb-recent-time')).toBeNull()
    expect(row.querySelector('.ws-sess-state.run')?.getAttribute('aria-label')).toBe('正在运行')
    expect(row.querySelector('.ws-sess-state svg')).not.toBeNull()
  })
})

describe('Sidebar · 搜索与新建', () => {
  it('search matches workspaces and sessions, reports activity, Escape clears', () => {
    const onSearchChange = vi.fn()
    const { container } = render(<Sidebar {...base} onSearchChange={onSearchChange} />)
    const input = screen.getByRole('textbox', { name: '搜索会话、工作区' })
    fireEvent.change(input, { target: { value: '笔记' } })
    expect(onSearchChange).toHaveBeenLastCalledWith(true)
    expect([...container.querySelectorAll('.sb-result-ws')].map(e => e.textContent)).toEqual(['知知识库笔记'])
    expect([...container.querySelectorAll('.sb-recent-title')].map(e => e.textContent)).toEqual(['整理笔记'])
    expect(screen.queryByRole('tab', { name: '最近' })).toBeNull()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect((input as HTMLInputElement).value).toBe('')
    expect(onSearchChange).toHaveBeenLastCalledWith(false)
  })
  it('says so when nothing matches', () => {
    render(<Sidebar {...base} />)
    fireEvent.change(screen.getByRole('textbox', { name: '搜索会话、工作区' }), { target: { value: 'zzz' } })
    expect(screen.getByText('没有找到「zzz」')).toBeInTheDocument()
  })
  it('the focus event focuses the search box', () => {
    render(<Sidebar {...base} />)
    act(() => { window.dispatchEvent(new Event(FOCUS_SIDEBAR_SEARCH)) })
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '搜索会话、工作区' }))
  })
  it('the big + creates; right-click offers 打开本地目录', () => {
    const onNew = vi.fn(), onOpenDir = vi.fn()
    const { container } = render(<Sidebar {...base} onNew={onNew} onOpenDir={onOpenDir} />)
    const plus = container.querySelector('.sb-new-big')!
    fireEvent.click(plus)
    expect(onNew).toHaveBeenCalledTimes(1)
    fireEvent.contextMenu(plus)
    fireEvent.click(screen.getByText('打开本地目录'))
    expect(onOpenDir).toHaveBeenCalled()
  })
})

describe('Sidebar · 换颜色', () => {
  it('the workspace menu offers colours and 自动 once one is picked', () => {
    const onSetHue = vi.fn()
    const { container, rerender } = render(<Sidebar {...base} onSetHue={onSetHue} onPin={vi.fn()} />)
    fireEvent.contextMenu(container.querySelector('.ws-item')!)
    const sws = document.querySelectorAll('.ws-sw')
    expect(sws.length).toBe(9)
    fireEvent.click(sws[7])
    expect(onSetHue).toHaveBeenCalledWith('/a', 300)
    expect(document.querySelector('.ws-sw-auto')).toBeNull()
    rerender(<Sidebar {...base} onSetHue={onSetHue} onPin={vi.fn()} workspaceHues={{ '/a': 300 }} />)
    fireEvent.contextMenu(container.querySelector('.ws-item')!)
    fireEvent.click(document.querySelector('.ws-sw-auto')!)
    expect(onSetHue).toHaveBeenLastCalledWith('/a', null)
  })
})

describe('Sidebar · 点工作区 = 展开 / 收起,不打开会话', () => {
  const sbw = { '/a': [sess('a1', '会话一', 1000), sess('a2', '会话二', 2000)], '/b': [sess('b1', '笔记', 3000)] }
  const props = { ...base, sessionsByWs: sbw }

  it('点没展开的工作区:只展开,不切换当前会话(点一下不该去拉历史)', () => {
    const onSelect = vi.fn(), onToggleExpand = vi.fn()
    const { container } = render(<Sidebar {...props} expandedIds={new Set()} onSelect={onSelect} onToggleExpand={onToggleExpand} />)
    fireEvent.click(container.querySelectorAll('.ws-item')[0])
    expect(onToggleExpand).toHaveBeenCalledWith('/a')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('再点一次就收起(同一个开关)', () => {
    const onToggleExpand = vi.fn()
    const { container } = render(<Sidebar {...props} expandedIds={new Set(['/a'])} onToggleExpand={onToggleExpand} />)
    fireEvent.click(container.querySelectorAll('.ws-item')[0])
    expect(onToggleExpand).toHaveBeenCalledWith('/a')
  })

  it('点会话才真的打开那个会话', () => {
    const onSwitchSession = vi.fn()
    const { container } = render(<Sidebar {...props} activeId="/a" expandedIds={new Set(['/a'])} onSwitchSession={onSwitchSession} />)
    fireEvent.click(container.querySelectorAll('.ws-sess')[1])
    expect(onSwitchSession).toHaveBeenCalledWith('/a', 'a2')
  })

  it('一个会话都没有的工作区:点了直接进去(否则点着没反应)', () => {
    const onSelect = vi.fn(), onToggleExpand = vi.fn()
    const { container } = render(<Sidebar {...props} sessionsByWs={{ '/a': [] }} expandedIds={new Set()} onSelect={onSelect} onToggleExpand={onToggleExpand} />)
    fireEvent.click(container.querySelectorAll('.ws-item')[0])
    expect(onSelect).toHaveBeenCalledWith('/a')
    expect(onToggleExpand).not.toHaveBeenCalled()
  })

  it('展开一个不影响另一个(各自独立)', () => {
    const { container } = render(<Sidebar {...props} expandedIds={new Set(['/a', '/b'])} />)
    expect(container.querySelectorAll('.ws-sess-list')).toHaveLength(2)
  })
})

describe('Sidebar · 会话状态图标', () => {
  const sbw = { '/a': [sess('a1', '会话一', 1000), sess('a2', '会话二', 2000), sess('a3', '会话三', 3000)] }
  const props = { ...base, sessionsByWs: sbw, activeId: '/a', expandedIds: new Set(['/a']) }
  const stateOf = (c: HTMLElement, title: string) => {
    const row = [...c.querySelectorAll('.ws-sess')].find(r => r.textContent?.includes(title))!
    return row.querySelector('.ws-sess-state')?.className.replace('ws-sess-state ', '') ?? row.querySelector('.ws-sess-time')?.textContent
  }

  it('运行中用「主代理思考」那张图;等你确认 / 等你输入各一枚图标;没事就显示时间', () => {
    const { container } = render(<Sidebar {...props} runningSessionIds={new Set(['a1'])}
      gateSessionIds={{ confirm: new Set(['a2']), input: new Set(['a3']) }} />)
    expect(stateOf(container, '会话一')).toBe('run')
    expect(stateOf(container, '会话二')).toBe('confirm')
    expect(stateOf(container, '会话三')).toBe('input')
    expect(container.querySelector('.ws-sess-state.run .sp-mind')).not.toBeNull()
  })

  it('一条会话同时「在跑」和「等确认」时,显示更要紧的那个', () => {
    const { container } = render(<Sidebar {...props} runningSessionIds={new Set(['a1'])}
      gateSessionIds={{ confirm: new Set(['a1']), input: new Set() }} />)
    expect(stateOf(container, '会话一')).toBe('confirm')
  })

  it('什么状态都没有 → 还是时间', () => {
    const { container } = render(<Sidebar {...props} />)
    expect(container.querySelector('.ws-sess .ws-sess-state')).toBeNull()
    expect(container.querySelector('.ws-sess .ws-sess-time')).not.toBeNull()
  })
})
