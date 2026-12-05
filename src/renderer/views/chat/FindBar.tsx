import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { ChatMessage } from '@shared/types'
import { findHits, textRanges } from './findInSession'

/** 打开查找栏(可带上要搜的词)。App 的 ⌘F 和侧栏「对话内容」结果都走它。 */
export const OPEN_FIND_IN_SESSION = 'forge:find-in-session'
/**
 * target = `${wsPath}::${sessionId}`:要在**另一个**会话里打开(侧栏点「对话内容」)。
 * ★切会话是异步的,打开事件可能比切换先到 —— 所以先记下来,查找栏换到那个会话时自己取走。
 */
let pending: { target: string; query: string } | null = null
export const openFindInSession = (query?: string, target?: string): void => {
  if (target && query) pending = { target, query }
  window.dispatchEvent(new CustomEvent(OPEN_FIND_IN_SESSION, { detail: { query, target } }))
}
const takePending = (key: string): string | null => {
  if (!pending || pending.target !== key) return null
  const q = pending.query
  pending = null
  return q
}

const HL_ALL = 'ff-find'
const HL_CUR = 'ff-find-cur'

interface HighlightRegistry { set(name: string, h: unknown): void; delete(name: string): void }
const registry = (): HighlightRegistry | null =>
  (typeof CSS !== 'undefined' && (CSS as unknown as { highlights?: HighlightRegistry }).highlights) || null
const HighlightCtor = (): (new (...r: Range[]) => unknown) | null =>
  (typeof window !== 'undefined' && (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight) || null

function clearHighlights(): void {
  const reg = registry()
  reg?.delete(HL_ALL)
  reg?.delete(HL_CUR)
}

export interface FindBarProps {
  messages: readonly ChatMessage[]
  scrollRef: RefObject<HTMLDivElement | null>
  /** 让第 index 条消息进到渲染窗口里(时间线是窗口化的,早的消息不在 DOM 里)。 */
  ensureShown: (index: number) => void
  /** 换会话时清掉查找状态。 */
  resetKey: string
}

export function FindBar({ messages, scrollRef, ensureShown, resetKey }: FindBarProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [withTools, setWithTools] = useState(false)
  const [cur, setCur] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const keyRef = useRef(resetKey)

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ query?: string; target?: string }>).detail
      if (d?.target && d.target !== keyRef.current) return
      if (d?.target) takePending(d.target)
      const q = d?.query
      setOpen(true)
      if (typeof q === 'string' && q) { setQuery(q); setCur(0) }
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select() })
    }
    window.addEventListener(OPEN_FIND_IN_SESSION, onOpen)
    return () => window.removeEventListener(OPEN_FIND_IN_SESSION, onOpen)
  }, [])

  // 换会话:有等着在这个会话里打开的就打开,否则关掉
  useEffect(() => {
    keyRef.current = resetKey
    const q = takePending(resetKey)
    if (q) {
      setQuery(q); setCur(0); setOpen(true)
      requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.select() })
    } else setOpen(false)
  }, [resetKey])

  const hits = useMemo(() => (open ? findHits(messages, query, withTools) : []), [open, messages, query, withTools])
  const total = hits.length
  const at = total ? Math.min(cur, total - 1) : 0

  // 跳到当前这一处:先让那条消息进窗口,等它渲染出来再滚过去、画高亮。
  const hit = hits[at]
  // 只有换到另一处时才滚动;流式输出让 hits 重算时只重画高亮,不把人拽走
  const scrolledKey = useRef('')
  useEffect(() => {
    if (!open || !hit) { clearHighlights(); scrolledKey.current = ''; return }
    ensureShown(hit.index)
    let tries = 0
    let raf = 0
    const paint = () => {
      const root = scrollRef.current
      const el = root?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(hit.msgId)}"]`)
      if (!root || !el) {
        if (++tries < 10) raf = requestAnimationFrame(paint)
        return
      }
      const all: Range[] = []
      let current: Range | null = null
      const seen = new Set<string>()
      for (const h of hits) {
        if (seen.has(h.msgId)) continue
        seen.add(h.msgId)
        const m = root.querySelector(`[data-msg-id="${CSS.escape(h.msgId)}"]`)
        if (!m) continue
        const ranges = textRanges(m, query)
        all.push(...ranges)
        if (h.msgId === hit.msgId && !hit.inTool) current = ranges[Math.min(hit.nth, ranges.length - 1)] ?? null
      }
      const reg = registry()
      const H = HighlightCtor()
      if (reg && H) {
        reg.set(HL_ALL, new H(...all))
        if (current) reg.set(HL_CUR, new H(current)); else reg.delete(HL_CUR)
      }
      const key = `${hit.msgId}:${hit.inTool}:${hit.nth}:${query}`
      if (scrolledKey.current !== key) {
        scrolledKey.current = key
        const target = current?.startContainer.parentElement ?? el
        target.scrollIntoView?.({ block: 'center' })
      }
    }
    raf = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(raf)
    // hits 变了(流式输出追加了内容)也要重画
  }, [open, hit, hits, query, ensureShown, scrollRef])

  useEffect(() => () => clearHighlights(), [])

  if (!open) return null

  const step = (d: 1 | -1) => { if (total) setCur((at + d + total) % total) }
  const close = () => { setOpen(false); clearHighlights() }

  return (
    <div className="find-bar" role="search">
      <svg className="find-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input
        ref={inputRef}
        className="find-input"
        value={query}
        placeholder="在本会话中查找"
        spellCheck={false}
        onChange={e => { setQuery(e.target.value); setCur(0) }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); close() }
          else if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1) }
          else if (e.key === 'ArrowDown') { e.preventDefault(); step(1) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1) }
        }}
      />
      <span className={`find-count${query.trim() && !total ? ' none' : ''}`}>{query.trim() ? (total ? `${at + 1} / ${total}` : '0') : ''}</span>
      <button type="button" className={`find-tools${withTools ? ' on' : ''}`} aria-pressed={withTools} onClick={() => { setWithTools(v => !v); setCur(0) }}>含工具输出</button>
      <button type="button" className="find-btn" aria-label="上一处" disabled={!total} onClick={() => step(-1)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 15 6-6 6 6" /></svg>
      </button>
      <button type="button" className="find-btn" aria-label="下一处" disabled={!total} onClick={() => step(1)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <button type="button" className="find-btn" aria-label="关闭查找" onClick={close}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
      </button>
    </div>
  )
}
