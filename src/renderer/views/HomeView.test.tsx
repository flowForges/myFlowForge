import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { HomeView } from './HomeView'
import type { WorkspaceMeta, HomeStats, ChatSession, ProviderInfo } from '@shared/types'

const ws = (name: string, path: string, extra: Partial<WorkspaceMeta> = {}): WorkspaceMeta =>
  ({ name, path, projectCount: 1, workflowId: 'standard', status: 'idle', pinned: false, archived: false, archivedAt: null, createdAt: 0, description: '', ...extra })
const now = Date.now()
const workspaces = [ws('design-system', '~/code/ds'), ws('api-gw', '~/code/api')]
const stats: HomeStats = {
  '~/code/ds': { branch: 'forge/design', changes: { a: 3, e: 7, d: 1 }, updatedAt: now - 5 * 60_000, lastMessageAt: now - 5 * 60_000 },
  '~/code/api': { branch: 'forge/api', changes: { a: 0, e: 0, d: 0 }, updatedAt: now - 3 * 3600_000, lastMessageAt: 0 },
}
const sess = (id: string, title: string, ago: number, extra: Partial<ChatSession> = {}): ChatSession =>
  ({ id, title, mode: 'chat', createdAt: now - ago, lastMessageAt: now - ago, ...extra } as ChatSession)
const base = { workspaces, stats, onNew: vi.fn(), onOpenDir: vi.fn(), onQuickFolder: vi.fn(), onOpenWorkspace: vi.fn(), onOpenSettings: vi.fn() }

let providers: Partial<ProviderInfo>[] = []
beforeEach(() => {
  providers = [{ id: 'claude', displayName: 'Claude Code', installed: true, models: [], authCmd: 'claude' }]
  ;(window as any).forge = { detectProviders: async () => providers }
})

describe('HomeView · H1', () => {
  it('header: greeting, actions, title, one summary line', () => {
    const onNew = vi.fn(), onOpenDir = vi.fn()
    const { container } = render(<HomeView {...base} onNew={onNew} onOpenDir={onOpenDir} busyPaths={new Set(['~/code/ds'])} />)
    expect(screen.getByText('继续构建')).toBeInTheDocument()
    const sum = container.querySelector('.home-sum')!
    expect(sum.textContent).toContain('2 个工作区')
    expect(sum.textContent).toContain('1 个在运行')
    expect(sum.textContent).toContain('+3')
    fireEvent.click(screen.getByText('新建工作区')); expect(onNew).toHaveBeenCalled()
    fireEvent.click(screen.getByText('打开本地目录')); expect(onOpenDir).toHaveBeenCalled()
  })

  it('workspace cards: tile, branch, change counts; click opens; archived hidden; pinned first', () => {
    const onOpenWorkspace = vi.fn()
    const list = [ws('b-ws', '/b'), ws('pinned-a', '/a', { pinned: true }), ws('gone', '/g', { archived: true })]
    const { container } = render(<HomeView {...base} workspaces={list} stats={{ '/b': stats['~/code/ds'] }} onOpenWorkspace={onOpenWorkspace} />)
    const cards = [...container.querySelectorAll('.hm-wsc')] as HTMLElement[]
    expect(cards.map(c => c.querySelector('.hm-wsc-name')?.textContent)).toEqual(['pinned-a', 'b-ws'])
    expect(within(cards[0]).getByText('置顶')).toBeInTheDocument()
    expect(within(cards[1]).getByText('forge/design')).toBeInTheDocument()
    expect(within(cards[1]).getByText('~7')).toBeInTheDocument()
    expect(cards[0].querySelector('.hm-tile')?.textContent).toBe('PA')
    fireEvent.click(cards[1]); expect(onOpenWorkspace).toHaveBeenCalledWith(list[0])
  })

  it('the workspace tile uses the picked hue', () => {
    const { container } = render(<HomeView {...base} workspaceHues={{ '~/code/api': 300 }} />)
    const tile = container.querySelector('[data-ws="~/code/api"] .hm-tile') as HTMLElement
    expect(tile.style.getPropertyValue('--ws-h')).toBe('300')
  })

  it('最近会话: newest 4 across workspaces, running ones go to 正在运行 instead; clicks open the session', () => {
    const onOpenSession = vi.fn()
    const sessionsByWs = {
      '~/code/ds': [sess('d1', '修复登录', 60_000, { agentId: 'claude' }), sess('d2', '旧的', 9 * 86_400_000)],
      '~/code/api': [sess('a1', '接口限流', 30_000), sess('a2', '写文档', 3_600_000), sess('a3', '加日志', 7_200_000)],
    }
    const { container } = render(<HomeView {...base} sessionsByWs={sessionsByWs} runningSessionIds={new Set(['d1'])}
      agentLabel={id => (id === 'claude' ? 'Claude Code' : id)} onOpenSession={onOpenSession} />)
    const run = container.querySelector('.hm-run')!
    expect(run.querySelector('.hm-title')?.textContent).toBe('修复登录')
    expect(run.querySelector('.hm-sub')?.textContent).toBe('design-system · Claude Code')
    expect(within(run as HTMLElement).getByText('运行中')).toBeInTheDocument()
    const recent = [...container.querySelectorAll('.hm-sess .hm-title')].map(e => e.textContent)
    expect(recent).toEqual(['接口限流', '写文档', '加日志', '旧的'])
    fireEvent.click(container.querySelector('.hm-sess')!)
    expect(onOpenSession).toHaveBeenCalledWith('~/code/api', 'a1')
    fireEvent.click(run)
    expect(onOpenSession).toHaveBeenCalledWith('~/code/ds', 'd1')
  })

  it('a running workspace with no matching session still shows up under 正在运行', () => {
    const { container } = render(<HomeView {...base} busyPaths={new Set(['~/code/api'])} />)
    expect(container.querySelector('.hm-run .hm-title')?.textContent).toBe('api-gw')
  })

  it('no running / no sessions → those sections are not rendered', () => {
    render(<HomeView {...base} />)
    expect(screen.queryByText('正在运行')).toBeNull()
    expect(screen.queryByText('最近会话')).toBeNull()
  })

  it('「全部」opens the recent view', () => {
    const onShowAllRecent = vi.fn()
    render(<HomeView {...base} sessionsByWs={{ '~/code/ds': [sess('d1', 'x', 1000)] }} onShowAllRecent={onShowAllRecent} />)
    fireEvent.click(screen.getByText('全部 ›'))
    expect(onShowAllRecent).toHaveBeenCalled()
  })
})

describe('HomeView · 第一次打开', () => {
  it('shows 开始使用, installed agents with the login command, and the two entry cards', async () => {
    const onQuickFolder = vi.fn(), onNew = vi.fn()
    providers = [
      { id: 'claude', displayName: 'Claude Code', installed: true, models: [], authCmd: 'claude' },
      { id: 'codex', displayName: 'Codex', installed: true, models: [], authCmd: 'codex login', auth: 'ok' },
      { id: 'gemini', displayName: 'Gemini CLI', installed: false, models: [], installCmd: 'npm i -g @google/gemini-cli' },
    ]
    const { container } = render(<HomeView {...base} workspaces={[]} onQuickFolder={onQuickFolder} onNew={onNew} />)
    expect(screen.getByText('开始使用')).toBeInTheDocument()
    expect(await screen.findByText('已安装 2 个')).toBeInTheDocument()
    expect(screen.getByText('claude')).toBeInTheDocument()          // 没确认登录 → 给登录命令
    expect(screen.getByText('已登录')).toBeInTheDocument()          // codex 已登录
    expect(screen.queryByText('npm i -g @google/gemini-cli')).toBeNull()
    fireEvent.click(screen.getByText('还有 1 个没装'))
    expect(screen.getByText('npm i -g @google/gemini-cli')).toBeInTheDocument()
    expect(container.querySelector('.home-sum')).toBeNull()
    fireEvent.click(screen.getByText('选个文件夹，直接对话')); expect(onQuickFolder).toHaveBeenCalled()
    fireEvent.click(screen.getByText('新建项目工作区')); expect(onNew).toHaveBeenCalled()
  })

  it('nothing installed → install commands are listed right away', async () => {
    providers = [{ id: 'claude', displayName: 'Claude Code', installed: false, models: [], installCmd: 'curl -fsSL https://claude.ai/install.sh | bash' }]
    render(<HomeView {...base} workspaces={[]} />)
    expect(await screen.findByText('curl -fsSL https://claude.ai/install.sh | bash')).toBeInTheDocument()
    expect(screen.getByText('已安装 0 个')).toBeInTheDocument()
  })

  it('loading / error states are not mistaken for a first run', () => {
    const { rerender } = render(<HomeView {...base} workspaces={[]} listLoading />)
    expect(screen.queryByText('开始使用')).toBeNull()
    expect(document.querySelector('.hm-first')).toBeNull()
    rerender(<HomeView {...base} workspaces={[]} listError="连不上" hostLabel="mac-mini" />)
    expect(screen.getByText('读不到「mac-mini」的工作区')).toBeInTheDocument()
    expect(document.querySelector('.hm-first')).toBeNull()
  })
})
