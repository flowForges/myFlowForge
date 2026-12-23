import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DiscoveredSession, ImportedIndex } from '@shared/types'
import { sysFile } from '../config/paths'
import { writeJsonAtomic } from '../util/atomicWrite'

export function importIndexFile(): string { return sysFile('imported-sessions.json') }

const EMPTY: ImportedIndex = { version: 1, scannedAt: 0, sessions: [] }

/**
 * ★按 mtime + size 缓存解析结果。readSessions(每次列 / 切 / 改会话都走)每次都要读这份**全机**的
 *  导入索引,导入过成百上千个外部会话的机器上它是个大 JSON,每次重新 parse 就是白白卡主线程。
 *  stat(inode / mtime / size)不一样就重读,所以别的写入口(含别的进程)改了也不会读到旧的。
 * ★返回的 sessions 数组是新的(可以随便 filter / push),里面的条目对象是共享的 —— 调用方都只读它们。
 */
let indexCache: { file: string; ino: number; mtimeMs: number; size: number; scannedAt: number; sessions: DiscoveredSession[] } | null = null
export function readIndex(file = importIndexFile()): ImportedIndex {
  try {
    if (!existsSync(file)) return { ...EMPTY, sessions: [] }
    const st = statSync(file)
    const c = indexCache
    if (c && c.file === file && c.ino === st.ino && c.mtimeMs === st.mtimeMs && c.size === st.size) return { version: 1, scannedAt: c.scannedAt, sessions: [...c.sessions] }
    const o = JSON.parse(readFileSync(file, 'utf8'))
    if (o && Array.isArray(o.sessions)) {
      indexCache = { file, ino: st.ino, mtimeMs: st.mtimeMs, size: st.size, scannedAt: o.scannedAt ?? 0, sessions: o.sessions }
      return { version: 1, scannedAt: o.scannedAt ?? 0, sessions: [...o.sessions] }
    }
    return { ...EMPTY, sessions: [] }
  } catch { return { ...EMPTY, sessions: [] } }
}

export function upsertSessions(sessions: DiscoveredSession[], scannedAt: number, file = importIndexFile()): ImportedIndex {
  const idx = readIndex(file)
  const key = (s: DiscoveredSession) => `${s.source}::${s.externalId}`
  const map = new Map(idx.sessions.map(s => [key(s), s]))
  for (const s of sessions) map.set(key(s), s)
  const next: ImportedIndex = { version: 1, scannedAt, sessions: [...map.values()] }
  mkdirSync(dirname(file), { recursive: true })
  writeJsonAtomic(file, next)
  return next
}

export function removeImportedCwd(cwd: string, file = importIndexFile()): void {
  const idx = readIndex(file)
  const kept = idx.sessions.filter(s => s.cwd !== cwd)
  if (kept.length === idx.sessions.length) return // nothing imported from there: don't create / rewrite the file
  writeJsonAtomic(file, { ...idx, sessions: kept })
}
