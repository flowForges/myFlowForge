import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchSessionContent, snippetAround, _resetContentSearchCache } from './contentSearch'

const ws = () => {
  const d = mkdtempSync(join(tmpdir(), 'ff-cs-'))
  mkdirSync(join(d, '.forge', 'sessions'), { recursive: true })
  return d
}
const line = (o: object) => JSON.stringify({ id: Math.random().toString(36).slice(2), ts: '2026-12-01T00:00:00Z', ...o }) + '\n'
const write = (w: string, sid: string, rows: object[], mtime?: number) => {
  const f = join(w, '.forge', 'sessions', `${sid}.jsonl`)
  writeFileSync(f, rows.map(line).join(''))
  if (mtime) utimesSync(f, mtime, mtime)
  return f
}

describe('searchSessionContent', () => {
  beforeEach(() => _resetContentSearchCache())

  it('搜用户和 AI 的正文,不搜工具输出;按会话数处数,摘要取最近一条命中', async () => {
    const w = ws()
    write(w, 's1', [
      { who: 'user', text: '登录页的 Token 过期了' },
      { who: 'ai', text: '我看了 token 刷新逻辑', tools: [{ id: 't', title: 'Bash', status: 'ok', output: 'token token token' }] },
    ])
    const r = await searchSessionContent([w], 'TOKEN')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ workspacePath: w, sessionId: 's1', count: 2, who: 'ai', match: 'token' })
    expect(r[0].pre + r[0].match + r[0].post).toBe('我看了 token 刷新逻辑')
  })

  it('少于 2 个字不搜;没有会话目录的工作区跳过', async () => {
    const w = ws()
    write(w, 's1', [{ who: 'user', text: 'abc' }])
    expect(await searchSessionContent([w], 'a')).toEqual([])
    expect(await searchSessionContent([join(w, 'nope')], 'abc')).toEqual([])
  })

  it('按会话文件的时间从新到旧;只传进来的工作区才搜', async () => {
    const a = ws(), b = ws(), c = ws()
    write(a, 'old', [{ who: 'user', text: '部署脚本' }], 1_000_000)
    write(b, 'new', [{ who: 'ai', text: '部署脚本改好了' }], 2_000_000)
    write(c, 'skip', [{ who: 'ai', text: '部署脚本' }], 3_000_000)
    const r = await searchSessionContent([a, b], '部署')
    expect(r.map(h => h.sessionId)).toEqual(['new', 'old'])
  })

  it('文件追加后缓存失效,能搜到新内容;坏行跳过', async () => {
    const w = ws()
    const f = write(w, 's1', [{ who: 'user', text: 'hello' }])
    expect(await searchSessionContent([w], 'world')).toEqual([])
    appendFileSync(f, '{bad json\n' + line({ who: 'ai', text: 'hello world' }))
    const r = await searchSessionContent([w], 'world')
    expect(r).toHaveLength(1)
    expect(r[0].count).toBe(1)
  })
})

describe('snippetAround', () => {
  it('前后截断加省略号,换行压成空格', () => {
    const text = 'x'.repeat(40) + 'KEY' + '\n\n' + 'y'.repeat(100)
    const s = snippetAround(text, 40, 3)
    expect(s.pre.startsWith('…')).toBe(true)
    expect(s.match).toBe('KEY')
    expect(s.post.startsWith(' y')).toBe(true)
    expect(s.post.endsWith('…')).toBe(true)
  })
})
