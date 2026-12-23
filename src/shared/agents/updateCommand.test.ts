import { describe, it, expect } from 'vitest'
import { updateCommand } from './updateCommand'

const pkg = '@anthropic-ai/claude-code'
const NVM = '/Users/u/.nvm/versions/node/v22.22.2'
describe('updateCommand', () => {
  it('★nvm 下:用**那个 node** 跑**那个 npm**(npm 是 env node 脚本,光指定 npm 会被终端 PATH 里别的 node 跑)', () => {
    expect(updateCommand({ id: 'claude', npmPackage: pkg, binPath: `${NVM}/bin/claude`, realPath: `${NVM}/lib/node_modules/${pkg}/cli.js`, exists: () => true }))
      .toBe(`"${NVM}/bin/node" "${NVM}/bin/npm" i -g ${pkg}@latest`)
    // 主进程没给真实路径时,按 bin 目录判断,结果一样
    expect(updateCommand({ id: 'claude', npmPackage: pkg, binPath: `${NVM}/bin/claude` }))
      .toBe(`"${NVM}/bin/node" "${NVM}/bin/npm" i -g ${pkg}@latest`)
  })
  it('npm 全局目录里没有自带 node 的:显式 --prefix 装回原处', () => {
    expect(updateCommand({ id: 'gemini', npmPackage: '@google/gemini-cli', binPath: '/opt/x/bin/gemini', realPath: '/opt/x/lib/node_modules/@google/gemini-cli/bundle/gemini.js', exists: () => false }))
      .toBe('npm i -g --prefix "/opt/x" @google/gemini-cli@latest')
  })
  it('有自带更新命令的用它自己的', () => {
    expect(updateCommand({ id: 'claude', npmPackage: pkg, binPath: '/Users/u/.local/bin/claude' })).toBe('"/Users/u/.local/bin/claude" update')
    expect(updateCommand({ id: 'kimi', npmPackage: '@moonshot-ai/kimi-code', binPath: '/Users/u/.kimi-code/bin/kimi' })).toBe('"/Users/u/.kimi-code/bin/kimi" update')
    expect(updateCommand({ id: 'opencode', npmPackage: 'opencode-ai', binPath: '/usr/local/bin/opencode' })).toBe('"/usr/local/bin/opencode" upgrade')
    expect(updateCommand({ id: 'copilot', npmPackage: '@github/copilot', binPath: '/usr/local/bin/copilot' })).toBe('"/usr/local/bin/copilot" update')
  })
  it('Homebrew 装的:brew upgrade', () => {
    expect(updateCommand({ id: 'codex', npmPackage: '@openai/codex', binPath: '/opt/homebrew/bin/codex', realPath: '/opt/homebrew/Cellar/codex/0.174.0/bin/codex' })).toBe('brew upgrade codex')
  })
  it('什么都看不出来:普通 npm', () => {
    expect(updateCommand({ id: 'codex', npmPackage: '@openai/codex', binPath: '/opt/homebrew/bin/codex' })).toBe('npm i -g @openai/codex@latest')
    expect(updateCommand({ id: 'codex', npmPackage: '@openai/codex' })).toBe('npm i -g @openai/codex@latest')
  })
})
