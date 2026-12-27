import { describe, it, expect } from 'vitest'
import { mergePath, fixExecPath } from './pathFix'

describe('mergePath', () => {
  it('prepends shell PATH, keeps current, appends fallbacks, de-duped order-preserving', () => {
    const out = mergePath('/usr/bin:/bin', '/opt/homebrew/bin:/usr/bin', '/Users/x')
    const parts = out.split(':')
    expect(parts[0]).toBe('/opt/homebrew/bin')        // shell PATH first
    expect(parts).toContain('/usr/bin')
    expect(parts).toContain('/bin')
    expect(parts).toContain('/Users/x/.local/bin')    // fallback dir
    // no duplicates
    expect(new Set(parts).size).toBe(parts.length)
  })
  it('handles empty shell PATH (falls back to current + dirs)', () => {
    const out = mergePath('/usr/bin', '', '/Users/x')
    expect(out.split(':')[0]).toBe('/usr/bin')
    expect(out).toContain('/opt/homebrew/bin')
  })
})

describe('fixExecPath', () => {
  it('no-op when not packaged', () => {
    expect(fixExecPath({ packaged: false, platform: 'darwin', env: { PATH: '/usr/bin' }, readShell: () => '/x' })).toBeUndefined()
  })
  it('no-op on win32', () => {
    expect(fixExecPath({ packaged: true, platform: 'win32', env: { PATH: 'C:\\' }, readShell: () => '' })).toBeUndefined()
  })
  it('packaged darwin merges injected shell PATH', () => {
    const out = fixExecPath({ packaged: true, platform: 'darwin', env: { PATH: '/usr/bin', SHELL: '/bin/zsh' }, readShell: () => '/opt/homebrew/bin' })
    expect(out).toBeDefined()
    expect(out!.split(':')[0]).toBe('/opt/homebrew/bin')
    expect(out).toContain('/usr/bin')
  })
})

describe('relay variables from the login shell', () => {
  it('parses env -0 output after the marker, ignoring a banner', async () => {
    const { parseEnv } = await import('./pathFix')
    expect(parseEnv('🚀 hello\n__MFF_ENV__PATH=/a:/b\0X=1=2\0\0')).toEqual({ PATH: '/a:/b', X: '1=2' })
    expect(parseEnv('no marker')).toEqual({})
  })
  it('takes keys, tokens and base URLs plus the names codex config points at; never overrides, never proxies or NODE_OPTIONS', async () => {
    const { credentialVars, codexEnvKeys } = await import('./pathFix')
    const named = codexEnvKeys('model_provider = "relay"\n[model_providers.relay]\nbase_url = "https://r/v1"\nenv_key = "SUB2API"\n')
    expect(named).toEqual(['SUB2API'])
    const shell = { ANTHROPIC_BASE_URL: 'https://r', ANTHROPIC_AUTH_TOKEN: 't', OPENAI_API_KEY: 'k', SUB2API: 's', HTTPS_PROXY: 'http://p', NODE_OPTIONS: '--x', EDITOR: 'vim', GEMINI_API_KEY: 'shell' }
    expect(credentialVars(shell, { GEMINI_API_KEY: 'app' }, named)).toEqual({ ANTHROPIC_BASE_URL: 'https://r', ANTHROPIC_AUTH_TOKEN: 't', OPENAI_API_KEY: 'k', SUB2API: 's' })
  })
  it('packaged: PATH and relay variables come from one shell read', () => {
    const apply: NodeJS.ProcessEnv = { PATH: '/usr/bin' }
    const out = fixExecPath({ packaged: true, platform: 'darwin', env: { PATH: '/usr/bin', SHELL: '/bin/zsh', CODEX_HOME: '/nonexistent' }, apply, readShellEnv: () => ({ PATH: '/opt/homebrew/bin', OPENAI_BASE_URL: 'https://r' }) })
    expect(out!.split(':')[0]).toBe('/opt/homebrew/bin')
    expect(apply.OPENAI_BASE_URL).toBe('https://r')
  })
})
