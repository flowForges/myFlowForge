import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeClaude, normalizeExtraUsage, readClaudeToken } from './claude'

const NOW = 1_700_000_000_000

describe('normalizeClaude', () => {
  it('maps five_hour→5h, seven_day→weekly', () => {
    const u = normalizeClaude({
      five_hour: { utilization: 20, resets_at: 1_700_003_600 },
      seven_day: { utilization: 55, resets_at: 1_700_600_000 },
    }, NOW)
    expect(u.window5h).toEqual({ used: 20, limit: 100, resetAt: 1_700_003_600_000 })
    expect(u.weekly).toEqual({ used: 55, limit: 100, resetAt: 1_700_600_000_000 })
    expect(u.label).toBe('Claude')
  })

  it('parses the real ISO-string resets_at the live /oauth/usage endpoint returns', () => {
    // Real response shape: utilization + ISO-8601 resets_at (was being dropped → no reset shown).
    const u = normalizeClaude({
      five_hour: { utilization: 33, resets_at: '2026-06-29T12:20:00.743228+00:00' },
      seven_day: { utilization: 45, resets_at: '2026-07-03T03:00:00.743254+00:00' },
    }, NOW)
    expect(u.window5h).toEqual({ used: 33, limit: 100, resetAt: Date.parse('2026-06-29T12:20:00.743228+00:00') })
    expect(u.weekly).toEqual({ used: 45, limit: 100, resetAt: Date.parse('2026-07-03T03:00:00.743254+00:00') })
  })
})

describe('readClaudeToken', () => {
  it('parses accessToken from keychain JSON on darwin', () => {
    const token = readClaudeToken({
      platform: 'darwin',
      runSecurity: () => JSON.stringify({ claudeAiOauth: { accessToken: 'CT' } }),
    })
    expect(token).toBe('CT')
  })
  // Off macOS there is no Keychain, and Claude Code falls back to a plain file — per its own docs,
  // `%USERPROFILE%\.claude\.credentials.json` on Windows and `~/.claude/.credentials.json` (0600)
  // on Linux. Same JSON payload as the Keychain entry, so the same parser reads it.
  it('reads the credentials file on Windows', () => {
    const token = readClaudeToken({
      platform: 'win32',
      home: 'C:\\Users\\me',
      readCredFile: (p) => {
        expect(p).toBe('C:\\Users\\me\\.claude\\.credentials.json')
        return JSON.stringify({ claudeAiOauth: { accessToken: 'WT' } })
      },
    })
    expect(token).toBe('WT')
  })

  it('reads the credentials file on Linux', () => {
    const token = readClaudeToken({
      platform: 'linux',
      home: '/home/me',
      readCredFile: () => JSON.stringify({ claudeAiOauth: { accessToken: 'LT' } }),
    })
    expect(token).toBe('LT')
  })

  // Claude Code honours CLAUDE_CONFIG_DIR off macOS; the credentials file moves with it.
  it('honours CLAUDE_CONFIG_DIR', () => {
    let seen = ''
    readClaudeToken({
      platform: 'linux',
      home: '/home/me',
      env: { CLAUDE_CONFIG_DIR: '/opt/claude-cfg' },
      readCredFile: (p) => { seen = p; return JSON.stringify({ claudeAiOauth: { accessToken: 'X' } }) },
    })
    expect(seen).toBe('/opt/claude-cfg/.credentials.json')
  })

  it('never shells out to the macOS Keychain off macOS', () => {
    let calledSecurity = false
    expect(() => readClaudeToken({
      platform: 'win32',
      home: 'C:\\Users\\me',
      runSecurity: () => { calledSecurity = true; return '' },
      readCredFile: () => { throw new Error('ENOENT') },
    })).toThrow(/Claude 未登录/)
    expect(calledSecurity).toBe(false)
  })

  it('reports 未登录 (not a platform error) when the credentials file is absent', () => {
    expect(() => readClaudeToken({
      platform: 'win32', home: 'C:\\Users\\me', readCredFile: () => { throw new Error('ENOENT') },
    })).toThrow(/Claude 未登录/)
  })

  it('never leaks the file contents into the error when it is malformed', () => {
    const fn = () => readClaudeToken({ platform: 'win32', home: 'C:\\U', readCredFile: () => 'not-json' })
    expect(fn).toThrow(/Claude 未登录/)
    expect(fn).not.toThrow(/not-json/)
  })
  it('throws when keychain empty', () => {
    expect(() => readClaudeToken({ platform: 'darwin', runSecurity: () => { throw new Error('not found') } })).toThrow(/Claude 未登录/)
  })
  it('throws generic error (no raw content) when keychain returns malformed JSON', () => {
    const fn = () => readClaudeToken({ platform: 'darwin', runSecurity: () => 'not-json' })
    expect(fn).toThrow(/Claude 未登录/)
    expect(fn).not.toThrow(/not-json/)
  })
})

describe('normalizeClaude: per-model weekly windows + extra usage', () => {
  const load = (f: string): unknown => JSON.parse(readFileSync(join(__dirname, '__fixtures__', f), 'utf8'))

  it('surfaces seven_day_<model> and <model>_weekly as labelled windows; skips non-model / null fields', () => {
    const u = normalizeClaude(load('claude-oauth-usage.json'), NOW)
    expect(u.window5h?.used).toBe(12)
    expect(u.weekly?.used).toBe(41)
    const byKey = Object.fromEntries((u.windows ?? []).map(w => [w.key, w]))
    expect(Object.keys(byKey).sort()).toEqual(['seven_day_fable', 'seven_day_opus', 'seven_day_sonnet'])
    expect(byKey.seven_day_opus).toEqual({ key: 'seven_day_opus', name: '每周 · Opus', used: 63, limit: 100, resetAt: 1_798_340_400_000 })
    // resets_at 毫秒也认
    expect(byKey.seven_day_sonnet!.resetAt).toBe(1_798_340_400_000)
    expect(byKey.seven_day_fable).toMatchObject({ name: '每周 · Fable', used: 77, resetAt: Date.parse('2026-12-27T03:00:00+00:00') })
  })

  it('parses extra_usage (cents) into dollars used / limit + pct', () => {
    const u = normalizeClaude(load('claude-oauth-usage.json'), NOW)
    expect(u.credits).toEqual({ used: 12.34, limit: 50, pct: 24.68 })
  })

  it('reads limits[] weekly_scoped entries (0..1 utilization) and ignores disabled extra_usage', () => {
    const u = normalizeClaude(load('claude-oauth-usage-limits.json'), NOW)
    expect(u.windows).toEqual([
      { key: 'seven_day_fable', name: '每周 · Fable', used: 42, limit: 100, resetAt: Date.parse('2026-12-27T03:00:00Z') },
      { key: 'seven_day_opus', name: '每周 · Opus', used: 90, limit: 100, resetAt: 1_798_340_400_000 },
    ])
    expect(u.credits).toBeUndefined()
  })

  it('falls back to seven_day_sonnet as weekly without listing it twice', () => {
    const u = normalizeClaude({ seven_day_sonnet: { utilization: 9 } }, NOW)
    expect(u.weekly?.used).toBe(9)
    expect(u.windows).toBeUndefined()
  })

  it('tolerates garbage input', () => {
    expect(normalizeClaude(null, NOW)).toEqual({ label: 'Claude' })
    expect(normalizeClaude({ limits: 'x', extra_usage: 3, seven_day_opus: 'y' }, NOW)).toEqual({ label: 'Claude' })
  })

  it('extra_usage percent-only / fraction utilization', () => {
    expect(normalizeExtraUsage({ is_enabled: true, utilization: 0.25 })).toEqual({ pct: 25 })
    expect(normalizeExtraUsage({ is_enabled: true, used_credits: 500, monthly_limit: 2000 })).toEqual({ used: 5, limit: 20, pct: 25 })
    expect(normalizeExtraUsage({ is_enabled: true })).toBeUndefined()
  })
})
