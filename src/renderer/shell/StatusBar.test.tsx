import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { StatusBar } from './StatusBar'
import type { StatusbarUsage } from '@shared/plugins'

// ─── Mock data ───────────────────────────────────────────────────────────────

const provider = {
  id: 'claude',
  displayName: 'Claude',
  installed: true,
  authOk: true,
  models: [],
}

const usage: StatusbarUsage = {
  window5h: { used: 30, limit: 100, resetAt: Date.now() + 2 * 60 * 60 * 1000 },
  weekly: { used: 50, limit: 200 },
  label: 'Claude Pro',
}

const usageByProvider: Record<string, StatusbarUsage> = {
  claude: usage,
}

const base = {
  branch: 'main',
  providers: [provider] as any[],
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('StatusBar usage popover', () => {
  it('T1: clicking pill with usage opens .usage-pop showing window5h + weekly progress bars', () => {
    const { container } = render(
      <StatusBar {...base} usageByProvider={usageByProvider} />,
    )

    // Not rendered until opened
    expect(document.querySelector('.usage-pop')).toBeNull()

    // Click the provider pill
    const pill = screen.getByTitle('Claude')
    fireEvent.click(pill)

    // Popover should now have .on class (visible)
    const pop = document.querySelector('.usage-pop')
    expect(pop).not.toBeNull()
    expect(pop!.classList.contains('on')).toBe(true)
    // ★★Portaled out of the status bar: `.sb-models`(overflow-x:auto) + `.statusbar`(overflow:hidden)
    //  clip anything that pops upward from inside them — the popover "opened" but was invisible.
    expect(container.querySelector('.usage-pop')).toBeNull()
    expect(pop!.closest('.statusbar')).toBeNull()

    // Usage is shown as a percentage now (not raw used/limit):
    // window5h = 30/100 = 30%, weekly = 50/200 = 25%
    expect(pop!.textContent).toContain('30%')
    expect(pop!.textContent).toContain('25%')

    // Progress bars (2 of them — one for each bucket), threshold-colored .sbp-fill
    const bars = document.querySelectorAll('.sbp-fill')
    expect(bars.length).toBeGreaterThanOrEqual(2)

    const widths = Array.from(bars).map(b => (b as HTMLElement).style.width)
    expect(widths).toContain('30%')
    expect(widths).toContain('25%')
    // 30% and 25% are both below the warn threshold → ok tier
    for (const bar of Array.from(bars)) expect(bar.className).toContain('ok')
  })

  it('T2: clicking pill WITHOUT usage data does NOT open .usage-pop', () => {
    const { container } = render(
      // usageByProvider has no entry for 'claude'
      <StatusBar {...base} usageByProvider={{}} />,
    )

    const pill = screen.getByTitle('Claude')
    fireEvent.click(pill)

    // No popover should appear
    expect(document.querySelector('.usage-pop')).toBeNull()
  })

  it('T3: outside click closes the open popover', () => {
    const { container } = render(
      <StatusBar {...base} usageByProvider={usageByProvider} />,
    )

    // Open the popover
    const pill = screen.getByTitle('Claude')
    fireEvent.click(pill)
    expect(document.querySelector('.usage-pop.on')).not.toBeNull()

    // Clicking inside the popover keeps it open
    fireEvent.click(document.querySelector('.usage-pop')!)
    expect(document.querySelector('.usage-pop.on')).not.toBeNull()

    // Click outside (on document body)
    fireEvent.click(document.body)
    expect(document.querySelector('.usage-pop')).toBeNull()
  })

  it('T4: usage with limit:0 renders 0%-width bars, no NaN', () => {
    const zeroLimitUsage: StatusbarUsage = {
      window5h: { used: 0, limit: 0 },
      weekly: { used: 5, limit: 0 },
      label: 'Zero Limit',
    }
    const { container } = render(
      <StatusBar {...base} usageByProvider={{ claude: zeroLimitUsage }} />,
    )
    // Open the popover
    const pill = screen.getByTitle('Claude')
    fireEvent.click(pill)

    const bars = document.querySelectorAll('.sbp-fill')
    expect(bars.length).toBeGreaterThanOrEqual(2)
    for (const bar of Array.from(bars)) {
      const w = (bar as HTMLElement).style.width
      expect(w).toBe('0%')  // must not be NaN%
    }
  })

  it('T5: popover lists per-model weekly windows and extra-usage credits', () => {
    const rich: StatusbarUsage = {
      window5h: { used: 10, limit: 100 },
      weekly: { used: 20, limit: 100 },
      windows: [
        { key: 'seven_day_opus', name: '每周 · Opus', used: 63, limit: 100 },
        { key: 'seven_day_fable', name: '每周 · Fable', used: 96, limit: 100 },
      ],
      credits: { used: 12.34, limit: 50, pct: 24.68 },
      label: 'Claude',
    }
    render(<StatusBar {...base} usageByProvider={{ claude: rich }} />)
    fireEvent.click(screen.getByTitle('Claude'))
    const pop = document.querySelector('.usage-pop')!
    expect(pop.textContent).toContain('每周 · Opus')
    expect(pop.textContent).toContain('63%')
    expect(pop.textContent).toContain('每周 · Fable')
    expect(pop.textContent).toContain('额外额度')
    expect(pop.textContent).toContain('已用 $12.34 / $50.00')
    const fable = Array.from(pop.querySelectorAll('.sbp-bar')).find(b => b.textContent?.includes('Fable'))!
    expect(fable.querySelector('.sbp-fill')!.className).toContain('danger')
  })

  it('T6: popover shows a codex-style balance', () => {
    render(<StatusBar {...base} usageByProvider={{ claude: { credits: { balance: 12.5 } } }} />)
    fireEvent.click(screen.getByTitle('Claude'))
    const pop = document.querySelector('.usage-pop')!
    expect(pop.textContent).toContain('余额 12.50')
    expect(pop.textContent).not.toContain('暂无用量数据')
  })
})

describe('StatusBar usage chip', () => {
  const chipOf = (u?: StatusbarUsage) => {
    const { container } = render(<StatusBar {...base} usageByProvider={u ? { claude: u } : {}} />)
    return container.querySelector('.sb-model .sb-usage') as HTMLElement | null
  }

  it('shows the most constrained window as a mini bar + percent', () => {
    const chip = chipOf({
      window5h: { used: 30, limit: 100 },
      weekly: { used: 50, limit: 200 },
      windows: [{ key: 'seven_day_opus', name: '每周 · Opus', used: 72, limit: 100 }],
    })!
    expect(chip).not.toBeNull()
    expect(chip.querySelector('.sb-upct')!.textContent).toBe('72%')
    expect((chip.querySelector('.sb-ufill') as HTMLElement).style.width).toBe('72%')
    expect(chip.className).toContain('ok')
  })

  it.each([
    [79, 'ok'],
    [80, 'warn'],
    [94, 'warn'],
    [95, 'danger'],
    [100, 'danger'],
  ])('%i%% → %s', (pct, tier) => {
    const chip = chipOf({ window5h: { used: pct, limit: 100 } })!
    expect(chip.className).toBe(`sb-usage ${tier}`)
  })

  it('no chip when there is no usage or no windows', () => {
    expect(chipOf()).toBeNull()
    expect(chipOf({ label: 'Claude', credits: { balance: 3 } })).toBeNull()
  })
})

describe('状态栏额度 · 读不到时也能点开', () => {
  it('★装了额度插件但读失败:点开看到原因 + 刷新', async () => {
    const { render, screen, fireEvent } = await import('@testing-library/react')
    const { StatusBar } = await import('./StatusBar')
    const onRefresh = vi.fn()
    render(<StatusBar providers={[{ id: 'claude', displayName: 'Claude Code', installed: true, models: [] } as never]}
      usageStatusByProvider={{ claude: { pluginId: 'forge-official-claude-usage', error: '钥匙串没授权' } }} onRefreshUsage={onRefresh} />)
    fireEvent.click(screen.getByTitle('Claude Code'))
    expect(screen.getByText('读不到额度:钥匙串没授权')).toBeTruthy()
    fireEvent.click(screen.getByText('刷新'))
    expect(onRefresh).toHaveBeenCalledWith('forge-official-claude-usage')
  })
})

describe('状态栏 · 有额度时省掉名字', () => {
  const u = { window5h: { used: 30, limit: 100, resetAt: Date.now() + 3600e3 } } as never
  it('★默认:名字都不显示(在悬停提示里),有额度的显示额度', async () => {
    const { render, screen } = await import('@testing-library/react')
    const { StatusBar } = await import('./StatusBar')
    render(<StatusBar providers={[
      { id: 'claude', displayName: 'Claude Code', installed: true, models: [] } as never,
      { id: 'gemini', displayName: 'Gemini CLI', installed: true, models: [] } as never,
    ]} usageByProvider={{ claude: u }} />)
    expect(screen.queryByText('Claude Code')).toBeNull()
    expect(screen.getByTitle('Claude Code').textContent).toContain('30%')
    expect(screen.queryByText('Gemini CLI')).toBeNull()
    expect(screen.getByTitle('Gemini CLI')).toBeTruthy()
  })
  it('打开「显示代理名称」:名字回来', async () => {
    const { render, screen } = await import('@testing-library/react')
    const { StatusBar } = await import('./StatusBar')
    render(<StatusBar showAgentNames providers={[{ id: 'claude', displayName: 'Claude Code', installed: true, models: [] } as never]} usageByProvider={{ claude: u }} />)
    expect(screen.getByText('Claude Code')).toBeTruthy()
  })
})
