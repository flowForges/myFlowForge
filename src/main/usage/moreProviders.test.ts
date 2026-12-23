import { describe, it, expect } from 'vitest'
import { findCopilotToken, normalizeCopilot } from './copilot'
import { normalizeKimi, readKimiToken } from './kimi'
import { findDeepseekKey, normalizeDeepseek } from './deepseek'

describe('Copilot', () => {
  it('quota_snapshots:不限的跳过,有数的算已用', () => {
    const u = normalizeCopilot({
      quota_reset_date: '2026-01-01',
      quota_snapshots: {
        chat: { unlimited: true },
        completions: { unlimited: true },
        premium_interactions: { entitlement: 300, remaining: 120, percent_remaining: 40, unlimited: false },
      },
    })
    expect(u.windows).toEqual([{ key: 'premium_interactions', name: '高级请求', used: 180, limit: 300, resetAt: Date.parse('2026-01-01') }])
  })
  it('免费版没有高级请求(entitlement 0)不算用完', () => {
    const u = normalizeCopilot({ quota_snapshots: {
      premium_interactions: { entitlement: 0, remaining: 0, percent_remaining: 0, has_quota: false, unlimited: false },
      chat: { entitlement: 200, remaining: 200, unlimited: false },
    } })
    expect(u.windows?.map((w) => [w.key, w.used, w.limit])).toEqual([['chat', 0, 200]])
  })
  it('全不限 → 不限;免费版 monthly / limited 两张表', () => {
    expect(normalizeCopilot({ quota_snapshots: { chat: { unlimited: true } } }).credits).toEqual({ unlimited: true })
    const f = normalizeCopilot({ monthly_quotas: { chat: 50, completions: 2000 }, limited_user_quotas: { chat: 40, completions: 1500 } })
    expect(f.windows?.map((w) => [w.key, w.used, w.limit])).toEqual([['chat', 10, 50], ['completions', 500, 2000]])
  })
  it('令牌:环境变量 → config.json 明文 → 钥匙串 → gh', async () => {
    expect(await findCopilotToken({ env: { GH_TOKEN: 'gho_env' }, exec: async () => '' })).toBe('gho_env')
    expect(await findCopilotToken({ env: {}, readFile: () => '{ "copilot_tokens": { "https://github.com:me": "gho_abcdefghijklmnopqrstuvwxyz" } }', exec: async () => '' })).toBe('gho_abcdefghijklmnopqrstuvwxyz')
    const calls: string[] = []
    expect(await findCopilotToken({ env: {}, platform: 'darwin', readFile: () => { throw new Error() }, exec: async (c) => { calls.push(c); return c === 'gh' ? 'gho_gh' : '' } })).toBe('gho_gh')
    expect(calls).toEqual(['security', 'gh'])
    await expect(findCopilotToken({ env: {}, platform: 'linux', readFile: () => { throw new Error() }, exec: async () => '' })).rejects.toThrow(/Copilot 未登录/)
  })
})

describe('Kimi', () => {
  it('usage = 每周;300 分钟的 limit = 5 小时;其它窗口按名字列出', () => {
    const u = normalizeKimi({
      usage: { limit: '1000', used: '250', resetTime: '2026-01-05T00:00:00Z' },
      limits: [
        { window: { duration: 300, timeUnit: 'TIME_UNIT_MINUTE' }, detail: { limit: '100', used: '30', resetTime: '2026-01-01T05:00:00Z' } },
        { window: { duration: 1, timeUnit: 'TIME_UNIT_DAY' }, detail: { limit: 400, used: 10 } },
      ],
    })
    expect(u.weekly).toEqual({ used: 250, limit: 1000, resetAt: Date.parse('2026-01-05T00:00:00Z') })
    expect(u.window5h).toEqual({ used: 30, limit: 100, resetAt: Date.parse('2026-01-01T05:00:00Z') })
    expect(u.windows).toEqual([{ key: 'limit-0', name: '1 天', used: 10, limit: 400 }])
  })
  it('令牌:新版目录优先;过期的不用,提示打开 kimi', () => {
    const files: Record<string, string> = {
      '/h/.kimi-code/credentials/kimi-code.json': JSON.stringify({ access_token: 'new', expires_at: 2000 }),
      '/h/.kimi/credentials/kimi-code.json': JSON.stringify({ access_token: 'old', expires_at: 0 }),
    }
    const read = (p: string) => { if (!(p in files)) throw new Error(); return files[p] }
    expect(readKimiToken({ home: '/h', env: {}, readFile: read, nowMs: 1000_000 })).toBe('new')
    expect(readKimiToken({ home: '/h', env: {}, readFile: read, nowMs: 3000_000 })).toBe('old')
    delete files['/h/.kimi/credentials/kimi-code.json']
    expect(() => readKimiToken({ home: '/h', env: {}, readFile: read, nowMs: 3000_000 })).toThrow(/过期/)
  })
})

describe('DeepSeek', () => {
  it('余额:优先人民币', () => {
    expect(normalizeDeepseek({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '1.00' }, { currency: 'CNY', total_balance: '110.50' }] }).credits)
      .toEqual({ balance: 110.5, currency: 'CNY' })
    expect(() => normalizeDeepseek({ balance_infos: [] })).toThrow(/余额/)
  })
  it('key:环境变量 → ~/.reasonix 里的配置', () => {
    expect(findDeepseekKey({ env: { DEEPSEEK_API_KEY: 'sk-env' } })).toBe('sk-env')
    const key = 'sk-' + 'a'.repeat(32)
    expect(findDeepseekKey({ env: {}, home: '/h', listDir: (d) => (d === '/h/.reasonix' ? ['config.json', 'cache.bin'] : []), readFile: (p) => (p === '/h/.reasonix/config.json' ? `{"apiKey":"${key}"}` : '') })).toBe(key)
    expect(() => findDeepseekKey({ env: {}, home: '/h', listDir: () => [], readFile: () => '' })).toThrow(/DeepSeek API key/)
  })
})
