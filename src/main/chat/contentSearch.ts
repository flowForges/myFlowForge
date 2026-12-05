import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChatMessage, ContentSearchHit } from '@shared/types'

export type { ContentSearchHit }
import { sessionsDir } from './chatStore'

/**
 * 侧栏搜索的「对话内容」:在各工作区的会话文件里找用户和 AI 说过的话。
 *
 * ★只搜 `text`(用户输入 + AI 回答)。工具输出不搜 —— 那里全是日志和文件内容,搜一个词能命中几百处,
 *  把真正想找的那句话淹掉(用户定的)。归档的工作区由调用方不传进来。
 * ★按文件 (mtime, size) 缓存解析结果:本机实测 23 个工作区 / 87 个会话 / 40MB,全量解析约 0.5s,
 *  缓存后一次搜索只剩字符串查找。会话文件只会追加或整体改写,两种都会改 mtime/size。
 */

interface Line { who: 'user' | 'ai'; text: string; lower: string }
interface Parsed { mtimeMs: number; size: number; lines: Line[] }

const cache = new Map<string, Parsed>()

/** 只给测试用。 */
export function _resetContentSearchCache(): void { cache.clear() }

async function load(file: string, mtimeMs: number, size: number): Promise<Line[]> {
  const hit = cache.get(file)
  if (hit && hit.mtimeMs === mtimeMs && hit.size === size) return hit.lines
  const lines: Line[] = []
  let raw = ''
  try { raw = await readFile(file, 'utf8') } catch { return [] }
  for (const l of raw.split('\n')) {
    if (!l) continue
    try {
      const m = JSON.parse(l) as ChatMessage
      if ((m.who !== 'user' && m.who !== 'ai') || typeof m.text !== 'string' || !m.text) continue
      lines.push({ who: m.who, text: m.text, lower: m.text.toLocaleLowerCase() })
    } catch { /* 坏行跳过 */ }
  }
  cache.set(file, { mtimeMs, size, lines })
  return lines
}

function countIn(lower: string, q: string): number {
  let n = 0
  for (let at = lower.indexOf(q); at !== -1; at = lower.indexOf(q, at + q.length)) n++
  return n
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ')

/** 命中处前后各截一段,压成一行。前面短一点,让命中的词靠左、在窄侧栏里也看得见。 */
export function snippetAround(text: string, at: number, len: number, before = 16, after = 60): { pre: string; match: string; post: string } {
  const s = Math.max(0, at - before)
  const e = Math.min(text.length, at + len + after)
  return {
    pre: (s > 0 ? '…' : '') + oneLine(text.slice(s, at)).trimStart(),
    match: text.slice(at, at + len),
    post: oneLine(text.slice(at + len, e)).trimEnd() + (e < text.length ? '…' : ''),
  }
}

/** ★异步读盘:第一次搜要把所有会话文件解析一遍,同步读会把主进程卡住半秒。 */
export async function searchSessionContent(workspacePaths: readonly string[], query: string, limit = 200): Promise<ContentSearchHit[]> {
  const q = query.trim().toLocaleLowerCase()
  if (q.length < 2) return []
  const out: ContentSearchHit[] = []
  for (const ws of workspacePaths) {
    const dir = sessionsDir(ws)
    let names: string[]
    try { names = await readdir(dir) } catch { continue }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue
      const file = join(dir, name)
      let st
      try { st = await stat(file) } catch { continue }
      const lines = await load(file, st.mtimeMs, st.size)
      let count = 0
      let last: Line | null = null
      for (const l of lines) {
        const c = countIn(l.lower, q)
        if (c) { count += c; last = l }
      }
      if (!count || !last) continue
      const at = last.lower.indexOf(q)
      out.push({ workspacePath: ws, sessionId: name.slice(0, -'.jsonl'.length), count, who: last.who, ...snippetAround(last.text, at, q.length), mtime: st.mtimeMs })
    }
  }
  out.sort((a, b) => b.mtime - a.mtime)
  return out.slice(0, limit)
}
