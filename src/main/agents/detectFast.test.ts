import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, chmodSync, readFileSync, existsSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detectProviders, binMtime } from './detect'
import type { AgentProvider } from './types'

// 启动时不再给每个 CLI 都跑一次 --version:程序文件没变就沿用上次的版本号。
vi.mock('../config/store', () => ({ readAgentsConfig: vi.fn(), writeAgentsConfig: vi.fn() }))
import { readAgentsConfig } from '../config/store'
const cfg = vi.mocked(readAgentsConfig)

let dir: string
let bin: string
let log: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'detect-fast-'))
  bin = join(dir, 'fakecli')
  log = join(dir, 'calls')
  writeFileSync(bin, `#!/bin/sh\necho x >> "${log}"\necho "fakecli 9.9.9"\n`)
  chmodSync(bin, 0o755)
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const prov = (): AgentProvider => ({
  id: 'fake', displayName: 'Fake', bin,
  capabilities: { structuredOutput: false, permissionHook: false, pty: false },
  detect: async () => false, listModels: async () => [], run: () => ({ id: 'x', cancel: () => {}, done: Promise.resolve({ ok: true }) }),
})
const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0
const persisted = (extra: Record<string, unknown>) => ({
  providers: [{ id: 'fake', binOverride: '', env: {}, modelsCache: [], modelsFetchedAt: 0, detectedInstalled: true, detectedBinPath: bin, detectedVersion: '1.0.0', ...extra }],
  custom: [],
}) as any
const noAuth = { probeAuthState: async () => 'unknown' as const, persist: () => {} }

describe('detect 快路', () => {
  it('程序文件没变 → 不跑 --version,版本号用上次的', async () => {
    cfg.mockReturnValue(persisted({ detectedMtime: binMtime(bin) }))
    const [info] = await detectProviders({ fake: prov() }, process.env, noAuth)
    expect(calls()).toBe(0)
    expect(info.installed).toBe(true)
    expect(info.version).toBe('1.0.0')
  })

  it('程序文件改过(CLI 更新了)→ 照旧问一次,拿到新版本并记下新的修改时间', async () => {
    cfg.mockReturnValue(persisted({ detectedMtime: binMtime(bin) }))
    utimesSync(bin, new Date(), new Date(Date.now() + 5000))
    const persist = vi.fn()
    const [info] = await detectProviders({ fake: prov() }, process.env, { ...noAuth, persist })
    expect(calls()).toBe(1)
    expect(info.version).toBe('9.9.9')
    expect(persist.mock.calls[0][0][0].mtime).toBe(binMtime(bin))
  })

  it('老数据没记修改时间 → 问一次', async () => {
    cfg.mockReturnValue(persisted({}))
    await detectProviders({ fake: prov() }, process.env, noAuth)
    expect(calls()).toBe(1)
  })

  it('重新检测(强制)不走快路', async () => {
    cfg.mockReturnValue(persisted({ detectedMtime: binMtime(bin) }))
    await detectProviders({ fake: prov() }, process.env, { ...noAuth, trustPersisted: false })
    expect(calls()).toBe(1)
  })

  it('起 CLI 的检测同时最多 3 个', async () => {
    cfg.mockReturnValue({ providers: [], custom: [] } as any)
    let live = 0, peak = 0
    const reg: Record<string, AgentProvider> = {}
    for (let i = 0; i < 8; i++) {
      const id = `p${i}`
      reg[id] = { ...prov(), id, bin: undefined, detect: async () => true }
    }
    await detectProviders(reg, process.env, {
      persist: () => {},
      probeAuthState: async () => { live++; peak = Math.max(peak, live); await new Promise(r => setTimeout(r, 20)); live--; return 'ok' },
    })
    expect(peak).toBe(3)
  })
})
