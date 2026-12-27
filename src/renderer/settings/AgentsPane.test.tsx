import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { AgentsPane } from './AgentsPane'
import { BUILTIN_PROVIDERS } from '@shared/providerCatalog'
import type { ProviderInfo } from '@shared/types'

function makeDetected(overrides: Partial<ProviderInfo>[] = []): ProviderInfo[] {
  return BUILTIN_PROVIDERS.map(p => ({ id: p.id, displayName: p.displayName, installed: false, models: [], liveModels: false, ...(overrides.find(o => o.id === p.id) ?? {}) }))
}
const CLAUDE: Partial<ProviderInfo> = {
  id: 'claude', installed: true, version: '2.1.332', binPath: '/Users/me/.local/bin/claude', liveModels: true,
  models: [{ id: 'claude-opus-5-5', label: 'Opus' }, { id: 'claude-sonnet-5-5', label: 'Sonnet' }] as ProviderInfo['models'],
}

let forge: Record<string, ReturnType<typeof vi.fn>>
beforeEach(() => {
  forge = {
    getAgentsConfig: vi.fn(async () => ({ providers: [], custom: [] })),
    detectProviders: vi.fn(async () => makeDetected([CLAUDE])),
    setAgentBin: vi.fn(async () => makeDetected([CLAUDE])),
    removeCustomAgent: vi.fn(async () => makeDetected()),
    addCustomAgent: vi.fn(async () => makeDetected()),
    refreshModels: vi.fn(async () => ({ models: [{ id: 'claude-opus-5-5', label: 'Opus' }] })),
    setModels: vi.fn(async () => []),
    setTimezone: vi.fn(async () => {}),
    setAgentDirect: vi.fn(async () => {}),
    checkCliUpdates: vi.fn(async () => [{ id: 'claude', hasUpdate: true, latest: '2.1.356', npmPackage: '@anthropic-ai/claude-code' }]),
    getSettings: vi.fn(async () => ({ disabledProviders: [] })),
    setSettings: vi.fn(async () => {}),
    onSettingsChanged: vi.fn(() => () => {}),
  }
  ;(window as unknown as { forge: unknown }).forge = forge
})

const expand = async (name: string) => {
  const btn = (await screen.findByText(name)).closest('button')!
  await act(async () => { fireEvent.click(btn) })
}

describe('编码代理 · 一行一个,点开看详情', () => {
  it('★默认全收起:不再一上来摊开路径框和模型表', async () => {
    render(<AgentsPane />)
    await screen.findByText('2.1.332')
    expect(document.querySelectorAll('.ag2-row').length).toBe(BUILTIN_PROVIDERS.length)
    expect(document.querySelector('.ag2-detail')).toBeNull()
    expect(screen.queryByText('MCP 服务器')).toBeNull()
    expect(screen.queryByText(/自动检测读不到的模型|运行此代理时设为该时区/)).toBeNull()
  })

  it('装了的在前,没装的收到「未安装」下面,给安装命令', async () => {
    render(<AgentsPane />)
    await screen.findByText('2.1.332')
    const rows = [...document.querySelectorAll('.ag2-row')]
    expect(rows[0].getAttribute('data-agent-row')).toBe('claude')
    expect(screen.getByText(`未安装 · ${BUILTIN_PROVIDERS.length - 1}`)).toBeTruthy()
    expect(rows[1].classList.contains('missing')).toBe(true)
  })

  it('有新版:行上一枚标签;展开后给更新命令', async () => {
    render(<AgentsPane />)
    expect(await screen.findByText('有新版 2.1.356')).toBeTruthy()
    await expand('Claude Code')
    expect(screen.getByText(/claude"? update$/)).toBeTruthy()
  })

  it('★同一时间只展开一个', async () => {
    render(<AgentsPane />)
    await expand('Claude Code')
    await expand('Codex')
    expect(document.querySelectorAll('.ag2-detail').length).toBe(1)
    expect(document.querySelector('.ag2-row.open')!.getAttribute('data-agent-row')).toBe('codex')
  })

  it('模型是一排标签;× 立刻存,+ 自定义 立刻存', async () => {
    render(<AgentsPane />)
    await expand('Claude Code')
    expect(screen.getByText('claude-opus-5-5')).toBeTruthy()
    await act(async () => { fireEvent.click(screen.getByLabelText('删除 claude-opus-5-5')) })
    expect(forge.setModels).toHaveBeenLastCalledWith('claude', [{ id: 'claude-sonnet-5-5', label: 'Sonnet', description: undefined }])
    fireEvent.click(screen.getByText('+ 自定义'))
    fireEvent.change(screen.getByPlaceholderText('模型 ID'), { target: { value: 'my-model' } })
    await act(async () => { fireEvent.keyDown(screen.getByPlaceholderText('模型 ID'), { key: 'Enter' }) })
    expect(forge.setModels).toHaveBeenLastCalledWith('claude', expect.arrayContaining([expect.objectContaining({ id: 'my-model' })]))
  })

  it('刷新失败:说原因', async () => {
    forge.refreshModels = vi.fn(async () => ({ models: [], error: '未登录,先在终端运行 claude' }))
    render(<AgentsPane />)
    await expand('Claude Code')
    await act(async () => { fireEvent.click(screen.getByText('刷新')) })
    await waitFor(() => expect(screen.getByText('未登录,先在终端运行 claude')).toBeTruthy())
  })

  it('位置:平时只显示,点「更改…」才出输入框,保存只动这一家', async () => {
    render(<AgentsPane />)
    await expand('Claude Code')
    expect(screen.getByText('/Users/me/.local/bin/claude')).toBeTruthy()
    fireEvent.click(screen.getAllByText('更改…')[0])
    fireEvent.change(screen.getByPlaceholderText('claude'), { target: { value: '/opt/claude' } })
    await act(async () => { fireEvent.click(screen.getByText('保存')) })
    expect(forge.setAgentBin).toHaveBeenCalledWith('claude', '/opt/claude')
  })

  it('时区:点「更改…」出下拉,选了就存', async () => {
    render(<AgentsPane />)
    await expand('Claude Code')
    fireEvent.click(screen.getAllByText('更改…')[1])
    const sel = document.querySelector('select.agent-tz-select') as HTMLSelectElement
    const opt = [...sel.options].find(o => o.value)!.value
    await act(async () => { fireEvent.change(sel, { target: { value: opt } }) })
    expect(forge.setTimezone).toHaveBeenCalledWith('claude', opt)
  })

  it('走代理:一个开关,点了就存,只动这一家', async () => {
    render(<AgentsPane />)
    await screen.findByText('2.1.332')
    await expand('Claude Code')
    const sw = screen.getByRole('button', { name: 'Claude Code 走代理' })
    expect(sw).toHaveAttribute('aria-pressed', 'true')
    await act(async () => { fireEvent.click(sw) })
    expect(forge.setAgentDirect).toHaveBeenCalledWith('claude', true)
    expect(sw).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('直连')).toBeTruthy()
  })

  it('从输入框「管理模型…」进来:那一家自动展开', async () => {
    render(<AgentsPane focusProvider="claude" />)
    await waitFor(() => expect(document.querySelector('.ag2-row.open')?.getAttribute('data-agent-row')).toBe('claude'), { timeout: 2000 })
  })
})

describe('编码代理 · 在终端执行', () => {
  it('★有新版:「在终端执行」把更新命令交给主窗口的终端', async () => {
    const run = vi.fn(async () => {})
    forge.mainRunInTerminal = run
    render(<AgentsPane />)
    await expand('Claude Code')
    await act(async () => { fireEvent.click(screen.getByText('在终端执行')) })
    expect(run).toHaveBeenCalledWith(expect.stringMatching(/claude"? update$/))
  })
})
