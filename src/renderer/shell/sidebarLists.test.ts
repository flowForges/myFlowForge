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
