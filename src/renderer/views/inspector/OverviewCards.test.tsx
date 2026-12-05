import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { OvSessionCard, OvChangesCard, OvRefsCard, OvFold, tildePath } from './OverviewCards'

describe('tildePath', () => {
  it('shortens home dirs', () => {
    expect(tildePath('/Users/me/work/x')).toBe('~/work/x')
    expect(tildePath('/home/me/x')).toBe('~/x')
    expect(tildePath('/opt/x')).toBe('/opt/x')
  })
})

describe('OvSessionCard', () => {
  it('several repos on one branch: the branch is written once, repos as chips', () => {
    const { container } = render(<OvSessionCard agent="Claude Code" model="Opus" perm="完全访问" path="/Users/me/ws"
      repos={[{ name: 'go-blog', branch: 'feat/x' }, { name: 'zgh', branch: 'feat/x' }, { name: 'api', branch: 'feat/x' }]} />)
    expect(container.querySelectorAll('.ov-branch').length).toBe(1)
    expect([...container.querySelectorAll('.ov-repo-chips span')].map(e => e.textContent)).toEqual(['go-blog', 'zgh', 'api'])
    expect(screen.getByText('~/ws')).toBeInTheDocument()
    expect(container.querySelector('.ov-agent')?.textContent).toBe('Claude CodeOpus · 完全访问')
  })
  it('different branches: one row each; more than 4 fold into 还有 N 个', () => {
    const repos = ['a', 'b', 'c', 'd', 'e', 'f'].map((n, i) => ({ name: n, branch: `br-${i}` }))
    const { container } = render(<OvSessionCard agent="Codex" model="gpt" path="/ws" repos={repos} />)
    expect(container.querySelectorAll('.ov-repo').length).toBe(4)
    fireEvent.click(screen.getByText('还有 2 个'))
    expect(container.querySelectorAll('.ov-repo').length).toBe(6)
  })
})

describe('OvChangesCard', () => {
  const ch = (path: string, add: number, del: number) => ({ path, type: 'M' as never, add, del })
  it('several repos: one row per repo with totals; opens the 变更 tab', () => {
    const onOpen = vi.fn()
    const { container } = render(<OvChangesCard onOpen={onOpen} groups={[
      { name: 'go-blog', changes: [ch('a', 10, 2), ch('b', 5, 1)] }, { name: 'idle', changes: [] }, { name: 'api', changes: [ch('c', 1, 0)] },
    ]} />)
    expect([...container.querySelectorAll('.ov-chg-p')].map(e => e.textContent)).toEqual(['go-blog', 'api'])
    expect(container.querySelector('.ic-card-h')?.textContent).toContain('+16')
    fireEvent.click(screen.getByText('查看全部改动 →'))
    expect(onOpen).toHaveBeenCalled()
  })
  it('one repo: first 3 files; nothing changed → no card', () => {
    const { container, rerender } = render(<OvChangesCard onOpen={() => {}} groups={[{ name: 'x', changes: [ch('1', 1, 0), ch('2', 1, 0), ch('3', 1, 0), ch('4', 1, 0)] }]} />)
    expect(container.querySelectorAll('.ov-chg').length).toBe(3)
    rerender(<OvChangesCard onOpen={() => {}} groups={[{ name: 'x', changes: [] }]} />)
    expect(container.querySelector('.ov-changes')).toBeNull()
  })
})

describe('OvRefsCard / OvFold', () => {
  it('images become thumbnails (max 4), loaded through imageFile; the rest fold behind 全部', () => {
    ;(window as any).forge = { imageFile: vi.fn(async () => ({ dataUrl: 'data:image/png;base64,AA' })) }
    const refs = [1, 2, 3, 4, 5].map(i => ({ name: `img-${i}.png`, path: `/ws/.forge/attachments/img-${i}.png`, size: 1 })).concat([{ name: 'notes.txt', path: '/ws/notes.txt', size: 1 }])
    const { container } = render(<OvRefsCard refs={refs} bases={['/ws']} onOpen={() => {}} />)
    expect(container.querySelectorAll('.ov-thumb').length).toBe(4)
    expect((window as any).forge.imageFile).toHaveBeenCalledTimes(4)
    fireEvent.click(screen.getByText('全部 6 个 →'))
    expect(container.querySelectorAll('.ov-thumb').length).toBe(5)
  })
  it('fold opens on click', () => {
    render(<OvFold title="已加载的技能和 MCP" summary="plan · 1"><div>inside</div></OvFold>)
    expect(screen.queryByText('inside')).toBeNull()
    fireEvent.click(screen.getByText('已加载的技能和 MCP'))
    expect(screen.getByText('inside')).toBeInTheDocument()
  })
})
