import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { WorkspaceView } from './WorkspaceView'
import type { EngineApi } from '../state/useEngine'
import type { ProviderInfo, ChatMessage, ChatQueueEvent } from '@shared/types'

const providers: ProviderInfo[] = [{ id: 'claude', displayName: 'Claude Code', installed: true, models: [{ id: 'opus-4.8', label: 'opus-4.8' }] }]
const engine: EngineApi = {
  run: { id: 'r', workspaceName: 'ws', workspacePath: '/ws', status: 'run', projects: [], stages: [], pending: [] },
  pending: [], resolve: () => {}, cancel: () => {}
}
const sendChat = vi.fn(async (_payload: { workspacePath: string; text: string }) => ({}))
const chatCancelQueued = vi.fn(async () => ({}))
const chatInterject = vi.fn(async () => ({ ok: true }))
const chatClearQueue = vi.fn(async () => ({}))
const chatStop = vi.fn(async () => ({}))
let queueCb: ((e: ChatQueueEvent) => void) | null = null
beforeEach(() => {
  sendChat.mockClear(); chatCancelQueued.mockClear(); chatInterject.mockClear(); chatClearQueue.mockClear(); chatStop.mockClear(); queueCb = null
  ;(window as any).forge = {
    chatHistory: async () => [{ id: 'h1', who: 'user', text: '历史消息', ts: '0' } as ChatMessage],
    lastRun: async () => null,
    sendChat, openFiles: async () => [], savePaste: vi.fn(),
    onChatEvent: () => () => {},
    onChatQueueEvent: (cb: (e: ChatQueueEvent) => void) => { queueCb = cb; return () => { queueCb = null } },
    chatCancelQueued, chatInterject, chatClearQueue, chatStop,
    watchChanges: async () => [], watchStop: async () => {}, fsTree: async () => [],
    gitDiff: async () => [], gitFile: async () => ({ text: '', lang: 'ts' }),
    onChangesEvent: () => () => {},
    getWorkspace: async () => ({ name: 'ws', path: '/ws', workflowId: 'standard', stages: [], projects: [], status: 'run' }),
  }
})

describe('WorkspaceView chat', () => {
  it('renders chat history and sends a message with the workspace path', async () => {
    render(<WorkspaceView engine={engine} providers={providers} />)
    await waitFor(() => expect(screen.getByText('历史消息')).toBeInTheDocument())
    const ta = screen.getByPlaceholderText(/给主代理下达任务/)
    fireEvent.change(ta, { target: { value: 'hi' } })
    fireEvent.keyDown(ta, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(sendChat).toHaveBeenCalled())
    expect(sendChat.mock.calls[0][0].workspacePath).toBe('/ws')
    expect(sendChat.mock.calls[0][0].text).toBe('hi')
  })
})

describe('AI 建议的答复', () => {
  it('点一下进输入框但不发送;换一条是替换;最后一条是用户消息就不显示', async () => {
    const ai = { id: 'a1', who: 'ai', text: '都同意就回复「改链接」或「先不改」', ts: '1' } as ChatMessage
    ;(window as any).forge.chatHistory = async () => [{ id: 'h1', who: 'user', text: '历史消息', ts: '0' } as ChatMessage, ai]
    const u = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws-sug" />)
    const val = () => (screen.getByPlaceholderText(/给主代理下达任务/) as HTMLTextAreaElement).value
    fireEvent.click(await screen.findByRole('button', { name: '改链接' }))
    expect(val()).toBe('改链接')
    fireEvent.click(screen.getByRole('button', { name: '先不改' }))
    expect(val()).toBe('先不改')
    expect(sendChat).not.toHaveBeenCalled()
    u.unmount()
    ;(window as any).forge.chatHistory = async () => [ai, { id: 'h2', who: 'user', text: '改链接吧', ts: '2' } as ChatMessage]
    render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws-sug2" />)
    await screen.findByText('改链接吧')
    expect(screen.queryByRole('button', { name: '先不改' })).toBeNull()
  })
})

describe('WorkspaceView chat-first-message run start', () => {
  // The old orchestrator auto-start mechanism (pendingStartOpts/onStartRun) has been removed: a
  // freshly-created workspace's first composer message is always a plain chat send, regardless of
  // whether a run is live. Workflows only start explicitly via the run2 launcher.
  const idleEngine: EngineApi = { run: null, pending: [], resolve: () => {}, cancel: () => {} }

  it('sends the first message as plain chat when there is no live run', async () => {
    render(<WorkspaceView engine={idleEngine} providers={providers} workspacePath="/ws" />)
    const ta = screen.getByPlaceholderText(/给主代理下达任务/)
    fireEvent.change(ta, { target: { value: '给blog加评论系统' } })
    fireEvent.keyDown(ta, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(sendChat).toHaveBeenCalled())
    expect(sendChat.mock.calls[0][0].workspacePath).toBe('/ws')
    expect(sendChat.mock.calls[0][0].text).toBe('给blog加评论系统')
  })

  it('sends as plain chat when a run is already live for this workspace', async () => {
    render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    const ta = screen.getByPlaceholderText(/给主代理下达任务/)
    fireEvent.change(ta, { target: { value: 'hi' } })
    fireEvent.keyDown(ta, { key: 'Enter', metaKey: true })
    await waitFor(() => expect(sendChat).toHaveBeenCalled())
  })
})

describe('WorkspaceView task-queue panel', () => {
  async function emitQueue() {
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    act(() => queueCb!({
      workspacePath: '/ws',
      busy: true,
      queue: [
        { id: 'q1', text: '改主色调', source: '你', sessionId: 'default', interjectable: false },
        { id: 'q2', text: '修复登录', source: '宠物', sessionId: 'default', interjectable: false }
      ],
      running: null,
      runningTurns: [],
      runningSessionId: null,
      runningSessionIds: []
    }))
    return container
  }

  it('renders the .task-queue.show panel with a head + one .tq-item per queued instruction', async () => {
    const container = await emitQueue()
    await waitFor(() => expect(container.querySelector('.task-queue.show')).toBeInTheDocument())
    expect(container.querySelector('.tq-head')!.textContent).toContain('队列中 2 条指令')
    expect(container.querySelectorAll('.tq-item')).toHaveLength(2)
  })

  it('shows .tq-src only for a non-你 source (第二条 来自宠物)', async () => {
    const container = await emitQueue()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    const items = container.querySelectorAll('.tq-item')
    expect(items[0].querySelector('.tq-src')).toBeNull()
    expect(items[1].querySelector('.tq-src')!.textContent).toBe('来自宠物')
  })

  it('clicking a .tq-x cancels that queued instruction by id', async () => {
    const container = await emitQueue()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    fireEvent.click(container.querySelectorAll('.tq-x')[0])
    expect(chatCancelQueued).toHaveBeenCalledWith({ workspacePath: '/ws', id: 'q1' })
  })

  it('clicking 全部取消 clears the whole queue', async () => {
    const container = await emitQueue()
    await waitFor(() => expect(container.querySelector('.tq-clear')).toBeInTheDocument())
    fireEvent.click(container.querySelector('.tq-clear')!)
    expect(chatClearQueue).toHaveBeenCalledWith({ workspacePath: '/ws' })
  })

  it('renders no .task-queue when the queue is empty', async () => {
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    expect(container.querySelector('.task-queue')).toBeNull()
  })

  it('clicking .tq-x seeds the composer textarea with that item text AND calls chatCancelQueued', async () => {
    const container = await emitQueue()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    fireEvent.click(container.querySelectorAll('.tq-x')[0])
    const ta = container.querySelector('textarea')!
    await waitFor(() => expect(ta.value).toBe('改主色调'))
    expect(chatCancelQueued).toHaveBeenCalledWith({ workspacePath: '/ws', id: 'q1' })
  })

  it('does NOT seed the composer on × when chatCancelQueued resolves false (已被调度/撤回失败)', async () => {
    // A distinct, never-seeded string — the Composer's draft store is module-level and persists across
    // tests in this file (by design, so switching sessions keeps an unsent draft), so asserting against
    // '' would be fooled by whatever an earlier/later test left behind. Asserting this exact text never
    // lands is immune to that.
    chatCancelQueued.mockResolvedValueOnce(false)
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    act(() => queueCb!({
      workspacePath: '/ws',
      busy: true,
      queue: [{ id: 'qf', text: '这段话绝不该回填进输入框', source: '你', sessionId: 'default', interjectable: false }],
      running: null,
      runningTurns: [],
      runningSessionId: null,
      runningSessionIds: []
    }))
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(1))
    fireEvent.click(container.querySelector('.tq-x')!)
    expect(chatCancelQueued).toHaveBeenCalledWith({ workspacePath: '/ws', id: 'qf' })
    const ta = container.querySelector('textarea')!
    await waitFor(() => expect(chatCancelQueued).toHaveBeenCalledTimes(1))
    expect(ta.value).not.toBe('这段话绝不该回填进输入框')
  })
})

describe('WorkspaceView queued-item 插话 button', () => {
  async function emitInterjectable() {
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    act(() => queueCb!({
      workspacePath: '/ws',
      busy: true,
      queue: [
        { id: 'q1', text: '改主色调', source: '你', sessionId: 'default', interjectable: true },
        { id: 'q2', text: '修复登录', source: '你', sessionId: 'default', interjectable: false }
      ],
      running: null,
      runningTurns: [],
      runningSessionId: null,
      runningSessionIds: []
    }))
    return container
  }

  it('shows the 插话 button only on the item whose interjectable flag is true', async () => {
    const container = await emitInterjectable()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    const items = container.querySelectorAll('.tq-item')
    expect(items[0].querySelector('.tq-interject')).toBeTruthy()
    expect(items[1].querySelector('.tq-interject')).toBeNull()
  })

  it('clicking 插话 calls chat.interject (chatInterject) with workspacePath/sessionId/queuedId', async () => {
    const container = await emitInterjectable()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    fireEvent.click(container.querySelector('.tq-interject')!)
    expect(chatInterject).toHaveBeenCalledWith({ workspacePath: '/ws', sessionId: 'default', queuedId: 'q1' })
  })

  it('disables the 插话 button right after the click, and re-enables it once the next queue event arrives', async () => {
    const container = await emitInterjectable()
    await waitFor(() => expect(container.querySelectorAll('.tq-item')).toHaveLength(2))
    const btn = container.querySelector('.tq-interject') as HTMLButtonElement
    fireEvent.click(btn)
    expect(btn.disabled).toBe(true)

    // The failure (or any) response put the item back; the next queue event re-renders the row.
    act(() => queueCb!({
      workspacePath: '/ws',
      busy: true,
      queue: [
        { id: 'q1', text: '改主色调', source: '你', sessionId: 'default', interjectable: true },
        { id: 'q2', text: '修复登录', source: '你', sessionId: 'default', interjectable: false }
      ],
      running: null,
      runningTurns: [],
      runningSessionId: null,
      runningSessionIds: []
    }))
    const btn2 = container.querySelector('.tq-interject') as HTMLButtonElement
    expect(btn2.disabled).toBe(false)
  })
})

describe('WorkspaceView background-task strip', () => {
  async function emit(e: Partial<ChatQueueEvent> = {}) {
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws" />)
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    act(() => queueCb!({
      workspacePath: '/ws',
      busy: false,
      queue: [],
      running: null,
      runningTurns: [],
      runningSessionId: null,
      runningSessionIds: [],
      backgroundTasks: { default: 2 },
      ...e
    }))
    return container
  }

  it('renders .bg-strip with "后台 2 个任务在运行" docked above .task-queue, same docked area', async () => {
    const container = await emit({ queue: [{ id: 'q1', text: '改标题', source: '你', sessionId: 'default', interjectable: false }] })
    await waitFor(() => expect(container.querySelector('.bg-strip')).toBeInTheDocument())
    expect(container.querySelector('.bg-strip')!.textContent).toContain('后台 2 个任务在运行')
    const wraps = Array.from(container.querySelectorAll('.bg-strip-wrap, .tq-wrap'))
    expect(wraps.map(w => w.className)).toEqual(['bg-strip-wrap', 'tq-wrap'])
  })

  it('does not render the removed composer-bg-chip', async () => {
    const container = await emit()
    await waitFor(() => expect(container.querySelector('.bg-strip')).toBeInTheDocument())
    expect(container.querySelector('.composer-bg-chip')).toBeNull()
  })

  it('clicking 停止 in the strip calls chatStop for this session', async () => {
    const container = await emit()
    await waitFor(() => expect(container.querySelector('.bg-strip-stop')).toBeInTheDocument())
    fireEvent.click(container.querySelector('.bg-strip-stop')!)
    expect(chatStop).toHaveBeenCalledWith({ workspacePath: '/ws', sessionId: 'default' })
  })

  it('renders no .bg-strip when this session has no background tasks', async () => {
    const container = await emit({ backgroundTasks: {} })
    await waitFor(() => expect(queueCb).toBeTypeOf('function'))
    expect(container.querySelector('.bg-strip')).toBeNull()
  })
})

describe('计划模式第二步 · 按方案执行', () => {
  const plan = { id: 'p1', who: 'ai', text: '方案：先改 A，再改 B。', ts: '1' } as ChatMessage
  const setPerm = vi.fn()
  const withPerm = (mode: string) => {
    ;(window as any).forge.chatHistory = async () => [{ id: 'u', who: 'user', text: '看看怎么改', ts: '0' } as ChatMessage, plan]
    ;(window as any).forge.sessionSetPermission = setPerm
    ;(window as any).forge.sessionList = async () => ({ sessions: [{ id: 's1', title: '会话', mode: 'chat', createdAt: 0, permissionMode: mode }], activeSessionId: 's1' })
  }

  it('只读审阅档里方案写完 → 点一下切到自动并发出「按上面的方案执行」', async () => {
    setPerm.mockClear()
    withPerm('readonly')
    render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws-plan" />)
    const btn = await screen.findByRole('button', { name: /按方案执行/ })
    fireEvent.click(btn)
    await waitFor(() => expect(sendChat).toHaveBeenCalled())
    const sent = sendChat.mock.calls.at(-1)![0] as { text: string; permissionMode?: string }
    expect(sent.text).toBe('按上面的方案执行。')
    expect(sent.permissionMode).toBe('auto')
    expect(setPerm).toHaveBeenCalledWith(expect.objectContaining({ mode: 'auto' }))
  })

  it('自动档里不出这个按钮', async () => {
    withPerm('auto')
    const { container } = render(<WorkspaceView engine={engine} providers={providers} workspacePath="/ws-plan2" />)
    await waitFor(() => expect(container.querySelector('.msg.ai')).not.toBeNull())
    expect(screen.queryByRole('button', { name: /按方案执行/ })).toBeNull()
  })
})
