import { describe, it, expect, vi, afterEach, type Mock } from 'vitest'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { COMPUTER_TOOLS } from '@shared/computerUse'
import { defaultSettings, type Settings } from '../config/schema'
import { forgeMcpArgs } from '../agents/mcpConfig'
import { fakeDriver, type FakeDriver } from './fakeDriver'
import type { WinHit } from './driver'
import { createCuRuntime, cuHiderFor, cuRandom, mergeComputerUse, ownAccelerators, resolveHelperPath, type CuRuntimeDeps } from './runtime'
import type { CuEvent, CuGate, CuSessionKey } from './types'

const A: CuSessionKey = { workspacePath: '/w/a', sessionId: 's-a' }
const B: CuSessionKey = { workspacePath: '/w/b', sessionId: 's-b' }
const LOCAL = { local: true, fromOverlay: true }
const APP: WinHit = { pid: 500, bundleId: 'com.example.app', name: 'Example', layer: 0, windowId: 77 }
type FakeWin = { id: number; isPet: boolean; isVisible(): boolean; hide: Mock<() => void>; showInactive: Mock<() => void> }
function fakeWin(id: number, isPet = false): FakeWin {
  let visible = true
  return { id, isPet, isVisible: () => visible, hide: vi.fn(() => { visible = false }), showInactive: vi.fn(() => { visible = true }) }
}
const flush = async (n = 30) => { for (let i = 0; i < n; i++) await Promise.resolve() }

const roots: string[] = []
const tmp = (p = 'cu-rt-') => { const d = mkdtempSync(join(tmpdir(), p)); roots.push(d); return d }
afterEach(() => { for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true }); vi.restoreAllMocks() })

function setup(o: {
  platform?: NodeJS.Platform
  settings?: (s: Settings) => Settings
  screen?: boolean
  ax?: boolean
  dirExists?: boolean
  onDisclaimUnavailable?: () => void
  bridgeFails?: boolean
  driver?: FakeDriver
  random?: () => string
  wins?: FakeWin[]
} = {}) {
  const root = tmp()
  const dir = join(root, 'computer-use')
  if (o.dirExists) mkdirSync(dir, { recursive: true })
  const driver = o.driver ?? fakeDriver({ front: APP, hits: APP, capture: { width: 1280, height: 800 } })
  let settings: Settings = o.settings ? o.settings(defaultSettings()) : defaultSettings()
  const writes: Settings[] = []
  const events: CuEvent[] = []
  const notes: { key: CuSessionKey; text: string }[] = []
  const stopped: CuSessionKey[] = []
  let made = 0
  let reads = 0
  let clock = 1_000_000
  const bridges: { dir: string; closed: boolean }[] = []
  const wins = o.wins ?? [fakeWin(1), fakeWin(2)]
  const openMain = vi.fn(() => 1)
  const deps: CuRuntimeDeps = {
    platform: o.platform ?? 'darwin',
    dir,
    ownPid: 4242,
    helperPath: () => '/fake/forge-cu',
    makeDriver: () => { made++; return driver },
    startBridge: async (d) => {
      if (o.bridgeFails) throw new Error('EADDRINUSE')
      const b = { dir: d, closed: false }
      bridges.push(b)
      return { socketPath: join(d, 'cu.sock'), configDir: d, close: async () => { b.closed = true } }
    },
    openExternal: async () => {},
    emit: (e) => events.push(e),
    note: (key, text) => notes.push({ key, text }),
    stopTurn: (key) => stopped.push(key),
    titleOf: (k) => `T-${k.sessionId}`,
    readSettings: () => { reads++; return settings },
    writeSettings: (s) => { writes.push(s); settings = s },
    ownAccelerators: () => ['Control+Alt+Command+Escape'],
    liveAgentChildren: () => [],
    screenGranted: () => o.screen ?? false,
    axGranted: () => o.ax ?? false,
    onDisclaimUnavailable: o.onDisclaimUnavailable,
    windows: () => wins,
    openMain,
    now: () => clock,
    sleep: async (ms) => { clock += ms },
    random: o.random,
  }
  const rt = createCuRuntime(deps)
  return {
    rt, driver, dir, events, notes, stopped, writes, bridges, wins, openMain, deps,
    get made() { return made },
    get reads() { return reads },
    get settings() { return settings },
  }
}

describe('resolveHelperPath', () => {
  it('packaged: Resources/native/forge-cu; dev: <repo>/build/native/darwin/forge-cu; missing → null', () => {
    const res = tmp('cu-res-')
    const repo = tmp('cu-repo-')
    expect(resolveHelperPath(true, { resourcesPath: res, devRoot: repo })).toBeNull()
    expect(resolveHelperPath(false, { resourcesPath: res, devRoot: repo })).toBeNull()
    mkdirSync(join(res, 'native'), { recursive: true })
    writeFileSync(join(res, 'native', 'forge-cu'), '#!/bin/sh\n')
    expect(resolveHelperPath(true, { resourcesPath: res, devRoot: repo })).toBeNull()   // not executable
    chmodSync(join(res, 'native', 'forge-cu'), 0o755)
    expect(resolveHelperPath(true, { resourcesPath: res, devRoot: repo })).toBe(join(res, 'native', 'forge-cu'))
    mkdirSync(join(repo, 'build', 'native', 'darwin'), { recursive: true })
    writeFileSync(join(repo, 'build', 'native', 'darwin', 'forge-cu'), '#!/bin/sh\n', { mode: 0o755 })
    expect(resolveHelperPath(false, { resourcesPath: res, devRoot: repo })).toBe(join(repo, 'build', 'native', 'darwin', 'forge-cu'))
  })
})

describe('host() is cheap (caps.computerUse() runs on every turn and every session close)', () => {
  it('non-darwin: undefined, nothing built', () => {
    const t = setup({ platform: 'win32' })
    expect(t.rt.host()).toBeUndefined()
    expect(t.made).toBe(0)
  })

  it('darwin: one build, the same object every call, and no helper request, bridge, file or setting', () => {
    const t = setup()
    const statusSpy = vi.spyOn(t.driver, 'status')
    const h = t.rt.host()
    expect(h).toBeDefined()
    for (let i = 0; i < 50; i++) expect(t.rt.host()).toBe(h)
    expect(t.made).toBe(1)
    expect(statusSpy).not.toHaveBeenCalled()
    expect(t.bridges).toEqual([])
    expect(existsSync(t.dir)).toBe(false)
    expect(t.writes).toEqual([])
    // the per-turn calls handlers.ts makes on a session that's off
    h!.service.beginTurn(A, 'local')
    h!.service.endTurn(A)
    h!.service.forget(A)
    expect(statusSpy).not.toHaveBeenCalled()
    expect(t.stopped).toEqual([])
    expect(t.notes).toEqual([])
  })

  it('onLock / stopAll / dispose before anything was built build nothing', async () => {
    const t = setup()
    t.rt.onLock()
    t.rt.stopAll()
    await t.rt.dispose()
    expect(t.made).toBe(0)
  })
})

describe('service wiring', () => {
  it('configDir is the cu dir: revoking a token deletes its mcp.<token>.json there', async () => {
    const t = setup()
    const h = t.rt.host()!
    expect(await h.service.setMode(A, 'ask', LOCAL)).toEqual({ ok: true })
    const tok = h.service.tokenFor(A)!
    const file = forgeMcpArgs({
      FORGE_SOCKET: join(t.dir, 'cu.sock'), FORGE_MCP_DIR: t.dir, FORGE_AGENT_ID: tok,
      FORGE_MCP_ENTRY: '/x/forgeMcp.js', FORGE_TOOLS: COMPUTER_TOOLS.join(','),
    })[1]
    expect(existsSync(file)).toBe(true)
    await h.service.setMode(A, 'off', LOCAL)
    expect(existsSync(file)).toBe(false)
  })

  it('random is a CSPRNG source (cuRandom), and the service uses the injected one', async () => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const r = cuRandom()
      expect(r).toMatch(/^[A-Z2-7]{16}$/)
      seen.add(r)
    }
    expect(seen.size).toBe(200)
    const bytes = vi.fn((n: number) => Buffer.alloc(n, 1))
    expect(cuRandom(bytes)).toBe('B'.repeat(16))
    expect(bytes).toHaveBeenCalledWith(16)

    const t = setup()
    await t.rt.host()!.service.setMode(A, 'ask', LOCAL)
    expect(t.rt.host()!.service.tokenFor(A)).toMatch(/^cu\.[A-Z2-7]{16}$/)
    const t2 = setup({ random: () => 'QWERTYUIOPASDFGH' })
    await t2.rt.host()!.service.setMode(A, 'ask', LOCAL)
    expect(t2.rt.host()!.service.tokenFor(A)).toBe('cu.QWERTYUIOPASDFGH')
  })

  it('saveSettings merges into computerUse deeply: the first enable keeps the user lists and requested flags', async () => {
    const t = setup({
      settings: (s) => ({ ...s, agentProxy: 'http://p', computerUse: { ...s.computerUse, requested: { screen: true, ax: false }, extraBlocked: ['com.x'], extraAskAlways: ['com.y'] } }),
    })
    expect(await t.rt.host()!.service.setMode(A, 'ask', LOCAL)).toEqual({ ok: true })
    expect(t.writes).toHaveLength(1)
    expect(t.writes[0].agentProxy).toBe('http://p')
    expect(t.writes[0].computerUse).toEqual({
      provisioned: true, requested: { screen: true, ax: false }, extraBlocked: ['com.x'], extraAskAlways: ['com.y'],
    })
  })

  it('mergeComputerUse: nested objects merge, arrays replace', () => {
    const base = defaultSettings().computerUse
    const cur = { ...base, requested: { screen: true, ax: false }, extraBlocked: ['a', 'b'] }
    expect(mergeComputerUse(cur, { requested: { ax: true } as never })).toEqual({ ...cur, requested: { screen: true, ax: true } })
    expect(mergeComputerUse(cur, { extraBlocked: ['c'] })).toEqual({ ...cur, extraBlocked: ['c'] })
    expect(mergeComputerUse(undefined as never, { provisioned: true })).toMatchObject({ provisioned: true })
  })

  it('saving provisioned also creates the private cu dir (the startup grant latch looks for it)', async () => {
    const t = setup()
    await t.rt.host()!.service.setMode(A, 'ask', LOCAL)
    expect(statSync(t.dir).mode & 0o777).toBe(0o700)
  })

  it('stopTurn reaches the chat only for a session that was on', async () => {
    const t = setup()
    const svc = t.rt.host()!.service
    svc.forget(B)
    svc.stop(B, 'user')
    expect(t.stopped).toEqual([])
    await svc.setMode(A, 'ask', LOCAL)
    svc.stop(A, 'user')
    expect(t.stopped).toEqual([A])
  })

  it('the stop hotkey (stopAll) and the lock path turn every session off with their notes', async () => {
    const t = setup()
    const svc = t.rt.host()!.service
    await svc.setMode(A, 'ask', LOCAL)
    t.rt.stopAll()
    expect(svc.modeOf(A)).toBe('off')
    expect(t.events).toContainEqual({ type: 'stopped', key: A, why: 'hotkey' })
    await svc.setMode(A, 'allow', LOCAL)
    t.rt.onLock()
    expect(svc.modeOf(A)).toBe('off')
    expect(t.notes.map((n) => n.text)).toContain('屏幕已锁定 · 电脑操作已关闭')
  })

  it('bridge(): started once on demand in the cu dir; a failure is retried next time; dispose closes it and the driver', async () => {
    const t = setup({ bridgeFails: true })
    const h = t.rt.host()!
    await expect(h.bridge()).rejects.toThrow()
    const t2 = setup()
    const h2 = t2.rt.host()!
    const [x, y] = await Promise.all([h2.bridge(), h2.bridge()])
    expect(x).toEqual({ socketPath: join(t2.dir, 'cu.sock'), configDir: t2.dir })
    expect(y).toEqual(x)
    expect(t2.bridges).toHaveLength(1)
    await t2.rt.dispose()
    expect(t2.bridges[0].closed).toBe(true)
    expect(t2.driver.disposed).toBe(true)
  })

  it('runningApps comes from the driver; openMain from the shell', async () => {
    const t = setup({ driver: fakeDriver({ apps: [{ bundleId: 'com.a', name: 'A', pid: 11, active: true }] }) })
    const h = t.rt.host()!
    expect(await h.runningApps!()).toEqual([{ bundleId: 'com.a', name: 'A', pid: 11, active: true }])
    expect('collapseMain' in h).toBe(false)
    h.openMain!()
    expect(t.openMain).toHaveBeenCalledTimes(1)
  })

  it('ownAccelerators lists every global binding after overrides, the stop one included', () => {
    expect(ownAccelerators({})).toEqual(['CommandOrControl+Alt+F', 'CommandOrControl+Shift+P', 'CommandOrControl+Shift+X', 'Control+Alt+Command+Escape'])
    expect(ownAccelerators({ 'toggle-pet': '', 'computer-use-stop': 'Control+Alt+Command+F12' })).toEqual(['CommandOrControl+Alt+F', 'CommandOrControl+Shift+X', 'Control+Alt+Command+F12'])
  })
})

describe('disclaim seam (V3, V16 ③, controller notes)', () => {
  const provisioned = (s: Settings): Settings => ({ ...s, computerUse: { ...s.computerUse, provisioned: true } })

  it('never provisioned: disclaim off, and the startup probe starts nothing', async () => {
    const t = setup()
    await t.rt.startup()
    expect(t.rt.disclaimEnabled()).toBe(false)
    expect(t.made).toBe(0)
    expect(t.writes).toEqual([])
  })

  it('I-4: provisioned → disclaimed from the first spawn, before any helper status (fail closed); status.disclaim:false falls back to plain once', async () => {
    const unavailable = vi.fn()
    const t = setup({ settings: provisioned, onDisclaimUnavailable: unavailable })
    expect(t.rt.disclaimEnabled()).toBe(true)
    expect(t.made).toBe(0)
    await t.rt.startup()
    expect(t.rt.disclaimEnabled()).toBe(true)
    expect(unavailable).not.toHaveBeenCalled()
    const un2 = vi.fn()
    const t2 = setup({ settings: provisioned, driver: fakeDriver({ status: { disclaim: false } }), onDisclaimUnavailable: un2 })
    expect(t2.rt.disclaimEnabled()).toBe(true)
    await t2.rt.startup()
    expect(t2.rt.disclaimEnabled()).toBe(false)
    expect(un2).toHaveBeenCalledTimes(1)
    await t2.rt.host()!.probe.status()
    expect(un2).toHaveBeenCalledTimes(1)
  })

  it('C: the startup probe of a refused helper is remembered as helper:failed for the chip (no second spawn needed)', async () => {
    const d = fakeDriver()
    d.status = async () => { throw new Error('helper_failed') }
    const t = setup({ settings: provisioned, driver: d })
    expect(t.rt.host()!.lastStatus?.()).toBeUndefined()
    await t.rt.startup()
    expect(t.rt.host()!.lastStatus?.()).toMatchObject({ helper: 'failed' })
  })

  it('a status from setMode (first enable) keeps it on', async () => {
    const t = setup()
    expect(t.rt.disclaimEnabled()).toBe(false)
    await t.rt.host()!.service.setMode(A, 'ask', LOCAL)
    expect(t.rt.disclaimEnabled()).toBe(true)
  })

  it('a probe that throws keeps it on (fail closed: exec mode does not depend on the drive-mode caller check)', async () => {
    const d = fakeDriver()
    d.status = async () => { throw new Error('helper_failed') }
    const t = setup({ settings: provisioned, driver: d })
    await t.rt.startup()
    expect(t.rt.disclaimEnabled()).toBe(true)
  })

  it('I-3 startup latch: Screen Recording granted to the app alone → provisioned, persisted, disclaimed', async () => {
    const t = setup({ screen: true, dirExists: false })
    expect(t.rt.disclaimEnabled()).toBe(false)
    await t.rt.startup()
    expect(t.settings.computerUse.provisioned).toBe(true)
    expect(t.rt.disclaimEnabled()).toBe(true)
  })

  it('I-1 startup latch: Accessibility granted to the app alone → provisioned, persisted, disclaimed', async () => {
    const t = setup({ ax: true, screen: false })
    expect(t.rt.disclaimEnabled()).toBe(false)
    await t.rt.startup()
    expect(t.settings.computerUse.provisioned).toBe(true)
    expect(t.rt.disclaimEnabled()).toBe(true)
  })

  it('I-1: host().provision() saves provisioned:true once (merged, lists kept) and disclaims from the next spawn', () => {
    const t = setup({ settings: (s) => ({ ...s, computerUse: { ...s.computerUse, extraBlocked: ['com.x'] } }) })
    expect(t.rt.disclaimEnabled()).toBe(false)
    expect(t.rt.host()!.provisioned?.()).toBe(false)
    t.rt.host()!.provision()
    expect(t.settings.computerUse).toMatchObject({ provisioned: true, extraBlocked: ['com.x'] })
    expect(t.rt.disclaimEnabled()).toBe(true)
    expect(t.rt.host()!.provisioned?.()).toBe(true)
    t.rt.host()!.provision()
    expect(t.writes).toHaveLength(1)
  })

  it('I-3: no Screen Recording grant → as today (the dir alone does not latch), nothing built', async () => {
    const t = setup({ screen: false, dirExists: true })
    await t.rt.startup()
    expect(t.settings.computerUse.provisioned).toBe(false)
    expect(t.made).toBe(0)
    expect(t.rt.disclaimEnabled()).toBe(false)
  })

  it('provisioned latches for the run: a later read of false keeps it on', async () => {
    const t = setup({ settings: provisioned })
    await t.rt.startup()
    t.deps.writeSettings({ ...t.settings, computerUse: { ...t.settings.computerUse, provisioned: false } })
    t.rt.settingsChanged()
    expect(t.rt.disclaimEnabled()).toBe(true)
  })

  it('M-8: disclaimEnabled reads settings once, not per spawn; settingsChanged() rereads', () => {
    const t = setup()
    const before = t.reads
    for (let i = 0; i < 100; i++) t.rt.disclaimEnabled()
    expect(t.reads - before).toBe(1)
    t.deps.writeSettings({ ...t.settings, computerUse: { ...t.settings.computerUse, provisioned: true } })
    expect(t.rt.disclaimEnabled()).toBe(false)
    t.rt.settingsChanged()
    expect(t.rt.disclaimEnabled()).toBe(true)
  })
})

describe('I-2: quit', () => {
  it('stops every session (no note) and removes every mcp.cu-*.json synchronously; other files stay', async () => {
    const t = setup()
    const svc = t.rt.host()!.service
    await svc.setMode(A, 'ask', LOCAL)
    const tok = svc.tokenFor(A)!
    const file = forgeMcpArgs({
      FORGE_SOCKET: join(t.dir, 'cu.sock'), FORGE_MCP_DIR: t.dir, FORGE_AGENT_ID: tok,
      FORGE_MCP_ENTRY: '/x/forgeMcp.js', FORGE_TOOLS: COMPUTER_TOOLS.join(','),
    })[1]
    writeFileSync(join(t.dir, 'mcp.cu-stale000000000000000000.json'), '{}')
    writeFileSync(join(t.dir, 'keep.json'), '{}')
    t.rt.quit()
    expect(existsSync(file)).toBe(false)
    expect(existsSync(join(t.dir, 'mcp.cu-stale000000000000000000.json'))).toBe(false)
    expect(existsSync(join(t.dir, 'keep.json'))).toBe(true)
    expect(svc.modeOf(A)).toBe('off')
    expect(t.events).toContainEqual({ type: 'stopped', key: A, why: 'quit' })
    expect(t.notes).toEqual([])
  })

  it('never built: quit builds nothing and still sweeps leftovers', () => {
    const t = setup({ dirExists: true })
    writeFileSync(join(t.dir, 'mcp.cu-old.json'), '{}')
    t.rt.quit()
    expect(t.made).toBe(0)
    expect(existsSync(join(t.dir, 'mcp.cu-old.json'))).toBe(false)
    setup().rt.quit()   // no dir at all: no throw
  })
})

describe('integration: the real executor on the real service, ask mode', () => {
  async function ready(t: ReturnType<typeof setup>) {
    const svc = t.rt.host()!.service
    expect(await svc.setMode(A, 'ask', LOCAL)).toEqual({ ok: true })
    svc.beginTurn(A, 'local')
    const tok = svc.tokenFor(A)!
    const shot = await svc.handle(tok, 'screenshot', {}, {})
    expect(shot.ok).toBe(true)
    return { svc, tok, code: t.driver.captures[0].code! }
  }

  it('one approval gives exactly one post', async () => {
    const t = setup()
    const { svc, tok, code } = await ready(t)
    const call = svc.handle(tok, 'click', { x: 100, y: 100, visionCode: code }, {})
    await flush()
    const gates = t.events.filter((e): e is { type: 'gate'; gate: CuGate } => e.type === 'gate')
    expect(gates).toHaveLength(1)
    expect(t.driver.posts).toHaveLength(0)
    expect(await svc.resolve(gates[0].gate.id, 'allow', LOCAL)).toBe(true)
    const r = await call
    expect(r.ok).toBe(true)
    expect(t.driver.posts).toHaveLength(1)
    expect(t.driver.posts[0].action).toMatchObject({ kind: 'click', button: 'left', count: 1 })
    expect(t.driver.posts[0].guard.denyPids).toContain(4242)
    expect(t.events.some((e) => e.type === 'action' && e.entry.result === 'allowed')).toBe(true)
  })

  it('a denial gives none, and the next click opens its own gate', async () => {
    const t = setup()
    const { svc, tok, code } = await ready(t)
    const call = svc.handle(tok, 'click', { x: 100, y: 100, visionCode: code }, {})
    await flush()
    const g1 = t.events.filter((e): e is { type: 'gate'; gate: CuGate } => e.type === 'gate')
    await svc.resolve(g1[0].gate.id, 'deny', LOCAL)
    expect(await call).toMatchObject({ ok: false, code: 'denied' })
    expect(t.driver.posts).toHaveLength(0)
    const call2 = svc.handle(tok, 'click', { x: 100, y: 100, visionCode: code }, {})
    await flush()
    const g2 = t.events.filter((e): e is { type: 'gate'; gate: CuGate } => e.type === 'gate')
    expect(g2).toHaveLength(2)
    expect(t.driver.posts).toHaveLength(0)
    await svc.resolve(g2[1].gate.id, 'allow', LOCAL)
    await call2
    expect(t.driver.posts).toHaveLength(1)
  })
})

describe('window hider wiring (spec §9.1, §9.3)', () => {
  async function hidden(o: Parameters<typeof setup>[0] = {}) {
    const t = setup({ ...o, settings: (s) => s })
    const svc = t.rt.host()!.service
    expect(await svc.setMode(A, 'allow', LOCAL)).toEqual({ ok: true })
    svc.beginTurn(A, 'local')
    const tok = svc.tokenFor(A)!
    const shot = await svc.handle(tok, 'screenshot', {}, {})
    expect(shot.ok).toBe(true)
    expect(t.wins[0].hide).not.toHaveBeenCalled()   // a read never steps aside
    const r = await svc.handle(tok, 'click', { x: 100, y: 100, visionCode: t.driver.captures[0].code! }, {})
    expect(r.ok).toBe(true)
    expect(t.wins[0].hide).toHaveBeenCalledTimes(1)
    expect(t.wins[1].hide).toHaveBeenCalledTimes(1)
    return { t, svc, tok }
  }
  const restored = (t: ReturnType<typeof setup>) => t.wins.every((w) => w.showInactive.mock.calls.length === 1)

  it('the real executor hides our windows before the first physical post', async () => {
    const order: string[] = []
    const w = fakeWin(1)
    w.hide.mockImplementation(() => { order.push('hide') })
    const driver = fakeDriver({ front: APP, hits: APP, capture: { width: 1280, height: 800 } })
    const post = driver.post.bind(driver)
    driver.post = async (a, g) => { order.push('post'); return post(a, g) }
    await hidden({ driver, wins: [w, fakeWin(2)] })
    expect(order).toEqual(['hide', 'post'])
  })

  it('turn end restores', async () => {
    const { t, svc } = await hidden()
    expect(restored(t)).toBe(false)
    svc.endTurn(A)
    expect(restored(t)).toBe(true)
  })

  it('the end of another (computer-use-off) session\'s turn does not restore', async () => {
    const { t, svc } = await hidden()
    svc.beginTurn(B, 'local')
    svc.endTurn(B)
    expect(t.wins[0].showInactive).not.toHaveBeenCalled()
  })

  it('emergency stop restores', async () => {
    const { t } = await hidden()
    t.rt.stopAll()
    expect(restored(t)).toBe(true)
  })

  it('mode off restores', async () => {
    const { t, svc } = await hidden()
    await svc.setMode(A, 'off', LOCAL)
    expect(restored(t)).toBe(true)
  })

  it('a mode switch that keeps the session on does not restore', async () => {
    const { t, svc } = await hidden()
    await svc.setMode(A, 'ask', LOCAL)
    expect(t.wins[0].showInactive).not.toHaveBeenCalled()
  })

  it('screen lock restores', async () => {
    const { t } = await hidden()
    t.rt.onLock()
    expect(restored(t)).toBe(true)
  })

  it('openMain (the overlay) counts as the user reopening: that window is not restored, no more hiding this turn', async () => {
    const { t, svc, tok } = await hidden()
    t.rt.host()!.openMain!()
    svc.endTurn(A)
    expect(t.wins[0].showInactive).not.toHaveBeenCalled()
    expect(t.wins[1].showInactive).toHaveBeenCalledTimes(1)
    void tok
  })

  it('onUserShow from the main window events ends auto-hide until the next turn', async () => {
    const { t, svc, tok } = await hidden()
    t.rt.onUserShow(1)
    const r = await svc.handle(tok, 'click', { x: 100, y: 100, visionCode: t.driver.captures[0].code! }, {})
    expect(r.ok).toBe(true)
    expect(t.wins[0].hide).toHaveBeenCalledTimes(1)
    svc.endTurn(A)
    svc.beginTurn(A, 'local')
    const shot = await svc.handle(tok, 'screenshot', {}, {})
    expect(shot.ok).toBe(true)
    const code = t.driver.captures.at(-1)!.code!
    expect((await svc.handle(tok, 'click', { x: 100, y: 100, visionCode: code }, {})).ok).toBe(true)
    expect(t.wins[1].hide).toHaveBeenCalledTimes(2)
  })

  it('still our app in front after hiding: activateAway focuses the target instance; no target → nothing', async () => {
    const own: WinHit = { ...APP, pid: 4242 }
    const driver = fakeDriver({ front: own, hits: APP, capture: { width: 1280, height: 800 } })
    const ex = cuHiderFor({ driver, ownPid: 4242, windows: () => [] })
    await ex.beforeMutation({ pid: 500, start: '1.2' })
    expect(driver.focusWindows).toEqual([{ pid: 500 }])
    ex.restore()
    await ex.beforeMutation()
    expect(driver.focusWindows).toHaveLength(1)
    driver.setFront(APP)
    ex.restore()
    await ex.beforeMutation({ pid: 500, start: '1.2' })
    expect(driver.focusWindows).toHaveLength(1)
  })

  // review fix 1: a call that resumes after its turn ended / was stopped must not hide the windows again
  for (const [name, end] of [
    ['turn end', (t: ReturnType<typeof setup>) => t.rt.host()!.service.endTurn(A)],
    ['停止', (t: ReturnType<typeof setup>) => t.rt.stopAll()],
  ] as const) {
    it(`a click paused in a read across ${name} never hides afterwards`, async () => {
      const t = setup()
      const svc = t.rt.host()!.service
      await svc.setMode(A, 'allow', LOCAL)
      svc.beginTurn(A, 'local')
      const tok = svc.tokenFor(A)!
      expect((await svc.handle(tok, 'screenshot', {}, {})).ok).toBe(true)
      const code = t.driver.captures[0].code!
      // first click: steps aside; turn end restores; a new turn
      expect((await svc.handle(tok, 'click', { x: 100, y: 100, visionCode: code }, {})).ok).toBe(true)
      svc.endTurn(A)
      svc.beginTurn(A, 'local')
      expect((await svc.handle(tok, 'screenshot', {}, {})).ok).toBe(true)
      // hold the executor's prelude status read (the second status of the job; the first is the service's own)
      const status = t.driver.status.bind(t.driver)
      let n = 0
      let release: () => void = () => {}
      t.driver.status = async () => {
        if (++n === 2) await new Promise<void>((r) => { release = r })
        return status()
      }
      const call = svc.handle(tok, 'click', { x: 100, y: 100, visionCode: t.driver.captures.at(-1)!.code! }, {})
      await flush()
      end(t)
      release()
      await call
      await flush()
      for (const w of t.wins) expect(w.isVisible()).toBe(true)
      expect(t.wins[0].hide).toHaveBeenCalledTimes(1)
    })
  }
})
