import { describe, it, expect } from 'vitest'
import type { ChatMessage } from '@shared/types'
import { countOccurrences, findHits, shownCountFor, textRanges } from './findInSession'

const m = (id: string, who: 'user' | 'ai', text: string, tools?: ChatMessage['tools']): ChatMessage => ({ id, who, text, ts: '', tools } as ChatMessage)

describe('findInSession', () => {
  it('不区分大小写数出现次数,不重叠', () => {
    expect(countOccurrences('Token token TOKEN', 'token')).toBe(3)
    expect(countOccurrences('aaaa', 'aa')).toBe(2)
    expect(countOccurrences('', 'a')).toBe(0)
  })

  it('默认只算用户和 AI 的正文;打开「含工具输出」才算工具', () => {
    const msgs = [m('1', 'user', 'npm test 挂了'), m('2', 'ai', '再跑一次 npm test', [{ id: 't', title: 'Bash: npm test', status: 'ok', output: 'npm test ok' }])]
    expect(findHits(msgs, 'npm test', false).map(h => [h.msgId, h.inTool, h.nth])).toEqual([['1', false, 0], ['2', false, 0]])
    const withTools = findHits(msgs, 'npm test', true)
    expect(withTools).toHaveLength(4)
    expect(withTools.filter(h => h.inTool).every(h => h.msgId === '2' && h.index === 1)).toBe(true)
    expect(findHits(msgs, '   ', true)).toEqual([])
  })

  it('窗口放大到刚好包含那条消息,不缩小', () => {
    expect(shownCountFor(100, 10, 40)).toBe(90)
    expect(shownCountFor(100, 80, 40)).toBe(40)
  })

  it('只在正文里找 Range,工具卡、思考块、按钮不算', () => {
    document.body.innerHTML = `<div class="msg ai" data-msg-id="x"><div class="think"><div class="think-body">foo</div></div>
      <div class="msg-body ans"><p>Foo and <b>foo</b></p><div class="tool-block">foo</div><button>foo</button></div>
      <div class="msg-meta">foo</div></div>`
    const rs = textRanges(document.querySelector('[data-msg-id="x"]')!, 'FOO')
    expect(rs.map(r => r.toString())).toEqual(['Foo', 'foo'])
  })
})
