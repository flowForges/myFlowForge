import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useHost } from '../state/useHostKey'
import type { AgentState, ChatSession, ContentSearchHit } from '@shared/types'
import { fmtShortTime } from '@shared/relTime'
import { WS_HUES, wsHue, wsInitials, isEmojiLabel } from '@shared/wsTile'
import { bucketRecent, contentRows, recentRows, searchSidebar, pinnedRows, isPinned, type ContentRow, type RecentRow, type SessionPin } from './sidebarLists'
import { sessionBadge } from './sessionBadge'
import { sessionState, SESSION_STATE_LABEL, type SessionState } from './sessionState'
import { ThinkSpinner } from '../views/chat/Spinners'
import { reorder } from './reorder'
import { WsMenu, type WsMenuItem, type WsMenuSwatches } from './WsMenu'
import { workspaceHasUnread, isSessionUnread } from '@shared/chat/unread'
import { type WsBadge } from './wsBadge'
import './shell.css'

export interface WorkspaceItem {
  id: string
  name: string
  sub: string
  status: AgentState
  badge?: string
  statusBadge?: WsBadge | null
  pinned?: boolean
  live?: boolean          // an agent (chat or run) is executing here → force the dot to the run state
  lastActivity?: string   // relative "last conversation" label, e.g. 5 分钟前 / 昨天 / 6月1日
  imported?: boolean      // workspace was imported from a native tool session
  archived?: boolean
  archivedAt?: number | null
  createdAt?: number
}

export interface WorkspaceGroup {
  key: string
  label: string
  items: WorkspaceItem[]
}

export interface SidebarProps {
  groups: WorkspaceGroup[]
  /** 正在拉这台机器的工作区列表(切主机 / 重连之后)。空列表 + 这个 = 「还没拉到」,不是「没有」。 */
  listLoading?: boolean
  /** 拉不到时的原话。★空列表配一句「没有工作区」是假话 —— 真相是这台机器根本没答上来。 */
  listError?: string
  archivedItems?: WorkspaceItem[]
  activeId: string
  onSelect: (id: string) => void
  onNew: () => void
  onPin?: (id: string, pinned: boolean) => void
  onArchive?: (id: string) => void
  onEdit?: (id: string) => void
  onRename?: (id: string, name: string) => void
  onRestore?: (id: string) => void
  onDelete?: (id: string) => void
  onReveal?: (id: string) => void
  onRemove?: (id: string) => void
  onReorder?: (ids: string[]) => void
  collapsed: boolean
  width?: number
  sessions?: ChatSession[]
  activeSessionId?: string
  onSwitchSession?: (workspaceId: string, sessionId: string) => void
  onCloseSession?: (id: string) => void
  onRenameSession?: (id: string, title: string) => void
  onNewSession?: (workspaceId: string) => void
  // C2: expand state for multi-workspace session lists (C3 will render/toggle)
  expandedIds?: Set<string>
  sessionsByWs?: Record<string, ChatSession[]>
  // Session ids with a turn/run executing right now — lights that session's status dot (not just the
  // workspace pill) so concurrently-running sessions are individually distinguishable.
  runningSessionIds?: Set<string>
  onToggleExpand?: (id: string) => void
  // Sessions that finished while unviewed — drives the unread dot (workspace-level when the session
  // list is collapsed, per-session when expanded).
  unread?: ReadonlySet<string>
  /** 列表样式:tile 彩色首字母方块(默认)/ bar 彩色竖条 / tree 紧凑树 */
  sidebarStyle?: SidebarStyle
  /** 按工作区 / 最近 */
  view?: SidebarView
  onViewChange?: (v: SidebarView) => void
  /** 用户手动挑的颜色(色相),键是工作区 id(路径) */
  workspaceHues?: Record<string, number>
  onSetHue?: (id: string, hue: number | null) => void
  onOpenDir?: () => void
  /** 在等你确认 / 等你输入的会话 id(按工作区分组,和 runningSessionIds 并排)。 */
  gateSessionIds?: { confirm: ReadonlySet<string>; input: ReadonlySet<string>; limit?: ReadonlySet<string> }
  /** 搜索框里有没有字 —— 有字时上层要把所有工作区的会话都拉下来才搜得到 */
  onSearchChange?: (active: boolean) => void
  /**
   * 点工作区 = 直接进去(而不是展开会话)。★只有首页会这么用:那时右边没有会话区,
   * 展开一列会话没有意义,点一下就该进工作区。工作区视图里一律是「展开 / 收起」。
   */
  clickOpensWorkspace?: boolean
  /** 搜对话内容(主进程扫会话文件)。不给就不显示「对话内容」那一段。 */
  searchContent?: (workspacePaths: string[], query: string) => Promise<ContentSearchHit[]>
  /** 点了一条「对话内容」:打开那个会话,并在里面查这个词。 */
  onOpenContentHit?: (workspaceId: string, sessionId: string, query: string) => void
  /** 置顶的会话(新置顶的在前)。显示在侧栏最上方,置顶工作区之上。 */
  pinnedSessions?: readonly SessionPin[]
  onPinSession?: (workspaceId: string, sessionId: string, pinned: boolean) => void
}

export type SidebarStyle = 'tile' | 'bar' | 'tree'
export type SidebarView = 'workspaces' | 'recent'
/** ⌘K 等快捷键派发这个事件,侧栏收到后聚焦搜索框。 */
export const FOCUS_SIDEBAR_SEARCH = 'forge:focus-sidebar-search'

const EMPTY_UNREAD: ReadonlySet<string> = new Set()
/** 额度用完的会话 —— 「最近」/ 置顶那几种行也要画那枚时钟,用上下文递下去,不再加一串参数。 */
const LimitIdsCtx = createContext<ReadonlySet<string> | undefined>(undefined)

const GRIP_ICON = (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
)
const PIN_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><line x1="12" y1="17" x2="12" y2="22" /><path d="M5 17h14l-1.5-3V6a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v8z" /></svg>
)
const CHAT_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z" /></svg>
)
const X_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"><path d="M18 6 6 18M6 6l12 12" /></svg>
)
const FOLDER_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h5l2 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /></svg>
)
/** 展开着的工作区:打开的文件夹 —— 树形样式里它替掉了最左边那一列折叠三角。 */
const FOLDER_OPEN_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h5l2 3h9a1 1 0 0 1 1 1v2H6.5a2 2 0 0 0-1.9 1.4L2 20V6a2 2 0 0 1 2-2z" /><path d="M2 20h16.2a2 2 0 0 0 1.9-1.4L22 12H6.5a2 2 0 0 0-1.9 1.4z" /></svg>
)
const REMOVE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><line x1="8" y1="12" x2="16" y2="12" /></svg>
)
// 在系统文件管理器中打开 —— 文案随平台变化(Windows 没有 Finder)。
const REVEAL_LABEL = /Mac/i.test(navigator.userAgent) ? '在 Finder 中显示'
  : /Win/i.test(navigator.userAgent) ? '在资源管理器中显示'
  : '打开所在文件夹'
const PLUS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
)
const SEARCH_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
)
const CHEV_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="9 6 15 12 9 18" /></svg>
)
const BUBBLE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z" /></svg>
)
const IMPORT_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
)
const ARCHIVE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 8v12H3V8" /><path d="M1 4h22v4H1z" /><path d="M9 12h6" /></svg>
)
const RESTORE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7v6h6" /><path d="M21 17a9 9 0 0 0-15-6.7L3 13" /></svg>
)
const TRASH_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6M9 6V4h6v2" /></svg>
)
const RENAME_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 20h4l10.5-10.5a1.5 1.5 0 0 0-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
)
const EDIT_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg>
)

function avaStClass(status: AgentState): string {
  if (status === 'run') return 'st run'
  if (status === 'ok')  return 'st ok'
  return 'st idle'
}

/** 「🚀 launch-site」→ ['🚀', 'launch-site']:方块样式下 emoji 已经画在方块里,名字里那个就藏起来。 */
function splitLeadingEmoji(name: string): [string, string] | null {
  const m = /^\s*(\p{Extended_Pictographic}(?:\uFE0F)?)\s*(.+)$/u.exec(name)
  return m ? [m[1], m[2]] : null
}

/** 工作区方块 / 竖条 / 最近视图小色块共用:颜色走 --ws-h,明度和饱和度由 CSS 按深浅主题给。 */
function hueStyle(h: number): CSSProperties { return { ['--ws-h' as string]: h } }

function WsTile({ name, hue, status }: { name: string; hue: number; status?: AgentState }) {
  const label = wsInitials(name)
  const emoji = isEmojiLabel(label)
  return (
    <span className={`ws-ava${emoji ? ' emoji' : ''}${!emoji && label.length > 1 ? ' two' : ''}`} style={hueStyle(hue)}>
      {label}
      {status && <i className={avaStClass(status)} />}
    </span>
  )
}

interface GroupSectionProps {
  clickOpensWorkspace?: boolean
  gateSessionIds?: { confirm: ReadonlySet<string>; input: ReadonlySet<string>; limit?: ReadonlySet<string> }
  group: WorkspaceGroup
  activeId: string
  // When true, rows are drag-reorderable (independent of whether the section shows a header).
  draggable?: boolean
  // Hide the collapsible section header — the group renders as a plain flat list.
  hideHeader?: boolean
  onReorder?: (ids: string[]) => void
  onSelect: (id: string) => void
  onPin?: (id: string, pinned: boolean) => void
  onArchive?: (id: string) => void
  onEdit?: (id: string) => void
  onRename?: (id: string, name: string) => void
  onRestore?: (id: string) => void
  onDelete?: (id: string) => void
  onReveal?: (id: string) => void
  onRemove?: (id: string) => void
  sessions?: ChatSession[]
  activeSessionId?: string
  onSwitchSession?: (workspaceId: string, sessionId: string) => void
  onCloseSession?: (id: string) => void
  onRenameSession?: (id: string, title: string) => void
  onNewSession?: (workspaceId: string) => void
  expandedIds?: Set<string>
  sessionsByWs?: Record<string, ChatSession[]>
  runningSessionIds?: Set<string>
  onToggleExpand?: (id: string) => void
  unread?: ReadonlySet<string>
  workspaceHues?: Record<string, number>
  onSetHue?: (id: string, hue: number | null) => void
  pinnedSessions?: readonly SessionPin[]
  onPinSession?: (workspaceId: string, sessionId: string, pinned: boolean) => void
  /** 当前会话已置顶、且是从置顶区点开的:工作区里那一条不再高亮(同一个会话只亮一处,运行状态照常两处都显示)。 */
  pinSelected?: boolean
  onPickInTree?: () => void
  /** 排在这一组工作区**前面**的内容 —— 「置顶」组里就是置顶的会话(会话永远在工作区上面)。 */
  prelude?: React.ReactNode
}

function GroupSection({ clickOpensWorkspace, gateSessionIds, group, activeId, draggable, hideHeader, onReorder, onSelect, onPin, onArchive, onRestore, onDelete, onReveal, onRemove, onEdit, onRename, sessions = [], activeSessionId, onSwitchSession, onCloseSession, onRenameSession, onNewSession, expandedIds, sessionsByWs, runningSessionIds, onToggleExpand, unread = EMPTY_UNREAD, workspaceHues, onSetHue, pinnedSessions, onPinSession, prelude, pinSelected, onPickInTree }: GroupSectionProps) {
  const [open, setOpen] = useState(true)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null)
  const [draftTitle, setDraftTitle] = useState('')
  // Workspace alias rename (inline) + which workspace's ⋯ menu is open (also opened via right-click).
  const [editingWsId, setEditingWsId] = useState<string | null>(null)
  const [draftWsName, setDraftWsName] = useState('')
  const [menuForId, setMenuForId] = useState<string | null>(null)
  // 会话行的右键菜单(置顶 / 重命名 / 关闭)开在哪一条上。
  const [sessMenuFor, setSessMenuFor] = useState<string | null>(null)
  const beginWsRename = (id: string, name: string) => { setMenuForId(null); setEditingWsId(id); setDraftWsName(name) }
  const commitWsRename = (id: string, prev: string) => {
    const next = draftWsName.replace(/\s+/g, ' ').trim()
    setEditingWsId(null)
    if (next && next !== prev) onRename?.(id, next)
  }
  // Drag-reorder state (only used when `draggable`): the row being dragged and the one hovered over.
  const [dragId, setDragId] = useState<string | null>(null)
  const [overId, setOverId] = useState<string | null>(null)
  const dropOn = (targetId: string) => {
    if (dragId && dragId !== targetId) onReorder?.(reorder(group.items.map(i => i.id), dragId, targetId))
    setDragId(null)
    setOverId(null)
  }
  const beginRename = (s: ChatSession) => {
    setEditingSessionId(s.id)
    setDraftTitle(s.title)
  }
  const commitRename = (s: ChatSession) => {
    const next = draftTitle.replace(/\s+/g, ' ').trim()
    setEditingSessionId(null)
    if (next && next !== s.title) onRenameSession?.(s.id, next)
  }

  // 会话行的回调全走这一份**永不变**的 act(内部转给最新的闭包),SessionRow 的 memo 才挡得住。
  const sessLatest = useRef({ onPickInTree, onSwitchSession, onPinSession, onCloseSession, beginRename, commitRename, setDraftTitle, setEditingSessionId, setSessMenuFor })
  sessLatest.current = { onPickInTree, onSwitchSession, onPinSession, onCloseSession, beginRename, commitRename, setDraftTitle, setEditingSessionId, setSessMenuFor }
  const sessAct = useMemo<SessionRowAct>(() => ({
    open: (ws, sid) => { const l = sessLatest.current; l.onPickInTree?.(); l.onSwitchSession?.(ws, sid) },
    beginRename: (s) => sessLatest.current.beginRename(s),
    commitRename: (s) => sessLatest.current.commitRename(s),
    cancelRename: () => sessLatest.current.setEditingSessionId(null),
    draft: (t) => sessLatest.current.setDraftTitle(t),
    menu: (sid) => sessLatest.current.setSessMenuFor(sid),
    pin: (ws, sid, p) => sessLatest.current.onPinSession?.(ws, sid, p),
    close: (sid) => sessLatest.current.onCloseSession?.(sid),
  }), [])

  const collapsed = !hideHeader && !open
  return (
    <div className={`ws-group${collapsed ? ' closed' : ''}${draggable ? ' flat' : ''}`}>
      {!hideHeader && (
        <button className="ws-group-h" onClick={() => setOpen(o => !o)}>
          {/* chevron */}
          <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
            <polyline points="6 9 12 15 18 9" />
          </svg>
          {group.label}
        </button>
      )}
      <div className="ws-list">
        {prelude}
        {group.items.map(item => {
          const isOn = item.id === activeId
          // An executing agent (chat or run) forces the run indicator on even when the persisted
          // workspace status lags behind ('idle'). Grouping still uses the raw status.
          const dotStatus: AgentState = item.live ? 'run' : item.status
          // Idle workspaces show NO marker at all; running ones get an animated left rail + 运行中
          // pill (the gray status dot is gone, per prototype).
          const running = dotStatus === 'run' && !item.archived
          return (
            <div key={item.id} className={`ws-row${expandedIds?.has(item.id) ? ' open' : ''}`}>
              <button
                className={`ws-item${isOn ? ' on' : ''}${item.archived ? ' archived' : ''}${running ? ' is-running' : ''}${expandedIds?.has(item.id) ? ' expanded' : ''}${draggable && dragId === item.id ? ' dragging' : ''}${draggable && overId === item.id && dragId !== item.id ? ' drag-over' : ''}`}
                /**
                 * ★点工作区 = 只展开 / 收起它的会话,**不切换当前会话**(照 codex 的做法)。
                 *  以前点一下会顺手打开其中一个会话:那要拉历史、重建上下文,点着像卡住 ——
                 *  而用户这一下往往只是想看看里面有哪些会话。真正要打开哪个,点那一条。
                 * ★没有会话的工作区点了要有反应:那就直接进去(否则点了什么都不发生)。
                 *  ★★「还没拉到」和「真的一个都没有」必须分开:`undefined` = 列表还在路上,这时候要
                 *   照常展开(等会话到了自己会出现);只有**确实拿到了一个空列表**才走「直接进去」。
                 *   混在一起的后果是:开机头一下点工作区什么都不展开(列表恰好还没回来)。 */
                onClick={() => {
                  const loaded = sessionsByWs?.[item.id]
                  if (clickOpensWorkspace || (loaded && loaded.length === 0)) { onSelect(item.id); return }
                  onToggleExpand?.(item.id)
                }}
                title={item.sub ? `${item.name} · ${item.sub}` : item.name}
                onContextMenu={e => { e.preventDefault(); setMenuForId(item.id) }}
                draggable={draggable || undefined}
                onDragStart={draggable ? e => { setDragId(item.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.id) } : undefined}
                onDragOver={draggable ? e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (overId !== item.id) setOverId(item.id) } : undefined}
                onDrop={draggable ? e => { e.preventDefault(); dropOn(item.id) } : undefined}
                onDragEnd={draggable ? () => { setDragId(null); setOverId(null) } : undefined}
              >
                <span className={`ws-grip${draggable ? '' : ' inert'}`} aria-hidden="true">{GRIP_ICON}</span>
                {/* 三种列表样式共用一份结构,由 .sidebar[data-sb-style] 决定显示哪些:
                    tile = 彩色首字母方块(窄轨里也是它);bar = 彩色竖条;tree = 文件夹(开/合就是折叠状态)。 */}
                <span className="ws-chev" aria-hidden="true">{CHEV_ICON}</span>
                {/* 文件夹图标 = 展开 / 收起这一个(不影响选中,也不影响别的工作区)。 */}
                <span
                  className="ws-folder" role="button" tabIndex={-1}
                  title={expandedIds?.has(item.id) ? '收起会话' : '展开会话'}
                  style={hueStyle(wsHue(item.name, workspaceHues?.[item.id]))}
                  onClick={e => { e.stopPropagation(); onToggleExpand?.(item.id) }}
                >
                  {expandedIds?.has(item.id) ? FOLDER_OPEN_ICON : FOLDER_ICON}
                </span>
                <span className="ws-bar" aria-hidden="true" style={hueStyle(wsHue(item.name, workspaceHues?.[item.id]))} />
                <WsTile name={item.name} hue={wsHue(item.name, workspaceHues?.[item.id])} status={dotStatus} />
                {/* meta */}
                <span className="ws-meta">
                  <span className="ws-name">
                    {editingWsId === item.id ? (
                      <input
                        className="ws-name-edit"
                        value={draftWsName}
                        autoFocus
                        onClick={e => e.stopPropagation()}
                        onChange={e => setDraftWsName(e.target.value)}
                        onBlur={() => commitWsRename(item.id, item.name)}
                        onKeyDown={e => {
                          if (e.key === 'Enter') { e.preventDefault(); commitWsRename(item.id, item.name) }
                          if (e.key === 'Escape') { e.preventDefault(); setEditingWsId(null) }
                        }}
                      />
                    ) : (
                      <span className="ws-name-txt" onDoubleClick={e => { e.stopPropagation(); if (!item.archived && onRename) beginWsRename(item.id, item.name) }}>
                        {(() => { const sp = splitLeadingEmoji(item.name); return sp ? <><span className="ws-name-emoji">{sp[0]}</span>{sp[1]}</> : item.name })()}
                      </span>
                    )}
                    {item.imported && <span className="ws-imp-ico" title="本机导入的工作区">{IMPORT_ICON}</span>}
                    {/* unread dot at the workspace level, only while its session list is collapsed */}
                    {!expandedIds?.has(item.id) && workspaceHasUnread(unread, item.id) && <span className="ws-unread" title="有已完成待查看的会话" aria-label="未读" />}
                  </span>
                  <span className="ws-sub">{item.sub}</span>
                </span>
                <span className="ws-aside">
                  {/* 日期已下放到会话维度(见下方 ws-sess-time),工作区行不再显示时间,列表更干净。 */}
                  {isOn && item.badge && <span className="ws-badge">{item.badge}</span>}
                  {/* 会话计数角标已去掉(用户:「每个工作区有几个会话,这个数字没有必要显示」)——
                      展开就能看见有哪些会话,数字只是噪音。 */}
                  {/* 状态徽章放在右侧这一栏,而不是挤在工作区名字后面 —— 名字是可收缩的(min-width:0 +
                      省略号),而徽章 flex:0 0 auto 不让步,于是「for-new-0731」被压成「f…」,一整列工作区
                      名全看不清。挪到这里后名字能吃满整行宽度。
                      有徽章时占掉会话计数角标的位置(它俩都是 ~40–70px 的右侧小件,同时出现既拥挤又冗余
                      ——「正在执行」比「有几个会话」重要得多)。 */}
                  {item.statusBadge ? (
                    <span className={`ws-status-badge ${item.statusBadge.kind}`}>
                      {item.statusBadge.kind === 'run' ? '执行中'
                        : item.statusBadge.kind === 'confirm' ? '待确认'
                        : '待输入'}
                      {item.statusBadge.count > 1 ? ` ×${item.statusBadge.count}` : ''}
                    </span>
                  ) : null}
                </span>
                <span className="ws-actions">
                  {(() => {
                    // 收进「更多操作」下拉,替代原来一排容易误点的图标(图标+文字);归档/移除的确认弹层由上层负责。
                    // 也可对工作区行右键呼出本菜单。
                    const menu: WsMenuItem[] = []
                    // 置顶收进菜单(行内只保留 ⋯ 与 + 两个按钮,减少误点)。
                    if (!item.archived && onPin) menu.push({ key: 'pin', label: item.pinned ? '取消置顶' : '置顶', icon: PIN_ICON, onClick: () => onPin(item.id, !item.pinned) })
                    if (!item.archived && onRename) menu.push({ key: 'rename', label: '重命名', icon: RENAME_ICON, onClick: () => beginWsRename(item.id, item.name) })
                    if (!item.archived && onEdit) menu.push({ key: 'edit', label: '编辑工作区', icon: EDIT_ICON, onClick: () => onEdit(item.id) })
                    if (onReveal) menu.push({ key: 'reveal', label: REVEAL_LABEL, icon: FOLDER_ICON, onClick: () => onReveal(item.id) })
                    if (!item.archived && onArchive) menu.push({ key: 'archive', label: '归档工作区', icon: ARCHIVE_ICON, onClick: () => onArchive(item.id) })
                    if (item.archived && onRestore) menu.push({ key: 'restore', label: '恢复工作区', icon: RESTORE_ICON, onClick: () => onRestore(item.id) })
                    if (!item.archived && onRemove) menu.push({ key: 'remove', label: '从列表移除(保留文件)', icon: REMOVE_ICON, onClick: () => onRemove(item.id) })
                    if (onDelete) menu.push({ key: 'delete', label: '永久删除(连同文件)', icon: TRASH_ICON, danger: true, onClick: () => onDelete(item.id) })
                    const swatches: WsMenuSwatches | undefined = !item.archived && onSetHue ? {
                      hues: WS_HUES,
                      current: workspaceHues?.[item.id] ?? null,
                      shown: wsHue(item.name, workspaceHues?.[item.id]),
                      onPick: (h) => onSetHue(item.id, h),
                    } : undefined
                    return menu.length ? <WsMenu items={menu} swatches={swatches} open={menuForId === item.id} onOpenChange={o => setMenuForId(o ? item.id : null)} /> : null
                  })()}
                </span>
                {!item.archived && onNewSession && (
                  <span
                    className="ws-newsess"
                    role="button"
                    title="新建会话"
                    aria-label="新建会话"
                    onClick={e => { e.stopPropagation(); onNewSession(item.id) }}
                  >
                    {PLUS_ICON}
                  </span>
                )}
              </button>
              {expandedIds?.has(item.id) && (sessionsByWs?.[item.id]?.length ?? 0) > 0 && (
                <div className="ws-sess-list">
                  {(() => {
                    const itemSessions = sessionsByWs![item.id]
                    const multi = itemSessions.length > 1
                    const now = Date.now()
                    // ★每一行都是 memo 过的 SessionRow,这里只递原始值 + 一份稳定的 act:
                    //  App 任何一次重渲(流式事件、计时器、设置回写…)都会走到这儿,几百行会话
                    //  若每次都整行重画,点一下工作区 / 会话就要等上百毫秒。
                    return itemSessions.map(s => {
                      const pinned = isPinned(pinnedSessions, item.id, s.id)
                      const running = !!runningSessionIds?.has(s.id)
                      const editing = editingSessionId === s.id
                      return (
                        <SessionRow
                          key={s.id}
                          wsId={item.id}
                          s={s}
                          on={s.id === activeSessionId && !(pinSelected && pinned)}
                          running={running}
                          unread={!running && isSessionUnread(unread, item.id, s.id)}
                          state={sessionState(s.id, runningSessionIds, gateSessionIds?.confirm, gateSessionIds?.input, gateSessionIds?.limit)}
                          timeLabel={fmtShortTime(s.lastMessageAt ?? s.createdAt, now)}
                          multi={multi}
                          editing={editing}
                          draftTitle={editing ? draftTitle : ''}
                          menuOpen={sessMenuFor === s.id}
                          pinned={pinned}
                          canPin={!!onPinSession}
                          canRename={!!onRenameSession}
                          canClose={!!onCloseSession}
                          act={sessAct}
                        />
                      )
                    })
                  })()}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

interface SessionRowAct {
  open: (wsId: string, sid: string) => void
  beginRename: (s: ChatSession) => void
  commitRename: (s: ChatSession) => void
  cancelRename: () => void
  draft: (title: string) => void
  menu: (sid: string | null) => void
  pin: (wsId: string, sid: string, pinned: boolean) => void
  close: (sid: string) => void
}

interface SessionRowProps {
  wsId: string
  s: ChatSession
  on: boolean
  running: boolean
  unread: boolean
  state: SessionState | null
  timeLabel: string
  multi: boolean
  editing: boolean
  draftTitle: string
  menuOpen: boolean
  pinned: boolean
  canPin: boolean
  canRename: boolean
  canClose: boolean
  act: SessionRowAct
}

/**
 * ★会话对象每次广播 / IPC 返回都是**新的**(主进程整份重发),按引用比 memo 永远失效 ——
 *  这里只比这一行真正画出来的那几个字段。
 */
function sameSessionRow(a: SessionRowProps, b: SessionRowProps): boolean {
  for (const k of Object.keys(a) as (keyof SessionRowProps)[]) {
    if (k !== 's' && a[k] !== b[k]) return false
  }
  const x = a.s, y = b.s
  return x === y || (x.id === y.id && x.title === y.title && x.mode === y.mode && x.readonly === y.readonly
    && !!x.external === !!y.external && x.continuedFrom === y.continuedFrom)
}

/** 「按工作区」视图里的一条会话。 */
const SessionRow = memo(function SessionRow({ wsId, s, on, running, unread, state, timeLabel, multi, editing, draftTitle, menuOpen, pinned, canPin, canRename, canClose, act }: SessionRowProps) {
  const b = sessionBadge(s)
  return (
    <button
      className={`ws-sess${on ? ' on' : ''}${running ? ' is-running' : ''}`}
      title={s.title}
      onClick={() => act.open(wsId, s.id)}
      onDoubleClick={e => { e.stopPropagation(); act.beginRename(s) }}
      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); act.menu(s.id) }}
    >
      {menuOpen && (
        <SessionMenu
          pinned={pinned}
          onPin={canPin ? p => act.pin(wsId, s.id, p) : undefined}
          onRename={canRename ? () => act.beginRename(s) : undefined}
          onClose={multi && canClose ? () => act.close(s.id) : undefined}
          onOpenChange={o => { if (!o) act.menu(null) }}
        />
      )}
      {/* 未读复用这颗本来就有的会话圆点(让它亮起来),不再在行尾另加一颗 —— 一行里两颗
          圆点既冗余又把时间挤到中间。运行中优先于未读:正在跑的那颗要保持脉冲。 */}
      <span className={'sd ' + s.mode + (running ? ' run' : unread ? ' unread' : '')} />
      <span className="ws-sess-ico" aria-hidden="true">{BUBBLE_ICON}</span>
      {editing ? (
        <input
          className="ws-sess-edit"
          value={draftTitle}
          autoFocus
          onClick={e => e.stopPropagation()}
          onChange={e => act.draft(e.target.value)}
          onBlur={() => act.commitRename(s)}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); act.commitRename(s) }
            if (e.key === 'Escape') { e.preventDefault(); act.cancelRename() }
          }}
        />
      ) : (
        <span className="ws-sess-name">{s.title}</span>
      )}
      {/* #2: accent(focus) 与 run(running) 在所有主题里几乎同色,单靠底色/左条分不清「当前查看」与
          「正在跑 agent」。用正交通道:焦点=实心左条(CSS),运行=脉冲点 + 这个「运行中」标签(动效+文字)。 */}
      {/* 有状态时,时间那一格换成一枚图标(运行中 / 等你确认 / 等你输入);平时是时间。 */}
      {!editing && (state
        ? <SessionStateIcon state={state} />
        : <span className="ws-sess-time" title="最后对话时间">{timeLabel}</span>)}
      {b.kind !== 'new' ? <span className={`ws-sess-badge ${b.kind}`}>{b.label}</span> : null}
      {multi && (
        <span
          className="ws-sess-x"
          title="关闭会话"
          onClick={e => { e.stopPropagation(); act.close(s.id) }}
        >
          {X_ICON}
        </span>
      )}
    </button>
  )
}, sameSessionRow)

interface ArchiveDockProps {
  items: WorkspaceItem[]
  activeId: string
  onSelect: (id: string) => void
  onRestore?: (id: string) => void
  onDelete?: (id: string) => void
}

// Collapsible dock at the sidebar bottom. Idle by default — a faint icon + count that the user
// hovers/clicks to reveal the archived workspace list (keeps archives out of the way).
function ArchiveDock({ items, activeId, onSelect, onRestore, onDelete }: ArchiveDockProps) {
  const [open, setOpen] = useState(false)
  if (!items.length) return null
  return (
    <div className={`ws-archive-dock${open ? ' open' : ''}`}>
      <div className="ws-archive-tray">
        <button
          className="ws-archive-toggle"
          aria-label={`查看归档工作区（${items.length}）`}
          title={`归档工作区 · ${items.length}`}
          aria-expanded={open}
          onClick={() => setOpen(o => !o)}
        >
          {/* 仅一个居中的归档图标 —— 文字与数量按需求隐去,数量仍在 title 里可 hover 查看。 */}
          <span className="archive-icon">{ARCHIVE_ICON}</span>
        </button>
        <div className="ws-archive-list">
          {open && items.map(item => (
            <button
              key={item.id}
              className={`ws-item archived${item.id === activeId ? ' on' : ''}`}
              onClick={() => onSelect(item.id)}
            >
              <span className="ws-meta">
                <span className="ws-name">
                  <span className="ws-name-txt">{item.name}</span>
                  {item.imported && <span className="ws-imp-ico" title="本机导入的工作区">{IMPORT_ICON}</span>}
                </span>
                <span className="ws-sub">{item.sub}</span>
              </span>
              <span className="ws-actions">
                {onRestore && (
                  <span className="ws-act" role="button" title="恢复工作区" onClick={e => { e.stopPropagation(); onRestore(item.id) }}>
                    {RESTORE_ICON}
                  </span>
                )}
                {onDelete && (
                  <span className="ws-act danger" role="button" title="永久删除" onClick={e => { e.stopPropagation(); onDelete(item.id) }}>
                    {TRASH_ICON}
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

interface RecentListProps {
  rows: RecentRow[]
  /** 不分组时(搜索结果)传 false */
  grouped: boolean
  activeId: string
  activeSessionId?: string
  runningSessionIds?: Set<string>
  unread: ReadonlySet<string>
  workspaceHues?: Record<string, number>
  onSwitchSession?: (workspaceId: string, sessionId: string) => void
}

/**
 * 「最近」/ 置顶 / 搜索结果里的一条会话。★跟着列表样式走(和「按工作区」同一套):
 *  方块 = 左边工作区色块;竖条 = 左边一条工作区色;紧凑树 = 一行(工作区名缩到右边)。具体由 CSS 按
 *  .sidebar[data-sb-style] 决定,结构只有这一份。
 * ★运行中那枚图标单独一列、上下居中,比原来塞在时间那格里大一号,颜色跟主题强调色走。
 */
function RecentRowButton({ r, now, activeId, activeSessionId, runningSessionIds, unread, workspaceHues, onSwitchSession, className = '', onContextMenu, lead, tail, children }: {
  r: RecentRow; now: number; activeId: string; activeSessionId?: string; runningSessionIds?: Set<string>; unread: ReadonlySet<string>
  workspaceHues?: Record<string, number>; onSwitchSession?: (workspaceId: string, sessionId: string) => void
  className?: string; onContextMenu?: (e: React.MouseEvent) => void; lead?: React.ReactNode; tail?: React.ReactNode; children?: React.ReactNode
}) {
  const running = runningSessionIds?.has(r.session.id)
  const limited = !running && !!useContext(LimitIdsCtx)?.has(r.session.id)
  const isUnread = !running && isSessionUnread(unread, r.wsId, r.session.id)
  const on = r.wsId === activeId && r.session.id === activeSessionId
  const hue = wsHue(r.wsName, workspaceHues?.[r.wsId])
  return (
    <button className={`sb-recent sb-rr${on ? ' on' : ''}${running ? ' is-running' : ''}${className ? ' ' + className : ''}`} title={`${r.session.title} · ${r.wsName}`}
      style={hueStyle(hue)} onClick={() => onSwitchSession?.(r.wsId, r.session.id)} onContextMenu={onContextMenu}>
      {children}
      <WsTile name={r.wsName} hue={hue} />
      <span className="sb-recent-body">
        <span className="sb-recent-l1">
          {lead ?? <span className="sb-rr-dot" aria-hidden="true" />}
          <span className="sb-recent-title">{r.session.title}</span>
          {!running && !limited && <span className="sb-recent-time sb-rr-time1">{fmtShortTime(r.at, now)}</span>}
          {isUnread && <span className="sb-recent-unread" aria-label="未读" />}
          {tail}
        </span>
        <span className="sb-recent-l2">
          <span className="sb-recent-ws"><i />{r.wsName}</span>
          {!running && !limited && <span className="sb-recent-time">{fmtShortTime(r.at, now)}</span>}
        </span>
      </span>
      {running && <SessionStateIcon state="run" />}
      {limited && <SessionStateIcon state="limit" />}
    </button>
  )
}

type RecentRowProps = Parameters<typeof RecentRowButton>[0]
/**
 * 「最近」列表专用的 memo 版:比的是这一行**画出来的结果**(选中 / 运行 / 未读 / 色相 / 时间文字 / 标题),
 * 不比 Set、行对象这些每次重渲都换新的引用。★只给不带 children / tail / lead / onContextMenu 的行用。
 */
function sameRecentRow(a: RecentRowProps, b: RecentRowProps): boolean {
  const x = a.r, y = b.r, id = y.session.id
  return a.onSwitchSession === b.onSwitchSession && a.className === b.className
    && !a.children && !b.children && !a.tail && !b.tail && !a.lead && !b.lead && !a.onContextMenu && !b.onContextMenu
    && x.wsId === y.wsId && x.wsName === y.wsName && x.session.id === id && x.session.title === y.session.title
    && (x.wsId === a.activeId && x.session.id === a.activeSessionId) === (y.wsId === b.activeId && id === b.activeSessionId)
    && !!a.runningSessionIds?.has(x.session.id) === !!b.runningSessionIds?.has(id)
    && isSessionUnread(a.unread, x.wsId, x.session.id) === isSessionUnread(b.unread, y.wsId, id)
    && wsHue(x.wsName, a.workspaceHues?.[x.wsId]) === wsHue(y.wsName, b.workspaceHues?.[y.wsId])
    && (x.at === y.at && a.now === b.now || fmtShortTime(x.at, a.now) === fmtShortTime(y.at, b.now))
}
const RecentRowMemo = memo(RecentRowButton, sameRecentRow)

/** 「最近」视图和搜索结果里的会话:两行,第二行是所属工作区(彩色小方块 + 名字)和时间。 */
function RecentList({ rows, grouped, activeId, activeSessionId, runningSessionIds, unread, workspaceHues, onSwitchSession: onSwitchProp }: RecentListProps) {
  const now = Date.now()
  const buckets = grouped ? bucketRecent(rows, now) : [{ label: '', rows }]
  // 上层每次递来的都是新闭包;包成一个不变的转发,行的 memo 才挡得住。
  const switchRef = useRef(onSwitchProp)
  switchRef.current = onSwitchProp
  const onSwitchSession = useMemo(() => (w: string, sid: string) => switchRef.current?.(w, sid), [])
  return (
    <>
      {buckets.map(b => (
        <div key={b.label || 'all'} className="sb-recent-group">
          {b.label && <div className="sb-sec">{b.label}</div>}
          {b.rows.map(r => (
            <RecentRowMemo key={`${r.wsId}::${r.session.id}`} r={r} now={now} activeId={activeId} activeSessionId={activeSessionId}
              runningSessionIds={runningSessionIds} unread={unread} workspaceHues={workspaceHues} onSwitchSession={onSwitchSession} />
          ))}
        </div>
      ))}
    </>
  )
}

const CONTENT_PAGE = 20
const CONTENT_DEBOUNCE_MS = 300

/**
 * 搜索框停手 0.3 秒、且至少 2 个字才去搜对话内容 —— 每敲一个字都扫一遍会话文件没有意义。
 * ★只认最后一次的结果:慢的旧请求晚回来不能盖掉新的。
 */
function useContentSearch(query: string, wsIds: string[], search: SidebarProps['searchContent']): { hits: ContentSearchHit[] | null; pending: boolean } {
  const q = query.trim()
  const key = wsIds.join('\n')
  const [state, setState] = useState<{ q: string; hits: ContentSearchHit[] | null }>({ q: '', hits: null })
  useEffect(() => {
    if (!search || q.length < 2) { setState({ q, hits: null }); return }
    let alive = true
    const t = setTimeout(() => {
      search(key ? key.split('\n') : [], q).then(
        hits => { if (alive) setState({ q, hits }) },
        () => { if (alive) setState({ q, hits: [] }) },
      )
    }, CONTENT_DEBOUNCE_MS)
    return () => { alive = false; clearTimeout(t) }
  }, [q, key, search])
  const fresh = state.q === q
  return { hits: fresh ? state.hits : null, pending: !!search && q.length >= 2 && !fresh }
}

/** 「对话内容」结果:标题 + 几处,命中的那一句(你 / AI),所属工作区和时间。 */
function ContentList({ rows, activeId, activeSessionId, workspaceHues, onOpen }: {
  rows: ContentRow[]; activeId: string; activeSessionId?: string; workspaceHues?: Record<string, number>; onOpen: (r: ContentRow) => void
}) {
  const now = Date.now()
  return (
    <>
      {rows.map(r => {
        const on = r.wsId === activeId && r.session.id === activeSessionId
        return (
          <button key={`${r.wsId}::${r.session.id}`} className={`sb-recent sb-hit${on ? ' on' : ''}`} title={r.session.title} onClick={() => onOpen(r)}>
            <span className="sb-recent-l1">
              <span className="sb-recent-title">{r.session.title}</span>
              <span className="sb-hit-n">{r.hit.count} 处</span>
            </span>
            <span className="sb-hit-snip">
              <span className={`sb-hit-who ${r.hit.who}`}>{r.hit.who === 'user' ? '你' : 'AI'}</span>
              {r.hit.pre}<mark>{r.hit.match}</mark>{r.hit.post}
            </span>
            <span className="sb-recent-l2">
              <span className="sb-recent-ws"><i style={hueStyle(wsHue(r.wsName, workspaceHues?.[r.wsId]))} />{r.wsName}</span>
              <span className="sb-recent-time">{fmtShortTime(r.hit.mtime, now)}</span>
            </span>
          </button>
        )
      })}
    </>
  )
}

/**
 * 会话行尾那枚状态图标(替掉原来的「运行中」文字)。
 * ★运行中直接用对话区里「主代理思考中」那张图 —— 同一件事在两处就该是同一个图形。
 * ★待确认 / 待输入各一个静止图标,不跟着转:只有「真的在跑」才动,动的东西才有意义。
 */
const GATE_ICONS: Record<Exclude<SessionState, 'run'>, React.ReactNode> = {
  confirm: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1"><path d="M9.2 9a2.9 2.9 0 1 1 3.9 2.7c-.7.3-1.1 1-1.1 1.8v.5" /><circle cx="12" cy="17.6" r="1.1" fill="currentColor" stroke="none" /></svg>
  ),
  input: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 7h16M4 12h10M4 17h7" /></svg>
  ),
  limit: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v4.8l3 1.8" /></svg>
  ),
}
function SessionStateIcon({ state }: { state: SessionState }) {
  return (
    <span className={`ws-sess-state ${state}`} title={SESSION_STATE_LABEL[state]} aria-label={SESSION_STATE_LABEL[state]} role="img">
      {state === 'run' ? <ThinkSpinner size={16} /> : GATE_ICONS[state]}
    </span>
  )
}

/**
 * 会话行的右键菜单。★不在行里常驻一颗 ⋯:会话行很窄,已经挤着时间 / 状态 / 关闭三样。
 *  触发点藏起来(display:none),弹层由 WsMenu 退回到整行去锚。
 */
function SessionMenu({ pinned, onPin, onRename, onClose, onOpenChange }: {
  pinned: boolean; onPin?: (pinned: boolean) => void; onRename?: () => void; onClose?: () => void; onOpenChange: (o: boolean) => void
}) {
  const items: WsMenuItem[] = []
  if (onPin) items.push({ key: 'pin', label: pinned ? '取消置顶' : '置顶会话', icon: PIN_ICON, onClick: () => onPin(!pinned) })
  if (onRename) items.push({ key: 'rename', label: '重命名', icon: RENAME_ICON, onClick: onRename })
  if (onClose) items.push({ key: 'close', label: '关闭会话', icon: X_ICON, onClick: onClose })
  if (!items.length) return null
  return <span className="ws-sess-menu" onClick={e => e.stopPropagation()}><WsMenu items={items} open onOpenChange={onOpenChange} /></span>
}

/** 侧栏最上方的「置顶会话」:两行(标题 / 所属工作区 + 时间),和「最近」视图同一种行。 */
function PinnedList({ header = true, selectHere = true, onPick, rows, activeId, activeSessionId, runningSessionIds, unread, workspaceHues, onSwitchSession, onPinSession }: {
  header?: boolean
  /** 当前会话是从这里点开的 → 选中高亮在这里(而不是工作区里那一条)。 */
  selectHere?: boolean
  onPick?: () => void
  rows: RecentRow[]; activeId: string; activeSessionId?: string; runningSessionIds?: Set<string>; unread: ReadonlySet<string>
  workspaceHues?: Record<string, number>; onSwitchSession?: (workspaceId: string, sessionId: string) => void
  onPinSession?: (workspaceId: string, sessionId: string, pinned: boolean) => void
}) {
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const now = Date.now()
  if (!rows.length) return null
  return (
    <div className="sb-pinned">
      {header && <div className="sb-sec">置顶</div>}
      {rows.map(r => {
        const key = `${r.wsId}::${r.session.id}`
        return (
          <RecentRowButton key={key} r={r} now={now} className="sb-pin-row" activeId={activeId} activeSessionId={selectHere ? activeSessionId : undefined}
            runningSessionIds={runningSessionIds} unread={unread} workspaceHues={workspaceHues}
            onSwitchSession={(w, sid) => { onPick?.(); onSwitchSession?.(w, sid) }}
            onContextMenu={e => { e.preventDefault(); setMenuFor(key) }}
            tail={onPinSession && (
              <span className="sb-pin-x" role="button" title="取消置顶" aria-label="取消置顶"
                onClick={e => { e.stopPropagation(); onPinSession(r.wsId, r.session.id, false) }}>{X_ICON}</span>
            )}>
            {menuFor === key && (
              <SessionMenu pinned onPin={onPinSession ? p => onPinSession(r.wsId, r.session.id, p) : undefined}
                onOpenChange={o => { if (!o) setMenuFor(null) }} />
            )}
          </RecentRowButton>
        )
      })}
    </div>
  )
}

/** 「+」右键 / 长按出来的小菜单:新建工作区 / 打开本地目录。 */
function NewMenu({ onNew, onOpenDir, onClose }: { onNew: () => void; onOpenDir?: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey) }
  }, [onClose])
  return (
    <div ref={ref} className="sb-new-menu ws-menu-pop" role="menu">
      <span className="ws-menu-item" role="menuitem" tabIndex={0} onClick={() => { onClose(); onNew() }}><span className="wm-ico">{PLUS_ICON}</span>新建工作区</span>
      {onOpenDir && <span className="ws-menu-item" role="menuitem" tabIndex={0} onClick={() => { onClose(); onOpenDir() }}><span className="wm-ico">{FOLDER_ICON}</span>打开本地目录</span>}
    </div>
  )
}

export function Sidebar({ groups, listLoading, listError, archivedItems = [], activeId, onSelect, onNew, onPin, onArchive, onEdit, onRename, onRestore, onDelete, onReveal, onRemove, onReorder, collapsed, width, sessions, activeSessionId, onSwitchSession, onCloseSession, onRenameSession, onNewSession, expandedIds, sessionsByWs, runningSessionIds, onToggleExpand, unread, sidebarStyle: sbStyleProp = 'tile', view = 'workspaces', onViewChange, workspaceHues, onSetHue, onOpenDir, onSearchChange, searchContent, onOpenContentHit, clickOpensWorkspace, gateSessionIds, pinnedSessions, onPinSession }: SidebarProps) {
  const [query, setQuery] = useState('')
  const [newMenu, setNewMenu] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)
  const searching = query.trim().length > 0
  useEffect(() => { onSearchChange?.(searching) }, [searching]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const focus = () => { searchRef.current?.focus(); searchRef.current?.select() }
    window.addEventListener(FOCUS_SIDEBAR_SEARCH, focus)
    return () => window.removeEventListener(FOCUS_SIDEBAR_SEARCH, focus)
  }, [])
  const allWsRaw = groups.flatMap(g => g.items).filter(i => !i.archived).map(i => ({ id: i.id, name: i.name }))
  // ★按内容稳住引用:groups 每次重渲都是新数组,下面「最近」那一大串排序 / 分桶靠它做 memo 依赖。
  const allWsKey = allWsRaw.map(w => `${w.id}\u0000${w.name}`).join('\u0001')
  const allWs = useMemo(() => allWsRaw, [allWsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const recent = useMemo(() => (view === 'recent' && !collapsed ? recentRows(allWs, sessionsByWs) : []), [view, collapsed, allWs, sessionsByWs])
  const results = searching ? searchSidebar(query, allWs, sessionsByWs) : null
  const content = useContentSearch(query, allWs.map(w => w.id), searchContent)
  const [contentShown, setContentShown] = useState(CONTENT_PAGE)
  useEffect(() => { setContentShown(CONTENT_PAGE) }, [query])
  const cRows = content.hits ? contentRows(content.hits, allWs, sessionsByWs) : []
  const pins = pinnedRows(pinnedSessions, allWs, sessionsByWs)
  /**
   * 置顶的会话在左侧出现两处。选中只亮**一处**:从哪儿点开就亮哪儿;从别处(首页、搜索、快捷键)打开的
   * 默认亮置顶那一条 —— 它在最上面,最先被看到。
   */
  const [pickedInTree, setPickedInTree] = useState(false)
  const activePinned = isPinned(pinnedSessions, activeId, activeSessionId ?? '')
  const pinSelected = activePinned && !pickedInTree
  const pinnedProps = { selectHere: pinSelected, onPick: () => setPickedInTree(false), rows: pins, activeId, activeSessionId, runningSessionIds, unread: unread ?? EMPTY_UNREAD, workspaceHues, onSwitchSession, onPinSession }
  /**
   * 「按工作区」视图:只有**一个**「置顶」组 —— 置顶的会话在上、置顶的工作区在下。
   * ★置顶的会话就是它工作区里的那个会话,只是左侧多出现一处:状态、选中、未读两处同步(同一份数据)。
   * 没有置顶工作区、只有置顶会话时,也要有这个「置顶」组。
   */
  const pinnedPrelude = !collapsed && pins.length > 0 ? <PinnedList header={false} {...pinnedProps} /> : null
  const wsGroups: WorkspaceGroup[] = pinnedPrelude && !groups.some(g => g.key === 'pinned')
    ? [{ key: 'pinned', label: '置顶', items: [] }, ...groups]
    : groups
  const pinnedBlock = !collapsed && (
    <PinnedList {...pinnedProps} />
  )
  const { key: hostKey, label: hostLabel } = useHost()
  const sbStyleAttr = sbStyleProp
  const sidebarStyle = (!collapsed && width !== undefined)
    ? { flex: `0 0 ${width}px`, width }
    : undefined
  return (
    <LimitIdsCtx.Provider value={gateSessionIds?.limit}>
    <aside className="sidebar" style={sidebarStyle} data-sb-style={sbStyleAttr}>
      {/* Header */}
      <div className="sb-head">
        {/* ★这一列工作区/会话属于哪台机器。连着远程时,内容可能和本机长得一模一样
            (自测时甚至就是同一台机器),没有这个标签就完全分不清自己在跟谁说话。 */}
        {hostKey !== 'local' && <span className="sb-host-tag" title={`这些工作区来自「${hostLabel}」`}>{hostLabel}</span>}
        {/* 窄轨里只剩这一颗;展开时由下面工具行里的大号「+」代替 */}
        {collapsed && (
          <button className="sb-new" onClick={onNew} title="新建工作区" aria-label="新建工作区">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        )}
      </div>
      <div className="sb-tools">
        <label className="sb-search">
          {SEARCH_ICON}
          <input
            ref={searchRef}
            value={query}
            placeholder="搜索会话、工作区"
            aria-label="搜索会话、工作区"
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setQuery(''); searchRef.current?.blur() } }}
          />
          {searching
            ? <button className="sb-search-x" aria-label="清空搜索" onClick={() => { setQuery(''); searchRef.current?.focus() }}>{X_ICON}</button>
            : <kbd className="sb-kbd">{/Mac/i.test(navigator.userAgent) ? '⌘K' : 'Ctrl K'}</kbd>}
        </label>
        <span className="sb-new-wrap">
          <button
            className="sb-new-big"
            onClick={onNew}
            onContextMenu={e => { e.preventDefault(); setNewMenu(true) }}
            title="新建工作区"
            aria-label="新建工作区"
          >{PLUS_ICON}</button>
          {newMenu && <NewMenu onNew={onNew} onOpenDir={onOpenDir} onClose={() => setNewMenu(false)} />}
        </span>
      </div>
      {!searching && (
        <div className="sb-tabs" role="tablist">
          <button role="tab" aria-selected={view === 'recent'} className={view === 'recent' ? 'on' : undefined} onClick={() => onViewChange?.('recent')}>最近</button>
          <button role="tab" aria-selected={view === 'workspaces'} className={view === 'workspaces' ? 'on' : undefined} onClick={() => onViewChange?.('workspaces')}>按工作区</button>
        </div>
      )}

      {/* Scrollable workspace list */}
      <div className="sb-scroll">
        {/* ★★「这台机器还没答上来」和「这台机器没有工作区」必须分得开。原来两者都是一片空白,
            于是切到一台连不上的主机时,屏幕上是一个看起来很正常的空列表。 */}
        {groups.length === 0 && listError
          ? <div className="sb-state bad" role="alert">读不到「{hostLabel}」的工作区<span>{listError}</span></div>
          : groups.length === 0 && listLoading
            ? <div className="sb-state">正在读取{hostKey === 'local' ? '' : `「${hostLabel}」`}的工作区…</div>
            : null}
        {results && !collapsed ? (
          <div className="sb-results">
            {results.workspaces.length > 0 && <div className="sb-sec">工作区</div>}
            {results.workspaces.map(w => (
              <button key={w.id} className={`sb-result-ws${w.id === activeId ? ' on' : ''}`} onClick={() => { setQuery(''); onSelect(w.id); if (!expandedIds?.has(w.id)) onToggleExpand?.(w.id) }}>
                <WsTile name={w.name} hue={wsHue(w.name, workspaceHues?.[w.id])} />
                <span className="sb-result-name">{w.name}</span>
              </button>
            ))}
            {results.sessions.length > 0 && <div className="sb-sec">会话</div>}
            <RecentList rows={results.sessions} grouped={false} activeId={activeId} activeSessionId={activeSessionId}
              runningSessionIds={runningSessionIds} unread={unread ?? EMPTY_UNREAD} workspaceHues={workspaceHues} onSwitchSession={onSwitchSession} />
            {cRows.length > 0 && <div className="sb-sec">对话内容</div>}
            <ContentList rows={cRows.slice(0, contentShown)} activeId={activeId} activeSessionId={activeSessionId} workspaceHues={workspaceHues}
              onOpen={r => onOpenContentHit?.(r.wsId, r.session.id, query.trim())} />
            {cRows.length > contentShown && (
              <button className="sb-more" onClick={() => setContentShown(n => n + CONTENT_PAGE)}>再显示 {Math.min(CONTENT_PAGE, cRows.length - contentShown)} 个</button>
            )}
            {!results.workspaces.length && !results.sessions.length && !cRows.length && !content.pending && <div className="sb-state">没有找到「{query.trim()}」</div>}
          </div>
        ) : view === 'recent' && !collapsed ? (
          <>
            {pinnedBlock}
            <RecentList rows={recent} grouped activeId={activeId} activeSessionId={pinSelected ? undefined : activeSessionId}
              runningSessionIds={runningSessionIds} unread={unread ?? EMPTY_UNREAD} workspaceHues={workspaceHues}
              onSwitchSession={(w, sid) => { setPickedInTree(true); onSwitchSession?.(w, sid) }} />
          </>
        ) : wsGroups.map(group => (
          <GroupSection
            key={group.key}
            clickOpensWorkspace={clickOpensWorkspace}
            gateSessionIds={gateSessionIds}
            group={group}
            activeId={activeId}
            draggable={group.key === 'all'}
            // The flat list gets its own header only when a 置顶 group sits above it, so the two
            // sections read as distinct; with nothing pinned it stays a clean headerless list.
            hideHeader={group.key === 'all' && !wsGroups.some(g => g.key === 'pinned')}
            onReorder={onReorder}
            onSelect={onSelect}
            onPin={onPin}
            onArchive={onArchive}
            onEdit={onEdit}
            onRename={onRename}
            onRestore={onRestore}
            onDelete={onDelete}
            onReveal={onReveal}
            onRemove={onRemove}
            sessions={sessions}
            activeSessionId={activeSessionId}
            onSwitchSession={onSwitchSession}
            onCloseSession={onCloseSession}
            onRenameSession={onRenameSession}
            onNewSession={onNewSession}
            expandedIds={expandedIds}
            sessionsByWs={sessionsByWs}
            runningSessionIds={runningSessionIds}
            onToggleExpand={onToggleExpand}
            unread={unread}
            workspaceHues={workspaceHues}
            onSetHue={onSetHue}
            pinnedSessions={pinnedSessions}
            onPinSession={onPinSession}
            prelude={group.key === 'pinned' ? pinnedPrelude : undefined}
            pinSelected={pinSelected}
            onPickInTree={() => setPickedInTree(true)}
          />
        ))}
      </div>

      {!collapsed && (
        <ArchiveDock
          items={archivedItems}
          activeId={activeId}
          onSelect={onSelect}
          onRestore={onRestore}
          onDelete={onDelete}
        />
      )}
    </aside>
    </LimitIdsCtx.Provider>
  )
}
