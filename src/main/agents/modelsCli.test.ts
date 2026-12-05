import { describe, it, expect } from 'vitest'
import { listModelsFromCli, describeModelsFailure, ModelsUnavailableError, classifyModelsOutput, type ModelsRunner } from './modelsCli'

const parse = (s: string) => s.split('\n').map(l => l.trim()).filter(l => /^[a-z]/.test(l)).map(id => ({ id, label: id }))
const runner = (r: Awaited<ReturnType<ModelsRunner>>): ModelsRunner => async () => r

describe('listModelsFromCli', () => {
  it('returns parsed models', async () => {
    expect(await listModelsFromCli('x', ['models'], {}, parse, { run: runner({ stdout: 'gpt-a\ngpt-b' }) })).toHaveLength(2)
  })
  it('passes a timeout and no stdin to the CLI', async () => {
    let seen: unknown
    await listModelsFromCli('x', ['models'], { A: '1' }, parse, { run: async (_b, _a, o) => { seen = o; return { stdout: 'm' } } }).catch(() => {})
    expect(seen).toMatchObject({ reject: false, timeout: 20_000, stdin: 'ignore', env: { A: '1' } })
  })
  it.each([
    [{ stdout: '', stderr: 'Not logged in. Run `qodercli login` to authenticate.' }, 'auth'],
    [{ stdout: "Error: Authentication required. Run 'agent login'" }, 'auth'],
    [{ timedOut: true }, 'timeout'],
    [{ code: 'ENOENT', message: 'spawn x ENOENT' }, 'missing'],
    [{ stdout: '' }, 'empty'],
    [{ stdout: 'Something odd happened\nMore' }, 'other'],
  ])('classifies %o as %s', async (res, kind) => {
    await expect(listModelsFromCli('x', [], {}, parse, { run: runner(res) })).rejects.toMatchObject({ kind })
  })
})

describe('describeModelsFailure', () => {
  it('names the login command', () => {
    expect(describeModelsFailure(new ModelsUnavailableError('auth', 'Not logged in'), 'qodercli login')).toBe('未登录,先在终端运行 qodercli login')
  })
  it('explains timeouts and missing CLIs, keeps the CLI line otherwise', () => {
    expect(describeModelsFailure(new ModelsUnavailableError('timeout'))).toContain('20 秒没有响应')
    expect(describeModelsFailure(new ModelsUnavailableError('missing'))).toContain('找不到这个 CLI')
    expect(describeModelsFailure(classifyModelsOutput('Rate limited, try later'))).toBe('Rate limited, try later')
  })
})
