import { describe, it, expect } from 'vitest'
import type { ChatSession } from '@shared/types'
import { recentRows, bucketRecent, searchSidebar } from './sidebarLists'

const s = (id: string, title: string, at: number, created = at): ChatSession => ({ id, title, mode: 'chat', createdAt: created, lastMessageAt: at } as ChatSession)
const now = new Date(2026, 11, 5, 15, 0).getTime()
const ws = [{ id: '/a', name: 'alpha' }, { id: '/b', name: '知识库' }]
const map = {
  '/a': [s('a1', '修复登录', now - 60_000), s('a2', 'old', new Date(2026, 10, 1).getTime())],
  '/b': [s('b1', '整理笔记', new Date(2026, 11, 4, 9).getTime()), s('b2', '本周的事', new Date(2026, 11, 1, 9).getTime())],
}

describe('recentRows', () => {
  it('flattens every workspace newest first', () => {
    expect(recentRows(ws, map).map(r => r.session.id)).toEqual(['a1', 'b1', 'b2', 'a2'])
  })
  it('falls back to createdAt and skips unloaded workspaces', () => {
    const only = recentRows([{ id: '/x', name: 'x' }, ...ws], { '/a': [{ id: 'z', title: 'z', mode: 'chat', createdAt: 5 } as ChatSession] })
    expect(only.map(r => [r.session.id, r.at])).toEqual([['z', 5]])
  })
})

describe('bucketRecent', () => {
  it('groups by calendar day', () => {
    expect(bucketRecent(recentRows(ws, map), now).map(b => [b.label, b.rows.map(r => r.session.id)])).toEqual([
      ['今天', ['a1']], ['昨天', ['b1']], ['本周', ['b2']], ['更早', ['a2']],
    ])
  })
  it('今天 / 昨天 / 前天 / 本周(3–6 天)/ 更早', () => {
    const at = (d: number, h = 9) => new Date(2026, 11, d, h).getTime()
    const rows = [5, 4, 3, 2, 1].map((d, i) => ({ wsId: '/a', wsName: 'a', session: s(`x${i}`, 't', 0), at: at(d) }))
    rows.push({ wsId: '/a', wsName: 'a', session: s('x9', 't', 0), at: new Date(2026, 10, 28, 9).getTime() })
    expect(bucketRecent(rows, now).map(b => [b.label, b.rows.length])).toEqual([
      ['今天', 1], ['昨天', 1], ['前天', 1], ['本周', 2], ['更早', 1],
    ])
  })
})

describe('searchSidebar', () => {
  it('matches workspace names and session titles, case-insensitive', () => {
    const r = searchSidebar('ALP', ws, map)
    expect(r.workspaces.map(w => w.id)).toEqual(['/a'])
    expect(r.sessions).toEqual([])
    expect(searchSidebar('笔记', ws, map).sessions.map(x => x.session.id)).toEqual(['b1'])
  })
  it('empty query → nothing', () => { expect(searchSidebar('  ', ws, map)).toEqual({ workspaces: [], sessions: [] }) })
})

describe('置顶会话', async () => {
  const { pinnedRows, togglePin, isPinned } = await import('./sidebarLists')
  const ss = (id: string) => ({ id, title: id, createdAt: 1 }) as unknown as import('@shared/types').ChatSession
  const wsList = [{ id: '/a', name: 'A' }, { id: '/b', name: 'B' }]
  const byWs = { '/a': [ss('a1'), ss('a2')], '/b': [ss('b1')] }

  it('按置顶顺序出行,带所属工作区名', () => {
    const rows = pinnedRows([{ ws: '/b', sid: 'b1' }, { ws: '/a', sid: 'a2' }], wsList, byWs)
    expect(rows.map(r => `${r.wsName}:${r.session.id}`)).toEqual(['B:b1', 'A:a2'])
  })

  it('会话已删 / 工作区已不在列表(归档、移除)的条目跳过', () => {
    const rows = pinnedRows([{ ws: '/a', sid: 'gone' }, { ws: '/zz', sid: 'x' }, { ws: '/a', sid: 'a1' }], wsList, byWs)
    expect(rows.map(r => r.session.id)).toEqual(['a1'])
  })

  it('新置顶的排最前;重复置顶挪到最前不重复;取消就去掉', () => {
    let p = togglePin(undefined, '/a', 'a1', true)
    p = togglePin(p, '/b', 'b1', true)
    expect(p).toEqual([{ ws: '/b', sid: 'b1' }, { ws: '/a', sid: 'a1' }])
    p = togglePin(p, '/a', 'a1', true)
    expect(p).toEqual([{ ws: '/a', sid: 'a1' }, { ws: '/b', sid: 'b1' }])
    p = togglePin(p, '/a', 'a1', false)
    expect(p).toEqual([{ ws: '/b', sid: 'b1' }])
    expect(isPinned(p, '/b', 'b1')).toBe(true)
    expect(isPinned(p, '/a', 'a1')).toBe(false)
  })

  it('★同 id 不同工作区不串', () => {
    expect(isPinned([{ ws: '/a', sid: 'x' }], '/b', 'x')).toBe(false)
  })
})
