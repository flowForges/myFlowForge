import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryChip, resetMemoryHistory, pushSample, sparkPoints } from './MemoryChip'

const snap = (total: number) => ({ totalMb: total, at: 0,
  app: [{ label: '主窗口', mb: 400, count: 1 }, { label: '主进程', mb: 150, count: 1 }],
  children: [{ label: 'Claude Code', mb: total - 550, count: 2 }] })

beforeEach(() => {
  resetMemoryHistory()
  ;(window as any).forge = {
    appMemory: vi.fn().mockResolvedValueOnce(snap(1900)).mockResolvedValueOnce(snap(1900)).mockResolvedValue(snap(1500)),
    appMemoryRelease: vi.fn(async () => ({ stopped: 1 })),
  }
})

describe('MemoryChip', () => {
  it('★显示总量;点开看分组和小计;释放后飘出省了多少、按钮变「已释放」、变少的行标绿', async () => {
    const { container } = render(<MemoryChip />)
    await waitFor(() => expect(screen.getByText('1.9 GB')).toBeTruthy())
    expect(container.querySelector('.sb-mem svg')).not.toBeNull()
    fireEvent.click(screen.getByText('1.9 GB'))
    await waitFor(() => expect(screen.getByText('Claude Code')).toBeTruthy())
    expect(screen.getByText('×2')).toBeTruthy()
    expect(screen.getByText('它拉起的')).toBeTruthy()
    expect(document.querySelectorAll('.mem-stack i')).toHaveLength(3)
    await act(async () => { fireEvent.click(screen.getByText('释放内存')) })
    await waitFor(() => expect(screen.getByText('省下 400 MB')).toBeTruthy())
    expect(screen.getByText('已释放 · 关了 1 个空闲进程')).toBeTruthy()
    const drop = [...document.querySelectorAll('.mem-row.drop')].map(r => r.textContent)
    expect(drop).toEqual([expect.stringContaining('Claude Code')])
  })
  it('空名字 / 不到 1 MB 的分项不画(不留空白行)', async () => {
    ;(window as any).forge.appMemory = vi.fn().mockResolvedValue({ totalMb: 600, at: 0,
      app: [{ label: '主窗口', mb: 400 }], children: [{ label: '', mb: 30 }, { label: 'git', mb: 0.3 }, { label: 'node', mb: 170, count: 3 }] })
    render(<MemoryChip />)
    await waitFor(() => expect(screen.getByText('600 MB')).toBeTruthy())
    fireEvent.click(screen.getByText('600 MB'))
    await waitFor(() => expect(screen.getByText('node')).toBeTruthy())
    expect(document.querySelectorAll('.mem-row')).toHaveLength(2)
  })
  it('没有 appMemory(旧 preload)就不显示', () => {
    ;(window as any).forge = {}
    const { container } = render(<MemoryChip />)
    expect(container.textContent).toBe('')
  })
})

describe('走势', () => {
  it('折线点按最小~最大值铺满高度', () => {
    pushSample(0, 100); pushSample(10 * 60_000, 200); pushSample(31 * 60_000, 300)
    // 第一笔(0 分)已经出了窗口
    expect(sparkPoints([200, 300], 10, 10, 0)).toBe('0.0,10.0 10.0,0.0')
  })
  it('一个点画成平线,不报错', () => {
    expect(sparkPoints([5], 10, 10, 0).split(' ')).toHaveLength(2)
  })
})
