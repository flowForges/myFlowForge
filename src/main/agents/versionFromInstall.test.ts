import { describe, it, expect, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { versionFromInstall } from './detect'

const root = mkdtempSync(join(tmpdir(), 'vfi-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('versionFromInstall', () => {
  it('npm 装的:顺着符号链接读那个包自己的 package.json(不被里面嵌套的 node_modules 带偏)', () => {
    const pkgDir = join(root, 'lib', 'node_modules', '@scope', 'cli')
    mkdirSync(join(pkgDir, 'node_modules', 'dep'), { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: '@scope/cli', version: '2.1.357' }))
    writeFileSync(join(pkgDir, 'node_modules', 'dep', 'package.json'), JSON.stringify({ version: '9.9.9' }))
    writeFileSync(join(pkgDir, 'node_modules', 'dep', 'bin.js'), '')
    mkdirSync(join(root, 'bin'))
    symlinkSync(join(pkgDir, 'node_modules', 'dep', 'bin.js'), join(root, 'bin', 'cli'))
    expect(versionFromInstall(join(root, 'bin', 'cli'))).toBe('2.1.357')
  })
  it('claude 官方安装版:versions/<版本>;读不到 → undefined', () => {
    const v = join(root, 'share', 'claude', 'versions', '2.1.357')
    mkdirSync(join(root, 'share', 'claude', 'versions'), { recursive: true })
    writeFileSync(v, '')
    symlinkSync(v, join(root, 'claude'))
    expect(versionFromInstall(join(root, 'claude'))).toBe('2.1.357')
    expect(versionFromInstall(join(root, 'nope'))).toBeUndefined()
  })
})
