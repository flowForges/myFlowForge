import { describe, it, expect } from 'vitest'
import { cursorCookie, normalizeCursor, readCursorToken } from './cursor'

const NOW = 1_700_000_000_000

describe('normalizeCursor', () => {
  it('usage-summary:套餐(美分)按账单周期重置,按量部分算额外额度(美元)', () => {
    const u = normalizeCursor({
      billingCycleEnd: '2026-01-15T00:00:00.000Z',
      individualUsage: { plan: { enabled: true, used: 1500, limit: 2000 }, onDemand: { enabled: true, used: 250, limit: 1000 } },
    })
    expect(u.windows).toEqual([{ key: 'plan', name: '套餐', used: 1500, limit: 2000, resetAt: Date.parse('2026-01-15T00:00:00.000Z') }])
    expect(u.credits).toEqual({ used: 2.5, limit: 10, pct: 25 })
    expect(u.label).toBe('Cursor')
  })
  it('空对象不抛,没有窗口', () => {
    expect(normalizeCursor({}).windows).toBeUndefined()
  })
  it('cookie:JWT 的 sub 取 | 后面拼上令牌;整段 cookie 原样用', () => {
    const jwt = `x.${Buffer.from(JSON.stringify({ sub: 'auth0|user_123' })).toString('base64url')}.y`
    expect(cursorCookie(jwt)).toBe(`user_123%3A%3A${jwt}`)
    expect(cursorCookie('user_1%3A%3Aabc')).toBe('user_1%3A%3Aabc')
  })
})

describe('readCursorToken', () => {
  const none = { readFile: () => { throw new Error() }, keychain: () => '' }
  it('先读桌面版 state.vscdb', () => {
    expect(readCursorToken({ ...none, home: '/h', platform: 'darwin', runSqlite: (db) => { expect(db).toContain('state.vscdb'); return '"CURSOR_TOK"' } })).toBe('CURSOR_TOK')
  })
  it('桌面版未登录 → cursor-agent 的 auth.json → 钥匙串', () => {
    expect(readCursorToken({ home: '/h', platform: 'darwin', runSqlite: () => '', readFile: (p) => { expect(p).toBe('/h/.cursor/auth.json'); return '{"accessToken":"CLI"}' }, keychain: () => '' })).toBe('CLI')
    expect(readCursorToken({ ...none, home: '/h', platform: 'darwin', runSqlite: () => '', keychain: () => 'KC\n' })).toBe('KC')
    expect(() => readCursorToken({ ...none, home: '/h', platform: 'darwin', runSqlite: () => '' })).toThrow(/Cursor 未登录/)
  })
})
