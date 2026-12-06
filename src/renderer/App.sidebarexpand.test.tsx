import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, waitFor, fireEvent, act } from '@testing-library/react'
import { App } from './App'
import type { SessionsFile } from '@shared/types'

/**
 * 用户报的:「点下面一个工作区,上面那个就折叠了」。
 * 展开状态是每个工作区各记各的,切换当前工作区不该把别人的会话列表收掉。
 */
const WS_A = '/ws/a'
const WS_B = '/ws/b'
const files: Record<string, SessionsFile> = {
  [WS_A]: { sessions: [{ id: 'a1', title: 'A 的会话', mode: 'chat', createdAt: 0 }], activeSessionId: 'a1' },
  [WS_B]: { sessions: [{ id: 'b1', title: 'B 的会话', mode: 'chat', createdAt: 0 }], activeSessionId: 'b1' },
}
beforeEach(() => {
  const store: Record<string, string> = {}
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v }, removeItem: (k: string) => { delete store[k] } })
  ;(window as any).forge = {
    listWorkspaces: async () => [
      { name: 'ws-a', path: WS_A, projectCount: 1, workflowId: 'standard', status: 'idle' },
      { name: 'ws-b', path: WS_B, projectCount: 1, workflowId: 'standard', status: 'idle' },
    ],
    openWorkspaceDir: async () => [], homeStats: async () => ({}),
    onEngineEvent: () => () => {}, onNavigateWorkspace: () => () => {}, onSetupEvent: () => () => {},
    listProjects: async () => [], listWorkflows: async () => [],
    detectProviders: async () => [{ id: 'claude', displayName: 'Claude Code', installed: true, models: [{ id: 'opus', label: 'opus' }] }],
    createWorkspace: vi.fn(), startRun: vi.fn(async () => ({})), resolve: () => {},
    getSettings: async () => ({}), setSettings: async (s: any) => s, onSettingsChanged: () => () => {},
    getWorkspace: async () => null, runWorkspace: vi.fn(async () => {}), lastRun: async () => null,
    sessionList: vi.fn(async (p: string) => files[p] ?? { sessions: [], activeSessionId: '' }),
    onSessionsChanged: () => () => {},
    chatHistory: async () => [], sendChat: async () => ({}), onChatEvent: () => () => {}, onChatQueueEvent: () => () => {},
    openFiles: async () => [], savePaste: vi.fn(),
    watchChanges: async () => [], watchStop: async () => {}, fsTree: async () => [],
    gitDiff: async () => [], gitFile: async () => ({ text: '', lang: 'ts' }), onChangesEvent: () => () => {},
    getUpdate: async () => ({ currentVersion: '1.0.0', info: null }),
    checkUpdate: async () => {}, startUpdate: async () => {}, onUpdateEvent: () => () => {},
    listPlugins: async () => ({ plugins: [], results: {} }), listPluginCatalog: async () => [], installExamplePlugin: async () => {},
    onPluginsChanged: () => () => {},
  }
})

const rowFor = (c: HTMLElement, name: string) =>
  [...c.querySelectorAll('.ws-item')].find(e => e.textContent?.includes(name)) as HTMLElement
const sessionsUnder = (c: HTMLElement, name: string) => {
  const row = [...c.querySelectorAll('.ws-row')].find(e => e.querySelector('.ws-item')?.textContent?.includes(name))
  return [...(row?.querySelectorAll('.ws-sess-name') ?? [])].map(e => e.textContent)
}

describe('侧栏:展开互不影响', () => {
  it('点 A 展开 A;再点 B,A 的会话列表还在', async () => {
    const { container } = render(<App />)
    await waitFor(() => expect(rowFor(container, 'ws-a')).toBeTruthy())
    await act(async () => { fireEvent.click(rowFor(container, 'ws-a')) })
    await waitFor(() => expect(sessionsUnder(container, 'ws-a')).toEqual(['A 的会话']))
    await act(async () => { fireEvent.click(rowFor(container, 'ws-b')) })
    await waitFor(() => expect(sessionsUnder(container, 'ws-b')).toEqual(['B 的会话']))
    expect(sessionsUnder(container, 'ws-a')).toEqual(['A 的会话'])
  })

  it('会话列表一开始就拉好了 —— 点开不用等一次往返', async () => {
    const { container } = render(<App />)
    await waitFor(() => expect((window as any).forge.sessionList).toHaveBeenCalledWith(WS_A))
    expect((window as any).forge.sessionList).toHaveBeenCalledWith(WS_B)
    await act(async () => { fireEvent.click(rowFor(container, 'ws-b')) })
    expect(sessionsUnder(container, 'ws-b')).toEqual(['B 的会话'])
  })
})
