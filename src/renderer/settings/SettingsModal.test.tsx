import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { SettingsModal } from './SettingsModal'

describe('SettingsModal tab routing', () => {
  it('defaults to appearance and switches panes on nav click', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    render(<SettingsModal open onClose={() => {}} renderPane={renderPane} />)
    expect(screen.getByTestId('pane').textContent).toBe('appearance')
    fireEvent.click(screen.getByText('网络代理'))
    expect(screen.getByTestId('pane').textContent).toBe('agents')
    fireEvent.click(screen.getByText('项目设置'))
    expect(screen.getByTestId('pane').textContent).toBe('project')
  })

  it('opens to the pane specified by initialPane', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    render(<SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="workflow" />)
    expect(screen.getByTestId('pane').textContent).toBe('workflow')
    // the nav button for workflow should have class "on"
    const wfNav = document.querySelector('[data-set="workflow"]') as HTMLElement
    expect(wfNav?.className).toContain('on')
  })

  it('falls back off a pane that disappears from the nav while open (disabling NSFW)', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    const { rerender } = render(
      <SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="nsfw" showNsfw />,
    )
    expect(screen.getByTestId('pane').textContent).toBe('nsfw')
    // User disables the NSFW extension: showNsfw flips false while the modal stays open. The 'nsfw'
    // nav item is filtered out, so the right pane must not keep rendering it.
    rerender(<SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="nsfw" showNsfw={false} />)
    expect(screen.getByTestId('pane').textContent).not.toBe('nsfw')
    expect(screen.getByTestId('pane').textContent).toBe('appearance')
    expect(document.querySelector('[data-set="nsfw"]')).toBeNull()
  })

  it('resets to the new initialPane when closed then reopened', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    const { rerender } = render(<SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="workflow" />)
    expect(screen.getByTestId('pane').textContent).toBe('workflow')
    // close
    rerender(<SettingsModal open={false} onClose={() => {}} renderPane={renderPane} initialPane="project" />)
    // reopen with different initialPane
    rerender(<SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="project" />)
    expect(screen.getByTestId('pane').textContent).toBe('project')
  })

  it('has a 电脑操作 nav row that routes to computerUse', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    render(<SettingsModal open onClose={() => {}} renderPane={renderPane} />)
    fireEvent.click(screen.getByText('电脑操作'))
    expect(screen.getByTestId('pane').textContent).toBe('computerUse')
  })
})

describe('SettingsModal move / resize', () => {
  const pane = () => <div />
  const box = () => document.querySelector('.settings') as HTMLElement
  it('drags the header to move the window', () => {
    render(<SettingsModal open onClose={() => {}} renderPane={pane} />)
    const head = document.querySelector('.set-head') as HTMLElement
    head.setPointerCapture = () => {}
    fireEvent.pointerDown(head, { button: 0, clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.pointerMove(head, { clientX: 160, clientY: 130, pointerId: 1 })
    fireEvent.pointerUp(head, { pointerId: 1 })
    expect(box().style.transform).toBe('translate(60px, 30px)')
  })
  it('does not start a drag from the header buttons', () => {
    const onClose = vi.fn()
    render(<SettingsModal open onClose={onClose} renderPane={pane} />)
    const x = document.querySelector('.set-x') as HTMLElement
    fireEvent.pointerDown(x, { button: 0, clientX: 100, clientY: 100, pointerId: 1 })
    fireEvent.click(x)
    expect(onClose).toHaveBeenCalled()
    expect(box().style.transform).toBe('translate(0px, 0px)')
  })
  it('resizes from the corner and remembers the size', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) } })
    render(<SettingsModal open onClose={() => {}} renderPane={pane} />)
    const se = document.querySelector('.set-resize-se') as HTMLElement
    se.setPointerCapture = () => {}
    fireEvent.pointerDown(se, { button: 0, clientX: 500, clientY: 500, pointerId: 1 })
    fireEvent.pointerMove(se, { clientX: 600, clientY: 540, pointerId: 1 })
    fireEvent.pointerUp(se, { pointerId: 1 })
    expect(box().style.width).toBe('860px')
    expect(box().style.height).toBe('600px')
    expect(JSON.parse(store.get('settingsSize')!)).toEqual({ w: 860, h: 600 })
    vi.unstubAllGlobals()
  })
})

describe('SettingsModal 分组 + 合并页', () => {
  it('★老的子页 key 照样能打开:落在父页上,标签选中那一页', () => {
    const renderPane = vi.fn((key: string) => <div data-testid="pane">{key}</div>)
    render(<SettingsModal open onClose={() => {}} renderPane={renderPane} initialPane="plugins" />)
    expect(screen.getByTestId('pane').textContent).toBe('plugins')
    expect(document.querySelector('.set-nav button.on')!.textContent).toContain('能力扩展')
    expect(screen.getByRole('tab', { name: '插件' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: 'MCP' }))
    expect(screen.getByTestId('pane').textContent).toBe('mcp')
  })
  it('合并进标签的页不再单独占一行导航', () => {
    render(<SettingsModal open onClose={() => {}} renderPane={() => null} />)
    const labels = [...document.querySelectorAll('.set-nav button')].map(b => b.textContent)
    for (const gone of ['壁纸背景', '应用图标', '自定义阶段', 'Hook 库', '技能市场', '加载项', '插件', '调试日志', '共享本机']) {
      expect(labels.some(l => l === gone)).toBe(false)
    }
    expect(document.querySelectorAll('.set-nav-h').length).toBeGreaterThanOrEqual(4)
  })
})
