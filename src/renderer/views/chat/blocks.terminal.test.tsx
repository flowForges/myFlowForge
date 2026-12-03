import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { CodeBlock } from './blocks'
import { SendToTerminalCtx } from '../terminal/termBridge'

describe('代码块的「终端」', () => {
  it('命令块才有;没有 Provider(宠物窗)不显示', () => {
    const { rerender } = render(<CodeBlock code="ls" lang="bash" />)
    expect(screen.queryByText('终端')).toBeNull()
    const wrap = (n: React.ReactNode) => <SendToTerminalCtx.Provider value={async () => 'filled'}>{n}</SendToTerminalCtx.Provider>
    rerender(wrap(<CodeBlock code="ls" lang="bash" />)); expect(screen.getByText('终端')).toBeTruthy()
    rerender(wrap(<CodeBlock code="{}" lang="json" />)); expect(screen.queryByText('终端')).toBeNull()
  })
  it('点一下把洗过的命令交出去,按结果显示 已填入 / 已复制', async () => {
    for (const [r, label] of [['filled', '已填入'], ['copied', '已复制']] as const) {
      const send = vi.fn(async () => r)
      const u = render(<SendToTerminalCtx.Provider value={send}><CodeBlock code={'$ ls\na b\n'} lang="console" /></SendToTerminalCtx.Provider>)
      await act(async () => { fireEvent.click(screen.getByText('终端')) })
      expect(send).toHaveBeenCalledWith('ls'); expect(screen.getByText(label)).toBeTruthy()
      u.unmount()
    }
  })
})
