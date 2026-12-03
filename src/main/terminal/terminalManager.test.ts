import { describe, it, expect, vi } from 'vitest'
import { TerminalManager, type PtyLike } from './terminalManager'

function fakePty(): PtyLike & { _data?:(d:string)=>void; _exit?:(e:any)=>void; killed:boolean } {
  const o:any = { killed:false, pid:4242,
    onData:(cb:any)=>{o._data=cb}, onExit:(cb:any)=>{o._exit=cb},
    write:vi.fn(), resize:vi.fn(), kill:vi.fn(()=>{o.killed=true}) }
  return o
}

describe('TerminalManager', () => {
  const mk = (over:any={}) => {
    const spawn = vi.fn(() => fakePty())
    const onData = vi.fn(); const onExit = vi.fn()
    const m = new TerminalManager({ spawn, onData, onExit, env: { SHELL:'/bin/zsh' }, exists:()=>true, platform: 'darwin', ...over })
    return { m, spawn, onData, onExit }
  }
  it('spawns the resolved login shell with TERM/COLORTERM env on create', () => {
    const { m, spawn } = mk()
    m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
    expect(spawn).toHaveBeenCalledWith('/bin/zsh', ['-l'], expect.objectContaining({
      cwd:'/x', cols:80, rows:24,
      env: expect.objectContaining({ TERM:'xterm-256color', COLORTERM:'truecolor', FORGE_TERMINAL:'1' }),
    }))
    expect(m.size()).toBe(1); expect(m.has('t1')).toBe(true); expect(m.pidOf('t1')).toBe(4242)
  })
  // Regression: the manager used to default `exists` to `() => true`, so resolveShell accepted the
  // FIRST candidate unconditionally. Harmless on macOS ($SHELL is always a real binary), fatal on
  // Windows — it would hand node-pty a pwsh.exe path on machines without PowerShell 7 installed.
  it('probes the real filesystem when no exists() is injected, so a dead $SHELL is skipped', () => {
    let spawned = ''
    const spawn = vi.fn((shell: string) => { spawned = shell; return fakePty() })
    const m = new TerminalManager({ spawn, onData: vi.fn(), onExit: vi.fn(), env: { SHELL: '/no/such/shell' }, platform: 'darwin' })
    m.create({ termId: 't1', cwd: '/x', cols: 80, rows: 24 })
    expect(spawned).not.toBe('/no/such/shell')
  })

  it('busy:前台是 shell = 空闲,别的程序 = 忙;判不出来(Windows / 没进程名 / 没这个终端)是 null', () => {
    const at = (proc: string | undefined, over: any = {}) => {
      const { m } = mk({ spawn: () => Object.assign(fakePty(), { process: proc }), ...over })
      m.create({ termId: 't1', cwd: '/x', cols: 80, rows: 24 })
      return m.busy('t1')
    }
    for (const p of ['zsh', '-zsh', '/bin/zsh', 'bash']) expect(at(p), p).toBe(false)
    for (const p of ['node', 'vim', 'ssh', 'claude']) expect(at(p), p).toBe(true)
    expect(at('node', { platform: 'win32' })).toBeNull()
    expect(at('')).toBeNull(); expect(at(undefined)).toBeNull()
    expect(mk().m.busy('none')).toBeNull()
  })

  it('forwards pty data/exit to callbacks with the termId', () => {
    const { m, spawn, onData, onExit } = mk()
    m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
    const pty:any = spawn.mock.results[0].value
    pty._data('hello'); expect(onData).toHaveBeenCalledWith('t1','hello')
    pty._exit({ exitCode:0 }); expect(onExit).toHaveBeenCalledWith('t1', { exitCode:0 })
    expect(m.has('t1')).toBe(false)   // exit removes it
  })
  it('write/resize/kill proxy to the right pty; kill removes it', () => {
    const { m, spawn } = mk()
    m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
    const pty:any = spawn.mock.results[0].value
    m.write('t1','ls\n'); expect(pty.write).toHaveBeenCalledWith('ls\n')
    m.resize('t1', 100, 30); expect(pty.resize).toHaveBeenCalledWith(100, 30)
    m.kill('t1'); expect(pty.kill).toHaveBeenCalled(); expect(m.has('t1')).toBe(false)
  })
  it('enforces the concurrency cap', () => {
    const { m } = mk({ cap: 2 })
    m.create({ termId:'a', cwd:'/', cols:80, rows:24 })
    m.create({ termId:'b', cwd:'/', cols:80, rows:24 })
    expect(() => m.create({ termId:'c', cwd:'/', cols:80, rows:24 })).toThrow('TERM_CAP')
  })
  it('killAll kills every pty', () => {
    const { m, spawn } = mk()
    m.create({ termId:'a', cwd:'/', cols:80, rows:24 })
    m.create({ termId:'b', cwd:'/', cols:80, rows:24 })
    m.killAll()
    expect(spawn.mock.results.every((r:any)=>r.value.killed)).toBe(true)
    expect(m.size()).toBe(0)
  })

  // 从 Finder / Dock 起的 app 没有 LANG/LC_*(那是 Terminal.app 自己给 shell 补的),于是 zsh 跑在 C locale 里:
  // 🔥 算 4 格、❯ 算 3 格,中文按字节显示成 <0081> 这种转义,行编辑整个错位。缺了就补一个 UTF-8 的字符集。
  describe('locale: a GUI-launched app has no LANG, the shell must still get a UTF-8 charset', () => {
    const envOf = (spawn: any) => spawn.mock.calls[0][2].env as NodeJS.ProcessEnv
    it('macOS with no LANG / LC_ALL / LC_CTYPE gets LC_CTYPE=UTF-8 (LANG untouched so messages keep their language)', () => {
      const { m, spawn } = mk({ env: { SHELL:'/bin/zsh' }, platform: 'darwin' })
      m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
      expect(envOf(spawn).LC_CTYPE).toBe('UTF-8')
      expect(envOf(spawn).LANG).toBeUndefined()
    })
    it('Linux with no locale gets C.UTF-8 (a bare "UTF-8" is not a locale there)', () => {
      const { m, spawn } = mk({ env: { SHELL:'/bin/zsh' }, platform: 'linux' })
      m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
      expect(envOf(spawn).LC_CTYPE).toBe('C.UTF-8')
    })
    it('an empty-string LANG counts as missing', () => {
      const { m, spawn } = mk({ env: { SHELL:'/bin/zsh', LANG:'' }, platform: 'darwin' })
      m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
      expect(envOf(spawn).LC_CTYPE).toBe('UTF-8')
    })
    it('any locale the user already has is left exactly as it is (even an explicit C)', () => {
      for (const env of [{ LANG:'zh_CN.UTF-8' }, { LC_ALL:'en_US.UTF-8' }, { LC_CTYPE:'C' }, { LANG:'C' }]) {
        const { m, spawn } = mk({ env: { SHELL:'/bin/zsh', ...env }, platform: 'darwin' })
        m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
        const got = envOf(spawn)
        for (const [k, v] of Object.entries(env)) expect(got[k], k).toBe(v)
        if (!('LC_CTYPE' in env)) expect(got.LC_CTYPE, JSON.stringify(env)).toBeUndefined()
      }
    })
    it('Windows is left alone (no POSIX locale variables there)', () => {
      const { m, spawn } = mk({ env: { COMSPEC:'C:\\Windows\\System32\\cmd.exe' }, platform: 'win32' })
      m.create({ termId:'t1', cwd:'/x', cols:80, rows:24 })
      expect(envOf(spawn).LC_CTYPE).toBeUndefined()
    })
  })
})
