import { describe, it, expect } from 'vitest'
import { mergeClaudeRateLimit } from './claudeLive'
import type { StatusbarUsage } from './types'

const prev: StatusbarUsage = {
  window5h: { used: 10, limit: 100, resetAt: 1_000_000 },
  weekly: { used: 40, limit: 100, resetAt: 2_000_000 },
  windows: [{ key: 'seven_day_opus', name: '每周 · Opus', used: 50, limit: 100 }],
  credits: { used: 1, limit: 50 },
  label: 'Claude',
}

describe('mergeClaudeRateLimit', () => {
  it('five_hour: utilization 0..1 → percent, resetsAt seconds → ms; other windows untouched', () => {
    const u = mergeClaudeRateLimit(prev, { rateLimitType: 'five_hour', utilization: 0.734, resetsAt: 1_798_300_000 })!
    expect(u.window5h).toEqual({ used: 73, limit: 100, resetAt: 1_798_300_000_000 })
    expect(u.weekly).toBe(prev.weekly)
    expect(u.windows).toBe(prev.windows)
    expect(prev.window5h!.used).toBe(10) // 不改原对象
  })

  it('seven_day → weekly', () => {
    expect(mergeClaudeRateLimit(prev, { rateLimitType: 'seven_day', utilization: 0.9 })!.weekly).toEqual({ used: 90, limit: 100, resetAt: 2_000_000 })
  })

  it('updates an existing per-model window in place, adds a new one with a label', () => {
    const a = mergeClaudeRateLimit(prev, { rateLimitType: 'seven_day_opus', utilization: 0.81, resetsAt: 1_800_000_000 })!
    expect(a.windows).toEqual([{ key: 'seven_day_opus', name: '每周 · Opus', used: 81, limit: 100, resetAt: 1_800_000_000_000 }])
    const b = mergeClaudeRateLimit(prev, { rateLimitType: 'seven_day_sonnet', utilization: 0.2 })!
    expect(b.windows?.map(w => w.name)).toEqual(['每周 · Opus', '每周 · Sonnet'])
  })

  it('overage → credits pct, keeps dollar amounts', () => {
    expect(mergeClaudeRateLimit(prev, { rateLimitType: 'overage', utilization: 0.5 })!.credits).toEqual({ used: 1, limit: 50, pct: 50 })
  })

  it('status rejected without utilization → 100%', () => {
    expect(mergeClaudeRateLimit(prev, { rateLimitType: 'five_hour', status: 'rejected' })!.window5h!.used).toBe(100)
  })

  it('works with no cached snapshot', () => {
    expect(mergeClaudeRateLimit(undefined, { rateLimitType: 'five_hour', utilization: 0.1 })).toEqual({ label: 'Claude', window5h: { used: 10, limit: 100 } })
  })

  it('returns undefined for unknown type or no information', () => {
    expect(mergeClaudeRateLimit(prev, { rateLimitType: 'mystery', utilization: 0.5 })).toBeUndefined()
    expect(mergeClaudeRateLimit(prev, {})).toBeUndefined()
    expect(mergeClaudeRateLimit(prev, { rateLimitType: 'five_hour', status: 'allowed' })).toBeUndefined()
    expect(mergeClaudeRateLimit(undefined, { rateLimitType: 'seven_day', resetsAt: 1 })).toBeUndefined()
  })
})
