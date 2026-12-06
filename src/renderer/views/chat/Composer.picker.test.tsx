import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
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

  it('推理强度只在看当前代理时出现(看别家时那一档还不属于它)', () => {
    const { container } = render(<Composer providers={providers} disabled={false} onSend={vi.fn()}
      selection={{ agentId: 'codex', modelId: 'gpt-6.2-astra', permissionMode: 'auto', browserUse: 'off' }}
      onSelectionChange={vi.fn()} effort="high" onEffortChange={vi.fn()} />)
    open(container)
    expect(container.querySelector('.effort-sec')).not.toBeNull()
    expect(container.querySelector('#verLabel')?.textContent).toBe('GPT-6.2 Astra · 高')
    fireEvent.click(container.querySelector('[data-agent="Claude Code"]') as HTMLElement)
    expect(container.querySelector('.effort-sec')).toBeNull()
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
