import { describe, it, expect } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readIndex, upsertSessions } from './importStore'
import type { DiscoveredSession } from '@shared/types'

const s = (id: string, count: number): DiscoveredSession =>
  ({ source: 'claude', externalId: id, cwd: '/p', title: id, startedAt: 1, lastTs: 1, messageCount: count, filePaths: [], hasBody: true })

describe('importStore', () => {
  it('returns empty index when file missing', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'idx-')), 'imported-sessions.json')
    expect(readIndex(f)).toEqual({ version: 1, scannedAt: 0, sessions: [] })
  })
  it('upserts deduped by (source, externalId)', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'idx-')), 'imported-sessions.json')
    upsertSessions([s('a', 1)], 100, f)
    upsertSessions([s('a', 5), s('b', 1)], 200, f)   // 'a' updated, 'b' added
    const idx = readIndex(f)
    expect(idx.sessions).toHaveLength(2)
    expect(idx.sessions.find(x => x.externalId === 'a')!.messageCount).toBe(5)
    expect(idx.scannedAt).toBe(200)
  })
  it('缓存:改了文件(含绕过 upsert 直接写)立刻读到新的;返回的 sessions 数组各是各的', async () => {
    const { writeFileSync } = await import('node:fs')
    const f = join(mkdtempSync(join(tmpdir(), 'idx-')), 'imported-sessions.json')
    upsertSessions([s('a', 1)], 100, f)
    const r1 = readIndex(f)
    r1.sessions.push(s('junk', 0))   // 调用方改自己那份数组,不能污染下一次读
    expect(readIndex(f).sessions.map(x => x.externalId)).toEqual(['a'])
    writeFileSync(f, JSON.stringify({ version: 1, scannedAt: 300, sessions: [s('z', 2)] }))
    const r2 = readIndex(f)
    expect(r2.scannedAt).toBe(300)
    expect(r2.sessions.map(x => x.externalId)).toEqual(['z'])
  })
})

describe('importStore without a config dir yet', () => {
  it('removeImportedCwd is a no-op when nothing was imported from that folder', async () => {
    const { mkdtempSync, existsSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const file = join(mkdtempSync(join(tmpdir(), 'imp-')), 'missing', 'imported-sessions.json')
    const { removeImportedCwd } = await import('./importStore')
    expect(() => removeImportedCwd('/nowhere', file)).not.toThrow()
    expect(existsSync(file)).toBe(false)
  })
})
