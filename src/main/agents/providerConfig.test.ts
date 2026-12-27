import { describe, it, expect, vi, beforeEach } from 'vitest'

const cfg = { providers: [] as { id: string; direct?: boolean }[] }
vi.mock('../config/store', () => ({ readAgentsConfig: () => cfg, readSettings: () => ({ agentProxy: 'http://127.0.0.1:7890' }) }))
vi.mock('../net/systemProxy', () => ({ effectiveProxy: (p: string) => p }))
const { providerProxy } = await import('./providerConfig')
const { buildAgentEnv } = await import('./env')

beforeEach(() => { cfg.providers = [] })

describe('providerProxy', () => {
  it('Qoder、Trae 没设过就直连,其余走代理;用户设过的说了算', () => {
    expect(providerProxy('qoder')).toBe('')
    expect(providerProxy('trae')).toBe('')
    expect(providerProxy('claude')).toBe('http://127.0.0.1:7890')
    cfg.providers = [{ id: 'qoder', direct: false }, { id: 'claude', direct: true }]
    expect(providerProxy('qoder')).toBe('http://127.0.0.1:7890')
    expect(providerProxy('claude')).toBe('')
  })
  it('直连时继承来的代理变量也清掉', () => {
    process.env.HTTPS_PROXY = 'http://old:1'
    try { expect(buildAgentEnv({ proxy: providerProxy('trae') }).HTTPS_PROXY).toBeUndefined() } finally { delete process.env.HTTPS_PROXY }
  })
})
