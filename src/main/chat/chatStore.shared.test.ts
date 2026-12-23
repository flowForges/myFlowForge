import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, appendFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendMessage, appendMessages, readMessagesShared, removeMessage, updateMessage, forgetSession, sessionMessagesFile } from './chatStore'
import type { ChatMessage } from '@shared/types'

let ws: string
beforeEach(() => { ws = mkdtempSync(join(tmpdir(), 'chat-shared-')) })
afterEach(() => rmSync(ws, { recursive: true, force: true }))

const msg = (id: string, text = id): ChatMessage => ({ id, who: 'user', text, ts: '00:00:00' })

describe('readMessagesShared(切会话拉历史用的解析缓存)', () => {
  it('文件没变 → 直接还上一次解析好的那份(不再读盘 parse)', () => {
    appendMessage(ws, 's1', msg('1'))
    const a = readMessagesShared(ws, 's1')
    expect(a.map(m => m.id)).toEqual(['1'])
    expect(readMessagesShared(ws, 's1')).toBe(a)
  })
  it('本文件的每个写入口都会让缓存失效', () => {
    appendMessage(ws, 's1', msg('1'))
    readMessagesShared(ws, 's1')
    appendMessages(ws, 's1', [msg('2'), msg('3')])
    expect(readMessagesShared(ws, 's1').map(m => m.id)).toEqual(['1', '2', '3'])
    updateMessage(ws, 's1', '2', m => ({ ...m, text: 'X' }))
    expect(readMessagesShared(ws, 's1').find(m => m.id === '2')?.text).toBe('X')
    removeMessage(ws, 's1', '3')
    expect(readMessagesShared(ws, 's1').map(m => m.id)).toEqual(['1', '2'])
    forgetSession(ws, 's1')
    expect(readMessagesShared(ws, 's1')).toEqual([])
  })
  it('别的写入口(绕过 chatStore 直接改文件)也读得到新内容 —— 失效靠 stat', () => {
    appendMessage(ws, 's1', msg('1'))
    readMessagesShared(ws, 's1')
    appendFileSync(sessionMessagesFile(ws, 's1'), JSON.stringify(msg('2')) + '\n')
    expect(readMessagesShared(ws, 's1').map(m => m.id)).toEqual(['1', '2'])
    writeFileSync(sessionMessagesFile(ws, 's1'), JSON.stringify(msg('9')) + '\n')
    expect(readMessagesShared(ws, 's1').map(m => m.id)).toEqual(['9'])
  })
  it('没有消息文件 → 空', () => {
    expect(readMessagesShared(ws, 'nope')).toEqual([])
  })
  it('会话之间互不串', () => {
    appendMessage(ws, 'a', msg('a1'))
    appendMessage(ws, 'b', msg('b1'))
    expect(readMessagesShared(ws, 'a').map(m => m.id)).toEqual(['a1'])
    expect(readMessagesShared(ws, 'b').map(m => m.id)).toEqual(['b1'])
  })
})
