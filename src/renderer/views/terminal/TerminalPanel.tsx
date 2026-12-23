import { useEffect, useImperativeHandle, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent, Ref } from 'react'
import { useTerminals } from '../../state/useTerminals'
import { useHost, useHostReadySeq } from '../../state/useHostKey'
import { XtermView } from './XtermView'
import { needsBracketedPaste, reportFromOutput } from './termText'
import { termHandle } from './termRegistry'
import type { SendResult } from './termBridge'
import './terminal.css'

const ICON_TERM = (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 7 9 12 4 17"/><line x1="12" y1="17" x2="20" y2="17"/></svg>)
const ICON_PLUS = (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>)
const ICON_TRASH = (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>)
const ICON_CLOSE = (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>)

const ICON_ASK = (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.9 8.9 0 0 1-3.8-.8L3 21l1.9-5.1a8.3 8.3 0 1 1 16.1-4.4z"/></svg>)

/** run:贴进去之后再按一次回车(「在终端执行」);不给 = 只填进去、等人自己按回车。 */
export interface TerminalPanelApi { send(text: string, opts?: { run?: boolean }): Promise<SendResult> }
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
async function until(ok: () => boolean, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end;) { if (ok()) return true; await sleep(40) }
  return ok()
}

export function TerminalPanel({ open, dual, focused, onHandleDown, workspaceCwd, font, onRequestClose, apiRef, onRequestOpen, onAskAi }: {
  apiRef?: Ref<TerminalPanelApi>
  onRequestOpen?: () => void
  /** 把终端输出放进输入框;没有(首页)= 不显示按钮。 */
  onAskAi?: (markdown: string) => void
  open: boolean
  dual?: boolean
  focused?: boolean
  onHandleDown?: (e: ReactPointerEvent) => void
  workspaceCwd: string | undefined
  font: { fontFamily: string; fontSize: number }
  onRequestClose: () => void
}) {
  const { key: hostKey, label: hostLabel } = useHost()
  // ★`seq` 一起传进去:断线重连之后 host 上那些 pty 已经被收掉了,标签页要跟着变成「已退出」。
  const readySeq = useHostReadySeq()
  const term = useTerminals(() => workspaceCwd, { key: hostKey, seq: readySeq })

  // When the panel is opened, target the CURRENT workspace: focus its existing tab or spawn one
  // rooted there. Fires on the open edge (not on every workspace switch) so a terminal in workspace
  // X always lands in X instead of a stale tab stuck at ~.
  const wasOpen = useRef(false)
  const sending = useRef(false)
  const latest = useRef({ term, workspaceCwd })
  latest.current = { term, workspaceCwd }
  useEffect(() => {
    // 由「发到终端」打开的:挑哪一页由 send 定,这里再开一页就多出一个。
    if (open && !wasOpen.current && !sending.current) { term.openForWorkspace(workspaceCwd) }
    wasOpen.current = open
  }, [open, workspaceCwd])

  useImperativeHandle(apiRef, () => ({
    async send(text, opts) {
      const copy = async (): Promise<SendResult> => { await navigator.clipboard?.writeText(text).catch(() => {}); return 'copied' }
      if (sending.current) return copy()
      sending.current = true
      try {
        const { term: t, workspaceCwd: ws } = latest.current
        const mine = t.tabs.filter(x => !x.exited && x.wsCwd === (ws ?? ''))
        const order = [...mine.filter(x => x.id === t.activeId), ...mine.filter(x => x.id !== t.activeId)]
        let id: string | undefined
        for (const x of order) {
          const h = termHandle(x.id)
          if (!h || h.fullscreen()) continue
          // 旧版主机没有这个方法:当作判不出来。
          const busy = await window.forge.termBusy(x.id).catch(() => null)
          // 判不出前台进程时,退回看 shell 有没有在等输入。
          if (busy === true || (busy === null && !h.bracketed())) continue
          id = x.id; break
        }
        onRequestOpen?.()
        if (id) t.selectTab(id)
        else id = await t.newTab(ws, ws)
        if (!id) return copy()
        const target = id
        if (!await until(() => !!termHandle(target), 2000)) return copy()
        const h = termHandle(target)!
        // 新开的 shell 要等它画出提示符;不支持整段粘贴的 shell 会等满。
        const ready = await until(() => h.bracketed(), 4000)
        if (h.fullscreen() || (!ready && needsBracketedPaste(text))) return copy()
        h.paste(text)
        if (opts?.run) window.forge.termWrite(target, '\r')
        h.focus()
        return 'filled'
      } finally { sending.current = false }
    },
  }), [onRequestOpen])

  const askAi = () => {
    const h = active && termHandle(active.id); if (!h) return
    const md = reportFromOutput(h.selection() || h.recent())
    if (md) onAskAi?.(md)
  }

  const active = term.tabs.find(t => t.id === term.activeId)

  // C1: Always render (never early-return); use open/dual class to toggle visibility
  return (
    <div className={`term${open ? ' open' : ''}${dual ? ' dual' : ''}${focused ? ' focused' : ''}`} id="termPanel">
      {onHandleDown && <div className="panel-resizer" data-resize-panel="term" onPointerDown={onHandleDown} role="separator" aria-orientation="horizontal" title="拖动调整高度" />}
      <div className="term-head">
        <span className="tt">{ICON_TERM}终端</span>
        {/* ★终端现在**跟着 host 走**(term:* 进了方法表):连哪台,开的就是哪台的 shell。
            这枚芯片因此从警告变成了标识 —— 但它一个字都不能省:一个看起来一模一样的黑框里
            敲 `rm -rf`,「这是哪台机器」是屏幕上唯一能回答这个问题的东西。 */}
        {hostKey !== 'local' && (
          <span className="term-localtag" title={`这个终端跑在「${hostLabel}」上,不是本机`}>
            {hostLabel}
          </span>
        )}
        <div className="term-tabs">
          {term.tabs.map(t => (
            <span key={t.id} className={`term-tab${t.id === term.activeId ? ' on' : ''}`} onClick={() => term.selectTab(t.id)}>
              <span className="tdot" /><span className="tnm">{t.title}{t.exited ? ' (已退出)' : ''}{t.error ? ` — ${t.error}` : ''}</span>
              <span className="tx" onClick={e => { e.stopPropagation(); term.closeTab(t.id) }}>×</span>
            </span>
          ))}
        </div>
        <button
          className="term-newtab"
          title={term.tabs.length >= 12 ? '已达上限(最多 12 个终端)' : '新建终端'}
          disabled={term.tabs.length >= 12}
          onClick={() => void term.newTab()}
        >{ICON_PLUS}</button>
        <div className="term-act">
          <span className="term-cwd" title="当前目录">{active?.cwd ?? '~'}</span>
          {onAskAi && <button className="lg-btn" title="把选中的内容发给 AI；没选中就发上一条命令和输出" disabled={!active} onClick={askAi}>{ICON_ASK}发给 AI</button>}
          <button className="lg-btn" title="清屏 (clear)" onClick={() => active && window.forge.termWrite(active.id, 'clear\n')}>{ICON_TRASH}清屏</button>
          <button className="lg-btn" title="关闭 (⌃`)" onClick={onRequestClose}>{ICON_CLOSE}</button>
        </div>
      </div>
      {/* ★遍历的是 allTabs 而不是 tabs:切到别的主机时,那台的 xterm 实例必须**留着**(只是不显示)。
          卸载 = term.dispose() = 回滚缓冲全没,切回来是一块空屏。 */}
      <div className="term-body">
        {term.allTabs.map(t => (
          <XtermView key={t.id} termId={t.id} active={t.id === term.activeId} visible={open && t.id === term.activeId} font={font} />
        ))}
        {active?.error && (
          <div className="term-error">{active.error}</div>
        )}
      </div>
    </div>
  )
}
