import { describe, it, expect } from 'vitest'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fetchQoderUsage, normalizeQoder, runQoderCli } from './qoder'
import type { HttpClient } from './types'

const noHttp: HttpClient = { getJson: async () => { throw new Error('no') }, postJson: async () => { throw new Error('no') } }

describe('Qoder 额度', () => {
  it('qodercli 回的驼峰结构 → 套餐积分 / 加量包,到期时间当重置时间', () => {
    const u = normalizeQoder({
      userId: 'u', userType: 'pro', totalUsagePercentage: 40, expiresAt: 1_800_000_000_000,
      userQuota: { total: 2000, used: 800, remaining: 1200, percentage: 0.4, unit: 'credits' },
      addOnQuota: { total: 500, used: 0, remaining: 500, percentage: 0 },
    })
    expect(u.windows).toEqual([
      { key: 'quota', name: '套餐积分', used: 800, limit: 2000, resetAt: 1_800_000_000_000 },
      { key: 'addon', name: '加量包', used: 0, limit: 500 },
    ])
  })
  it('接口原样的下划线结构也认;只有总百分比时退化成一条', () => {
    expect(normalizeQoder({ user_quota: { total: 100, remaining: 25 }, expires_at: 1_800_000_000 }).windows?.[0])
      .toEqual({ key: 'quota', name: '套餐积分', used: 75, limit: 100, resetAt: 1_800_000_000_000 })
    expect(normalizeQoder({ totalUsagePercentage: 12.4 }).windows).toEqual([{ key: 'total', name: '积分', used: 12, limit: 100 }])
    expect(() => normalizeQoder({})).toThrow(/没有返回额度/)
  })
  it('默认走 qodercli;没装就说怎么办', async () => {
    const u = await fetchQoderUsage(noHttp, undefined, { findBin: async () => '/bin/qodercli', run: async (bin) => { expect(bin).toBe('/bin/qodercli'); return { userQuota: { total: 10, used: 1 } } } })
    expect(u.windows?.[0].used).toBe(1)
    await expect(fetchQoderUsage(noHttp, undefined, { findBin: async () => null })).rejects.toThrow(/没找到 qodercli/)
  })
  it('贴了 PAT:先换登录令牌再查,国际版不行试国内版', async () => {
    const seen: string[] = []
    const http: HttpClient = {
      postJson: async (url) => { seen.push(url); if (url.includes('qoder.sh')) throw new Error('HTTP 401'); return { token: 'T' } },
      getJson: async (url, h) => { seen.push(url); expect(h.authorization).toBe('Bearer T'); return { user_quota: { total: 10, used: 5 } } },
    }
    const u = await fetchQoderUsage(http, 'pat-x')
    expect(u.windows?.[0]).toMatchObject({ used: 5, limit: 10 })
    expect(seen).toEqual(['https://openapi.qoder.sh/api/v1/jobToken/exchange', 'https://openapi.qoder.com.cn/api/v1/jobToken/exchange', 'https://openapi.qoder.com.cn/api/v2/quota/usage'])
  })
  it('令牌无效时 Qoder 回 400:说清楚是令牌;有一边是网络问题就报网络', async () => {
    const http = (post: (url: string) => unknown, get: () => unknown = () => ({})): HttpClient => ({ postJson: async (u) => post(u), getJson: async () => get() })
    const fail = (m: string) => { throw new Error(m) }
    await expect(fetchQoderUsage(http(() => fail('HTTP 400')), 'bad')).rejects.toThrow(/令牌无效或已过期/)
    await expect(fetchQoderUsage(http((u) => fail(u.includes('qoder.sh') ? 'fetch failed' : 'HTTP 400')), 'x')).rejects.toThrow('fetch failed')
    // 换到令牌之后查额度失败:报真正的错,不被另一个站点的 400 盖掉
    await expect(fetchQoderUsage(http(() => ({ token: 'T' }), () => fail('HTTP 503')), 'x')).rejects.toThrow('HTTP 503')
  })
  it('起 qodercli 时带上 app 的代理(没有就直连)', async () => {
    const seen: string[] = []
    const deps = { findBin: async () => '/bin/qodercli', run: async (_b: string, proxy: string) => { seen.push(proxy); return { userQuota: { total: 10, used: 1 } } } }
    await fetchQoderUsage(noHttp, undefined, { ...deps, proxy: 'http://127.0.0.1:7890' })
    await fetchQoderUsage(noHttp, undefined, deps)
    expect(seen).toEqual(['http://127.0.0.1:7890', ''])
  })
  it.skipIf(process.platform === 'win32')('真起一个假的 qodercli:代理变量到得了子进程,回执能读回来', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qoder-'))
    const bin = join(dir, 'qodercli')
    writeFileSync(bin, `#!/bin/sh\nread line\necho "{\\"type\\":\\"control_response\\",\\"response\\":{\\"subtype\\":\\"success\\",\\"request_id\\":\\"forge-usage\\",\\"response\\":{\\"usage\\":{\\"proxy\\":\\"$HTTPS_PROXY\\"}}}}"\n`)
    chmodSync(bin, 0o755)
    try { expect(await runQoderCli(bin, 'http://127.0.0.1:7890')).toEqual({ proxy: 'http://127.0.0.1:7890' }) } finally { rmSync(dir, { recursive: true, force: true }) }
  })
})
