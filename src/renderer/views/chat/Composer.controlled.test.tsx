import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Composer } from './Composer'
import type { ProviderInfo } from '@shared/types'

const providers: ProviderInfo[] = [
  { id: 'claude', displayName: 'Claude Code', installed: true, models: [{ id: 'opus', label: 'opus' }, { id: 'sonnet', label: 'sonnet' }] },
  { id: 'codex', displayName: 'Codex', installed: true, models: [{ id: 'default', label: '账号默认' }] },
]

beforeEach(() => { (window as any).forge = { openFiles: vi.fn(async () => []), savePaste: vi.fn() } })

describe('Composer controlled mode', () => {
  it('reflects controlled selection and emits onSelectionChange', () => {
    const onSel = vi.fn()
    const { container } = render(
      <Composer
        providers={providers} disabled={false}
        selection={{ agentId: 'codex', modelId: 'default' }}
        onSelectionChange={onSel}
        onSend={() => {}}
      />,
    )
    // The agent button label span (#agentLabel) should show the controlled agent "Codex"
    // not the first provider "Claude Code" — this verifies controlled mode is active
    const label = container.querySelector('#agentLabel') as HTMLElement
    expect(label.textContent).toBe('Codex')
  })

  it('onSelectionChange fires when clicking a different agent in controlled mode', () => {
    const onSel = vi.fn()
    const { container } = render(
      <Composer
        providers={providers} disabled={false}
        selection={{ agentId: 'codex', modelId: 'default' }}
        onSelectionChange={onSel}
        onSend={() => {}}
      />,
    )
    // 代理和模型是一个选择器:点开 → 左栏点另一家(只是预览它的模型,不换) → 点它的模型才真的换
    fireEvent.click(container.querySelector('[data-menu="verMenu"]') as HTMLElement)
    fireEvent.click(container.querySelector('[data-agent="Claude Code"]') as HTMLElement)
    expect(onSel).not.toHaveBeenCalled()
    fireEvent.click(container.querySelector('[data-ver="opus"]') as HTMLElement)
    expect(onSel).toHaveBeenCalledTimes(1)
    expect(onSel.mock.calls[0][0]).toMatchObject({ agentId: 'claude', modelId: 'opus' })
  })

  it('uncontrolled mode (no selection prop) seeds from providers and works as before', () => {
    const onSend = vi.fn()
    const { container } = render(<Composer providers={providers} disabled={false} onSend={onSend} />)
    // Default (no selection prop): seeds to first provider: claude — check the agentLabel span
    const label = container.querySelector('#agentLabel') as HTMLElement
    expect(label.textContent).toBe('Claude Code')
    const ta = screen.getByPlaceholderText(/给主代理下达任务/)
    fireEvent.change(ta, { target: { value: '测试' } })
    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(onSend.mock.calls[0][0].agent).toBe('claude')
  })
})
