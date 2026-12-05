import type { ChatMessage } from '@shared/types'

/**
 * ⌘F 会话内查找:命中按**数据**算,不按 DOM 算。
 *
 * ★为什么不直接在 DOM 里找:当前对话是窗口化渲染的(timelineWindow.ts,默认只渲染最后 40 条),
 *  更早的消息根本不在 DOM 里 —— 只扫 DOM 会漏掉它们,计数也会随「加载更早」跳来跳去。
 *  所以总数和顺序从 `messages` 来;跳到某一处时再把窗口放大到包含那条消息,然后在那条消息的 DOM 里高亮。
 * ★默认只搜用户和 AI 的正文(`text`);工具输出要用户自己打开「含工具输出」才算。
 */
export interface FindHit {
  msgId: string
  /** 这条消息在 messages 里的下标(放大窗口用)。 */
  index: number
  /** 落在工具输出里(DOM 里通常是折叠的,只跳到那条消息,不做行内高亮)。 */
  inTool: boolean
  /** 这条消息正文里的第几处(从 0 起;inTool 时无意义)。 */
  nth: number
}

export function countOccurrences(hay: string, needle: string): number {
  if (!needle || !hay) return 0
  const h = hay.toLocaleLowerCase()
  const n = needle.toLocaleLowerCase()
  let count = 0
  let at = h.indexOf(n)
  while (at !== -1) { count++; at = h.indexOf(n, at + n.length) }
  return count
}

export function findHits(messages: readonly ChatMessage[], query: string, withTools: boolean): FindHit[] {
  const q = query.trim()
  if (!q) return []
  const out: FindHit[] = []
  messages.forEach((m, index) => {
    const n = countOccurrences(m.text, q)
    for (let k = 0; k < n; k++) out.push({ msgId: m.id, index, inTool: false, nth: k })
    if (withTools && m.tools) {
      for (const t of m.tools) {
        const c = countOccurrences(t.title, q) + countOccurrences(t.output ?? '', q)
        for (let k = 0; k < c; k++) out.push({ msgId: m.id, index, inTool: true, nth: k })
      }
    }
  })
  return out
}

/** 渲染出来的一条消息里,query 的每一处对应的 Range(只看正文;工具卡、思考块不算)。 */
export function textRanges(root: Element, query: string): Range[] {
  const q = query.trim().toLocaleLowerCase()
  if (!q) return []
  const out: Range[] = []
  const bodies = root.matches('.msg-body') ? [root] : Array.from(root.querySelectorAll('.msg-body'))
  for (const body of bodies) {
    const walker = root.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
      acceptNode: n => (n.parentElement?.closest('.tool-block, .think, button') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    })
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.nodeValue ?? '').toLocaleLowerCase()
      let at = text.indexOf(q)
      while (at !== -1) {
        const r = root.ownerDocument.createRange()
        r.setStart(node, at)
        r.setEnd(node, at + q.length)
        out.push(r)
        at = text.indexOf(q, at + q.length)
      }
    }
  }
  return out
}

/** 窗口至少要放出多少条,才能把第 index 条消息渲染出来。 */
export function shownCountFor(total: number, index: number, current: number): number {
  return Math.max(current, total - index)
}
