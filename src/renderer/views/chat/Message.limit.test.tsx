import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Message, ContinueCtx } from './Message'

describe('额度用完那一条', () => {
  it('★画成「几点后可继续」+「继续」,点了发继续', () => {
    const cont = vi.fn()
    const resetsAt = Date.now() + 3600_000
    render(<ContinueCtx.Provider value={cont}><Message streaming={false} msg={{ id: 'a', who: 'ai', text: '错误: usage limit', ts: '', limit: { resetsAt } }} /></ContinueCtx.Provider>)
    expect(screen.getByRole('status').textContent).toMatch(/额度用完 · .* 后可继续/)
    fireEvent.click(screen.getByText('继续'))
    expect(cont).toHaveBeenCalled()
  })
  it('重置时间已过:说「额度已恢复」', () => {
    render(<Message streaming={false} msg={{ id: 'a', who: 'ai', text: 'x', ts: '', limit: { resetsAt: Date.now() - 1000 } }} />)
    expect(screen.getByRole('status').textContent).toContain('额度已恢复')
  })
})
