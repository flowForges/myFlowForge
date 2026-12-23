import { useState, useEffect, useMemo, startTransition, memo } from 'react'
import type { ChatMessage, DesignDocRef } from '@shared/types'
import { fmtMsgTime, fmtMsgTimeFull } from '@shared/relTime'
import { ThinkBlock } from './ThinkBlock'
import { SubagentCards } from './SubagentCards'
import { DelegateBlock } from './DelegateBlock'
import { ToolBlock } from './ToolBlock'
import { TurnTimer } from './TurnTimer'
import { Markdown } from './markdown'
import { inlineAnswers, splitByAnswers } from '@shared/chat/answerSegments'
import { Lightbox } from '../../components/Lightbox'
import { useAttachThumbs, IMAGE_EXT } from './attachThumbs'
import { limitResumeText } from '@shared/usage/rateLimit'
import { createContext, useContext } from 'react'

/** 「额度用完」那一条上的「继续」按钮怎么发 —— 由会话视图提供(它知道当前的代理 / 模型)。 */
export const ContinueCtx = createContext<(() => void) | null>(null)

function LimitStrip({ resetsAt }: { resetsAt?: number }) {
  const cont = useContext(ContinueCtx)
  const ready = !resetsAt || resetsAt <= Date.now()
  return (
    <div className={`msg-limit${ready ? ' ready' : ''}`} role="status">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
      <span className="msg-limit-t">{ready && resetsAt ? '额度已恢复' : limitResumeText(resetsAt)}</span>
      {cont && <button type="button" className="msg-limit-go" onClick={cont}>继续</button>}
    </div>
  )
}

// ---- module-level SVG consts (1:1 with the prototype markup) ----
const FILE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
)
const COPY_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>
)

function fmtSize(bytes: number): string {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

interface Props {
  msg: ChatMessage
  streaming: boolean
  index?: number
  onViewChanges?: () => void
  onOpenDoc?: (doc: DesignDocRef) => void
}

function MessageImpl({ msg, streaming, index, onViewChanges, onOpenDoc }: Props) {
  const isUser = msg.who === 'user'
  const showAnswer = !isUser && (!!msg.text || !streaming)
  const { thumbs, preview, setPreview, openPreview } = useAttachThumbs(msg.files)
  const [copied, setCopied] = useState(false)

  // A live-only delegate-batch message carries a `delegate` block and no text — render just the block
  // (no answer eyebrow / copy meta / empty bubble). It rides in the timeline right below the main agent's
  // 「已派发」reply. See DelegateBlock / useChat's delegate-* cases.
  if (!isUser && msg.delegate) {
    return <div className="msg ai msg-delegate"><DelegateBlock batch={msg.delegate} /></div>
  }
  // 会话互通:从官方 App 补齐时积压太长,前面的折成这一行。
  if (msg.ext?.earlier) {
    return <div className="msg ai msg-ext-earlier"><span className="tq-src">更早的 {msg.ext.earlier} 条</span></div>
  }
  // 在官方 App 里发生的那一轮(见 ChatMessage.ext),复用「插话」那枚药丸的样式。
  // 接管时带过来的历史标 `来源: <App>`,回到我方时补齐的标 `在 <App> 中`。
  const extTag = msg.ext ? <span className="tq-src msg-ext">{msg.ext.imported ? `来源: ${msg.ext.app}` : `在 ${msg.ext.app} 中`}</span> : null

  // Switching into a session whose messages are large parses every body's Markdown synchronously in
  // one commit → the app freezes (beachball). For a big, settled (non-streaming) reply, show the raw
  // text first (cheap) and upgrade to parsed Markdown in a low-priority transition, so the switch
  // stays responsive. Small replies (the common case) parse immediately — no flash. Streaming replies
  // always render live so tokens appear as they arrive.
  const heavy = !isUser && !streaming && msg.text.length > 4000
  const [rich, setRich] = useState(!heavy)
  useEffect(() => {
    if (heavy && !rich) startTransition(() => setRich(true))
  }, [heavy, rich])
  // 「你的选择」锚在正文里答的那个位置(ChatMessage.answers):正文在锚点处切开,选择插进去。
  // 没有选择时为 null,走原来那一段正文的路径,结构一点不变。
  const segments = useMemo(() => (msg.answers?.length ? splitByAnswers(msg.text, msg.answers) : null), [msg.text, msg.answers])
  const copy = () => {
    navigator.clipboard?.writeText(isUser ? msg.text : inlineAnswers(msg.text, msg.answers)).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }).catch(() => { /* clipboard unavailable */ })
  }
  return (
    <div className={`msg ${msg.who}`} data-msg-id={msg.id} {...(isUser ? { 'data-user-msg': index } : {})}>
      {/* Only two roles (you vs the agent) and the layout already distinguishes them — drop the
         「你」/「主代理」avatar + label. Keep just the model tag on AI replies. The real-time log
         still attributes each line to its agent. */}
      {!isUser && (msg.model || msg.ext || streaming || (msg.startedAt != null && msg.endedAt != null)) && (
        <div className="msg-head">
          {extTag}
          {msg.model && <span className="msg-model">{msg.model}</span>}
          <TurnTimer startedAt={msg.startedAt} endedAt={msg.endedAt} streaming={streaming} />
        </div>
      )}
      {msg.think && <ThinkBlock think={msg.think} streaming={streaming} />}
      {!isUser && msg.tools?.length ? <ToolBlock tools={msg.tools} stateKey={msg.id} messageId={msg.id} defaultCollapsed={!!msg.ext} /> : null}
      {!isUser && msg.subagents?.length ? <SubagentCards subagents={msg.subagents} live={streaming} /> : null}
      {isUser ? (
        <div className="msg-body user-body">
          {/* 这条用户消息是在一轮跑着时「插话」并进那一轮的(见 ChatMessage.interjected)。
              复用队列条里「来自{source}」那枚药丸的样式(.tq-src),不新起一套。 */}
          {msg.interjected && <span className="tq-src">插话</span>}
          {extTag}
          <div className="user-bubble">{msg.text}</div>
        </div>
      ) : (
        <div className={`answer-block${showAnswer ? ' show' : ''}`}>
          {/* ★★结论落地之后这枚标记整个消失。它原来是一枚 accent 色 + 底色 + 边框 + 药丸圆角 +
              两条动画的东西,全部信息量只有「下面是回答」—— 而这件事**位置已经说清楚了**:
              过程都收在左轨里,正文从轨道外重新起头,那个位移本身就是分界。
              ★生成中留着:那时它说的是「还在写」,是真信息。但降成一行安静的灰字 + 一个脉冲点。 */}
          {showAnswer && streaming && (
            <div className="ans-live"><span className="pd" aria-hidden="true" />回答中</div>
          )}
          {/* AI replies are Markdown (headings/lists/code/bold); user input stays literal. A large,
             settled reply renders as raw text for one frame (pre-wrap keeps its height close to the
             parsed version, so the swap barely shifts scroll) then upgrades to Markdown. */}
          {msg.limit && <LimitStrip resetsAt={msg.limit.resetsAt} />}
          <div className={`msg-body ans${msg.limit ? ' msg-limit-raw' : ''}`}>
            {segments
              ? segments.map((seg, i) => seg.kind === 'answer'
                  ? <div className="ans-note" key={i}><Markdown text={seg.text} /></div>
                  : rich
                    ? <Markdown key={i} text={seg.text} streaming={streaming && i === segments.length - 1} />
                    : <div className="ans-plain" key={i}>{seg.text}</div>)
              : rich ? <Markdown text={msg.text} streaming={streaming} /> : <div className="ans-plain">{msg.text}</div>}
            {streaming && <span className="pending" />}
          </div>
        </div>
      )}
      {!isUser && msg.docs?.length ? (
        <div className="msg-docs">
          {msg.docs.map((d, i) => (
            <button className="msg-doc" key={d.cwd + '::' + d.path + '::' + i} onClick={() => onOpenDoc?.(d)} title={d.path}>
              {FILE_ICON}
              <span className="md-name">打开文档{msg.docs!.length > 1 ? ` · ${d.name}` : ''}</span>
            </button>
          ))}
        </div>
      ) : null}
      {!isUser && msg.changes && msg.changes.total > 0 && (
        <div className="msg-changes">
          <button className="txt-btn" onClick={onViewChanges}>
            查看变更({msg.changes.total} 文件 +{msg.changes.add} −{msg.changes.del})
          </button>
        </div>
      )}
      {/* ★★「这条是从别处发来的」。**只有从别的设备发来的用户消息才有** —— 没有标记就是
          「就在这台机器上敲的」,所以一台电脑自己用的时候,这一行一个像素都不出现。
          ★这一行**不参与复制**(CSS `user-select:none`),也**不进 agent 的上下文**
          (`via` 是 ChatMessage 上的独立字段,喂给模型的那几处只读 `text`,见它的 JSDoc)。 */}
      {isUser && msg.via ? (
        <div className="msg-via" aria-label={`来自 ${msg.via}`}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
            <rect x="6" y="3" width="12" height="18" rx="2.5" />
            <line x1="10.5" y1="18" x2="13.5" y2="18" />
          </svg>
          {msg.via}
        </div>
      ) : null}
      {/* 发出去的附件:图片带缩略图、点开看大图(和输入框里那组格子同一份逻辑);其余仍是文件 chip。
          ★原来一律是灰色文件 chip 且点了没反应 —— 发之前看得见的图,发出去就认不出来了。 */}
      {msg.files?.length ? (
        <div className="msg-files">
          {msg.files.map((f, i) => {
            const isImage = !!thumbs[f.path] || IMAGE_EXT.test(f.name)
            return isImage ? (
              <span className="attach-chip is-image" key={f.path + '::' + i} title={f.name}>
                <span
                  className="attach-view" role="button" tabIndex={0} aria-label={`查看 ${f.name}`}
                  onClick={() => openPreview(f)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPreview(f) } }}
                >
                  {thumbs[f.path]
                    ? <img className="attach-thumb" src={thumbs[f.path]} alt="" />
                    : <span className="attach-ph" aria-hidden="true">{(f.name.split('.').pop() || '').toUpperCase()}</span>}
                </span>
                <span className="attach-name">{f.name}</span> <span className="sz">{fmtSize(f.size)}</span>
              </span>
            ) : (
              <span className="attach-chip" key={f.path + '::' + i} title={f.name}>
                {FILE_ICON}
                <span className="attach-name">{f.name}</span> <span className="sz">{fmtSize(f.size)}</span>
              </span>
            )
          })}
        </div>
      ) : null}
      {preview ? <Lightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} /> : null}
      {/* Hover-reveal meta: a copy button + the output time. Hidden until the message is hovered; not
          shown while the AI reply is still streaming (matches the prototype's `!m.pending`). */}
      {!streaming && (
        <div className="msg-meta">
          <button className={`mm-copy${copied ? ' done' : ''}`} title="复制内容" onClick={copy}>
            {COPY_ICON}
            <span className="mm-lab">{copied ? '已复制' : '复制'}</span>
          </button>
          {msg.ts && <span className="mm-time" title={fmtMsgTimeFull(msg.ts)}>{fmtMsgTime(msg.ts, Date.now())}</span>}
        </div>
      )}
    </div>
  )
}

export const Message = memo(MessageImpl)
