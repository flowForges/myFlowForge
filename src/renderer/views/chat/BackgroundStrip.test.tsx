import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { BackgroundStrip } from './BackgroundStrip'

describe('BackgroundStrip', () => {
  it('★只有一个:直接写出是什么', () => {
    render(<BackgroundStrip count={1} tasks={[{ id: 'a', desc: '打 arm64 测试包', since: Date.now() - 120_000 }]} />)
    expect(screen.getByText(/后台:打 arm64 测试包/)).toBeTruthy()
    expect(screen.getByText(/2 分/)).toBeTruthy()
  })
  it('多个:点开列出来', () => {
    render(<BackgroundStrip count={2} tasks={[{ id: 'a', desc: 'A', since: Date.now() }, { id: 'b', desc: 'B', since: Date.now() }]} />)
    fireEvent.click(screen.getByText(/后台 2 个任务在运行/))
    expect(screen.getByText('A')).toBeTruthy()
    expect(screen.getByText('B')).toBeTruthy()
  })
  it('拿不到描述(老 CLI):照旧只写个数', () => {
    render(<BackgroundStrip count={1} />)
    expect(screen.getByText('后台 1 个任务在运行')).toBeTruthy()
  })
})

describe('BackgroundStrip(原有)', async () => {
  const { vi } = await import('vitest')
  it('count=0 时不渲染任何东西', () => {
    const { container } = render(<BackgroundStrip count={0} onStop={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
  it('count=2 时渲染「后台 2 个任务在运行」与「停止」，点击停止调用 onStop', () => {
    const onStop = vi.fn()
    const { container } = render(<BackgroundStrip count={2} onStop={onStop} />)
    expect(container.querySelector('.bg-strip')!.textContent).toContain('后台 2 个任务在运行')
    const btn = container.querySelector('.bg-strip-stop') as HTMLButtonElement
    expect(btn.textContent).toBe('停止')
    btn.click()
    expect(onStop).toHaveBeenCalledTimes(1)
  })
})
