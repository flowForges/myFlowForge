import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'
import { Composer } from './Composer'
import type { ProviderInfo } from '@shared/types'

const providers: ProviderInfo[] = [
  { id: 'claude', displayName: 'Claude Code', installed: true, models: [{ id: 'opus', label: 'Opus 4.8' }, { id: 'sonnet', label: 'Sonnet 4.8' }] },
  { id: 'codex', displayName: 'Codex', installed: true, models: [{ id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high'] }] },
  { id: 'kimi', displayName: 'Kimi', installed: false, models: [{ id: 'k2', label: 'k2' }] },
]
const open = (c: HTMLElement) => fireEvent.click(c.querySelector('[data-menu="verMenu"]') as HTMLElement)
beforeEach(() => { (window as any).forge = { openFiles: vi.fn(async () => []), savePaste: vi.fn() } })

describe('Composer · 代理 + 模型一个选择器', () => {
  it('按钮上是当前代理的图标 + 模型名;代理名只给读屏软件', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} />)
    const btn = container.querySelector('.cb-model') as HTMLElement
    expect(btn.querySelector('#verLabel')?.textContent).toBe('Opus 4.8')
    expect(btn.querySelector('#agentLabel')?.textContent).toBe('Claude Code')
    expect(btn.querySelector('.mc-logo-sm')).not.toBeNull()
    // 底栏不再有单独的代理按钮
    expect(container.querySelector('[data-menu="agentMenu"]')).toBeNull()
  })

  it('左栏只列装了的代理;点一下只换右栏的模型列表,不换当前代理', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} />)
    open(container)
    expect([...container.querySelectorAll('.mp-agent-n')].map(e => e.textContent)).toEqual(['Claude Code', 'Codex'])
    expect([...container.querySelectorAll('.mp-models [data-ver]')].map(e => e.getAttribute('data-ver'))).toContain('opus')
    fireEvent.click(container.querySelector('[data-agent="Codex"]') as HTMLElement)
    expect([...container.querySelectorAll('.mp-models [data-ver]')].map(e => e.getAttribute('data-ver'))).toContain('gpt-6.2-astra')
    expect(container.querySelector('#verLabel')?.textContent).toBe('Opus 4.8')   // 还没换
  })

  it('点另一家的模型 = 一步换掉代理和模型', () => {
    const onSend = vi.fn()
    const { container } = render(<Composer providers={providers} disabled={false} onSend={onSend} />)
    open(container)
    fireEvent.click(container.querySelector('[data-agent="Codex"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-ver="gpt-6.2-astra"]') as HTMLElement)
    expect(container.querySelector('#verLabel')?.textContent).toBe('GPT-6.2 Astra')
    expect(container.querySelector('#agentLabel')?.textContent).toBe('Codex')
    fireEvent.change(container.querySelector('textarea')!, { target: { value: 'hi' } })
    fireEvent.keyDown(container.querySelector('textarea')!, { key: 'Enter', metaKey: true })
    expect(onSend.mock.calls[0][0]).toMatchObject({ agent: 'codex', model: 'gpt-6.2-astra' })
  })

  it('推理强度跟着「正在看的那一家」走 —— 点 Codex 就显示 Codex 的档位', () => {
    const onSelectionChange = vi.fn(), onEffortChange = vi.fn()
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()}
      selection={{ agentId: 'claude', modelId: 'opus', permissionMode: 'auto', browserUse: 'off' }}
      onSelectionChange={onSelectionChange} effort="high" onEffortChange={onEffortChange} />)
    open(container)
    // 当前是 claude:5 档 + 默认,选中「高」
    expect([...container.querySelectorAll('[data-effort]')].map(e => e.getAttribute('data-effort')))
      .toEqual(['default', 'low', 'medium', 'high', 'xhigh', 'max'])
    expect(container.querySelector('[data-effort="high"]')?.className).toContain('on')
    // 左栏点到 Codex:换成它那三档,且不再显示 claude 的选中态
    fireEvent.click(container.querySelector('[data-agent="Codex"]') as HTMLElement)
    expect([...container.querySelectorAll('[data-effort]')].map(e => e.getAttribute('data-effort')))
      .toEqual(['default', 'low', 'medium', 'high'])
    expect(container.querySelector('[data-effort="high"]')?.className).not.toContain('on')
    // 在别家的档位上点一下 = 换到那一家 + 设这个档
    fireEvent.click(container.querySelector('[data-effort="medium"]') as HTMLElement)
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({ agentId: 'codex', modelId: 'gpt-6.2-astra' }))
    expect(onEffortChange).toHaveBeenCalledWith('medium')
  })
  it('权限是一行彩色文字,没有盾牌图标,点开还能选', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} />)
    const perm = container.querySelector('[data-menu="permMenu"]') as HTMLElement
    expect(perm.textContent).toBe('自动(工作区)')
    expect(perm.querySelector('svg')).toBeNull()
    expect(perm.className).toContain('perm-auto')
    fireEvent.click(perm)
    fireEvent.click(container.querySelector('[data-perm="full"]') as HTMLElement)
    expect((container.querySelector('[data-menu="permMenu"]') as HTMLElement).className).toContain('perm-full')
  })
})

describe('Composer · 「+」菜单里的技能和 MCP', () => {
  const skills = [
    { cmd: '/forge-workflow', title: 'forge-workflow', desc: '', template: '/forge-workflow ', kind: 'skill' as const },
    { cmd: '/pdf', title: 'pdf', desc: '', template: '/pdf ', kind: 'skill' as const },
    { cmd: '/cmd', title: '普通命令', desc: '', template: '/cmd ', kind: 'command' as const },
  ]
  const openTools = (c: HTMLElement) => fireEvent.click(c.querySelector('[data-menu="toolsMenu"]') as HTMLElement)

  it('只列技能(不列普通命令);点一个把它填进输入框', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} dynamicCommands={skills} />)
    openTools(container)
    expect([...container.querySelectorAll('[data-skill]')].map(e => e.getAttribute('data-skill'))).toEqual(['/forge-workflow', '/pdf'])
    fireEvent.click(container.querySelector('[data-skill="/pdf"]') as HTMLElement)
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('/pdf ')
  })

  it('「全部」把「/」菜单打开', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} dynamicCommands={skills} />)
    openTools(container)
    fireEvent.click(container.querySelector('[data-tool="all-skills"]') as HTMLElement)
    expect((container.querySelector('textarea') as HTMLTextAreaElement).value).toBe('/')
    expect(container.querySelector('.slash-pop')).not.toBeNull()
  })

  it('MCP:带连接状态,点开 MCP 面板;打开菜单时才去取列表', () => {
    const onToolsOpen = vi.fn(), onOpenMcp = vi.fn()
    const { container, rerender } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} onToolsOpen={onToolsOpen} onOpenMcp={onOpenMcp} />)
    expect(onToolsOpen).not.toHaveBeenCalled()
    openTools(container)
    expect(onToolsOpen).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-mcp]')).toBeNull()      // 还没取到 → 不占位
    rerender(<Composer providers={providers} disabled={false} onSend={vi.fn()} onToolsOpen={onToolsOpen} onOpenMcp={onOpenMcp}
      mcpSummary={[{ name: 'forge', ok: true, tools: 12 }, { name: 'github', ok: false }]} />)
    const rows = [...container.querySelectorAll('[data-mcp]')] as HTMLElement[]
    expect(rows.map(r => r.textContent)).toEqual(['forge12 个工具', 'github未连接'])
    fireEvent.click(rows[0])
    expect(onOpenMcp).toHaveBeenCalled()
  })

  it('没有技能也没有 MCP 时,不出空分组', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} mcpSummary={[]} />)
    openTools(container)
    expect(container.querySelector('.tools-sec')).toBeNull()
  })
})

describe('Composer · 绘图', () => {
  beforeEach(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => new Proxy({}, { get: () => () => {}, set: () => true })) as never
    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,PNGDATA') as never
    HTMLCanvasElement.prototype.getBoundingClientRect = vi.fn(() => ({ left: 0, top: 0, width: 300, height: 200, right: 300, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })) as never
  })

  it('「+」→ 绘图 → 画 → 添加到对话 = 多一个图片附件', async () => {
    const onPaste = vi.fn(async (f: { name: string; dataBase64: string }) => ({ name: f.name, path: '/tmp/' + f.name, size: 10 }))
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} onPaste={onPaste} />)
    fireEvent.click(container.querySelector('[data-menu="toolsMenu"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-tool="sketch"]') as HTMLElement)
    const cv = container.querySelector('.sk-canvas') as HTMLCanvasElement
    cv.setPointerCapture = vi.fn()
    fireEvent.pointerDown(cv, { clientX: 10, clientY: 10 })
    fireEvent.pointerMove(cv, { clientX: 90, clientY: 70 })
    fireEvent.pointerUp(cv)
    await act(async () => { fireEvent.click(container.querySelector('.sk-btn.pri') as HTMLElement) })
    await act(async () => { await new Promise(r => requestAnimationFrame(r)) })
    expect(onPaste).toHaveBeenCalledTimes(1)
    expect(onPaste.mock.calls[0][0]).toMatchObject({ dataBase64: 'PNGDATA' })
    expect(onPaste.mock.calls[0][0].name).toMatch(/^sketch-\d{6}\.png$/)
    expect(container.querySelector('.sk-back')).toBeNull()
    expect(container.querySelector('.attach-name')?.textContent).toMatch(/^sketch-/)
  })

  it('没有 onPaste(存不下图)时不给绘图入口', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()} />)
    fireEvent.click(container.querySelector('[data-menu="toolsMenu"]') as HTMLElement)
    expect(container.querySelector('[data-tool="sketch"]')).toBeNull()
  })
})
