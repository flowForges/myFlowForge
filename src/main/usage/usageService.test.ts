import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CLAUDE_LIVE_FRESH_MS, ingestClaudeRateLimit, isNativeUsage, resetClaudeLiveState, runUsagePlugin } from './usageService'
import type { StatusbarUsage } from './types'
import type { InstalledPlugin } from '../plugins/pluginSchema'

const base: InstalledPlugin = { id: 'forge-official-codex-usage', dir: '', type: 'statusbar-usage', provider: 'codex', name: 'Codex', entry: 'native', refreshSec: 300, enabled: true, native: true }

describe('isNativeUsage', () => {
  it('true for native statusbar-usage', () => { expect(isNativeUsage(base)).toBe(true) })
  it('false when native flag absent', () => { expect(isNativeUsage({ ...base, native: false })).toBe(false) })
})

describe('runUsagePlugin', () => {
  it('returns ok with adapter data', async () => {
    const r = await runUsagePlugin(base, { fetchers: { codex: async () => ({ window5h: { used: 1, limit: 2 }, label: 'Codex' }) } })
    expect(r).toEqual({ ok: true, type: 'statusbar-usage', data: { window5h: { used: 1, limit: 2 }, label: 'Codex' } })
  })
  it('returns sanitized error on throw (no token leakage)', async () => {
    const r = await runUsagePlugin(base, { fetchers: { codex: async () => { throw new Error('boom Bearer sk-SECRET') } } })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).not.toMatch(/SECRET/)
      expect(r.error).not.toMatch(/Bearer/)
    }
  })
  it('redacts bare long token (no Bearer prefix) in error message', async () => {
    const r = await runUsagePlugin(base, {
      fetchers: {
        codex: async () => {
          throw new Error('failed for token abcdefghijklmnopqrstuvwxyz0123456789ABCDEF')
        },
      },
    })
    expect(r.ok).toBe(false)
    if (!r.ok) {
      expect(r.error).not.toMatch(/abcdefghijklmnopqrstuvwxyz/)
    }
  })
  it('errors for unknown provider', async () => {
    const r = await runUsagePlugin({ ...base, provider: 'nope' }, { fetchers: {} })
    expect(r.ok).toBe(false)
  })
  it('maps HTTP 403 to a re-login hint', async () => {
    const r = await runUsagePlugin(base, { fetchers: { codex: async () => { throw new Error('HTTP 403') } } })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/重新登录/)
  })
  it('maps fetch failed to a proxy/network hint', async () => {
    const r = await runUsagePlugin(base, { fetchers: { codex: async () => { throw new Error('fetch failed') } } })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/代理|网络/)
  })
})

describe('ingestClaudeRateLimit', () => {
  const claudePlugin: InstalledPlugin = { ...base, id: 'forge-official-claude-usage', provider: 'claude', name: 'Claude' }
  beforeEach(() => resetClaudeLiveState())

  function fakeScheduler(data?: StatusbarUsage) {
    const pushed: { id: string; type: string; data: unknown }[] = []
    return {
      pushed,
      snapshot: () => ({
        plugins: [claudePlugin],
        results: data ? { [claudePlugin.id]: { ok: true, type: 'statusbar-usage', data, at: 1 } } : {},
      }),
      pushResult: (id: string, type: string, d: unknown) => { pushed.push({ id, type, data: d }); return true },
    }
  }

  it('merges into the scheduler result and pushes it (broadcast path)', () => {
    const s = fakeScheduler({ window5h: { used: 10, limit: 100 }, weekly: { used: 40, limit: 100 }, label: 'Claude' })
    const out = ingestClaudeRateLimit({ rateLimitType: 'five_hour', utilization: 0.5, resetsAt: 1_800_000_000 }, { scheduler: s, nowMs: 0 })
    expect(out?.window5h).toEqual({ used: 50, limit: 100, resetAt: 1_800_000_000_000 })
    expect(out?.weekly?.used).toBe(40)
    expect(s.pushed).toEqual([{ id: claudePlugin.id, type: 'statusbar-usage', data: out }])
  })

  it('does not push for unknown types', () => {
    const s = fakeScheduler()
    expect(ingestClaudeRateLimit({ rateLimitType: 'nope', utilization: 0.5 }, { scheduler: s })).toBeUndefined()
    expect(s.pushed).toEqual([])
  })

  it('skips the HTTP poll for 10 min after a live update, then polls again', async () => {
    const fetch = vi.fn(async () => ({ window5h: { used: 1, limit: 100 }, label: 'Claude' }))
    ingestClaudeRateLimit({ rateLimitType: 'five_hour', utilization: 0.3 }, { scheduler: null, nowMs: 1_000 })
    const r1 = await runUsagePlugin(claudePlugin, { fetchers: { claude: fetch }, nowMs: 1_000 + 9 * 60_000, http: {} as never })
    expect(fetch).not.toHaveBeenCalled()
    expect(r1).toEqual({ ok: true, type: 'statusbar-usage', data: { label: 'Claude', window5h: { used: 30, limit: 100 } } })
    await runUsagePlugin(claudePlugin, { fetchers: { claude: fetch }, nowMs: 1_000 + CLAUDE_LIVE_FRESH_MS, http: {} as never })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
