import { useState, useMemo, useRef, useEffect, useCallback, useLayoutEffect } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { EngineApi } from '../state/useEngine'
import type { ProviderInfo, ChangeType, ChatMessage, ImportedMessage, DesignDocRef, WsWorkflow, ContextUsage } from '@shared/types'
import { DEFAULT_PERMISSION_MODE, PERMISSION_MODES, type PermissionMode } from '@shared/permissions'
import { DEFAULT_BROWSER_USE, type BrowserUseMode } from '@shared/browserUse'
import { OvSessionCard, OvChangesCard, OvRefsCard, OvFold } from './inspector/OverviewCards'
import { AgentNode } from '../components/AgentNode'
import { HookNode } from '../components/HookNode'
import { WorkflowGlance } from '../components/WorkflowGlance'
import { WorkflowRibbon } from '../components/WorkflowRibbon'
import { WorkflowAdvanceCard } from '../components/WorkflowAdvanceCard'
import { WorkflowExecBlock } from '../components/WorkflowExecBlock'
import type { Plugin } from '@shared/plugin'
import { ReqCard } from '../components/ReqCard'
import { AskQuestionCard } from '../components/AskQuestionCard'
import { PlanCard } from '../components/PlanCard'
import { ProviderSwitchDivider } from '../components/ProviderSwitchDivider'
import { AgentContextMeta } from '../components/AgentContextMeta'
import { ResizeHandle } from '../shell/ResizeHandle'
import { useChat } from '../state/useChat'
import { useCouncil } from '../state/useCouncil'
import { CouncilBlock } from './chat/council/CouncilBlock'
import type { SessionsApi } from '../state/useSessions'
import { useSessions } from '../state/useSessions'
import { useWorktree } from '../state/useWorktree'
import { useLastRun } from '../state/useLastRun'
import { MessageStream } from './chat/MessageStream'
import { ThinkSpinner } from './chat/Spinners'
import { Message } from './chat/Message'
import { buildTimeline } from './chat/timeline'
import { windowTimeline, LIVE_WINDOW, LIVE_WINDOW_STEP } from './chat/timelineWindow'
import { isAutoAllowNote } from './chat/autoAllowNote'
import { ContinueCtx } from './chat/Message'
import { ToolOutputCtx } from './chat/toolOutput'
import { Composer } from './chat/Composer'
import { BackgroundStrip } from './chat/BackgroundStrip'
import { BusyElsewhereStrip } from './chat/BusyElsewhereStrip'
import { CuStreamTail } from './chat/CuStreamTail'
import { CuTurnBlock, useCuTurnOpen } from './chat/CuLogBlock'
import { cuUserTs, groupCuTurns, weaveCuTurns } from './chat/cuAnchor'
import { useComputerUse } from '../state/useComputerUse'
import { useHost } from '../state/useHostKey'
import { workflowMenuCommands } from './chat/slashCommands'
import { SessionTabs } from './chat/SessionTabs'
import { ChatJumpRail } from './chat/ChatJumpRail'
import { FindBar } from './chat/FindBar'
import { shownCountFor } from './chat/findInSession'
import { suggestedReplies } from './chat/suggestedReplies'
import { shouldOfferPlanRun, PLAN_RUN_TEXT } from './chat/planMode'
import { ArchiveNote } from './ArchiveNote'
import { ChangesPane } from './inspector/ChangesPane'
import { FileTreePane } from './inspector/FileTreePane'
import { pickPreviewCwd } from './inspector/previewTarget'
import { FilePreview } from './inspector/FilePreview'
import { OpenFileCtx, makeOpenFileApi } from './chat/openFile'
import { FileBrowser } from './inspector/FileBrowser'
import { ProjectPicker, ALL_PROJECTS } from './inspector/ProjectPicker'
import { FileIc } from './inspector/fileIcon'
import type { Attachment, MultiChanges } from '@shared/types'
import { baseName } from '@shared/pathName'
import { canContinue } from './chat/canContinue'
import { providerSupportsResume } from '@shared/nativeResumeProviders'
import { deriveOpenTarget } from '../shell/deriveOpenTarget'
import type { OpenTarget } from '@shared/openers'
import { useRun2 } from '../state/useRun2'
import { RunExecPanel } from '../components/RunExecPanel'
import { toWorkflowProgressState } from '../components/workflowProgressAdapter'
import { RunHistoryPanel } from '../components/RunHistoryPanel'
import { LaunchGateCard } from '../components/LaunchGateCard'
import type { LaunchGateConfig, LaunchGateFrozen } from '../components/LaunchGateCard'
import type { LaunchStartConfig } from '../../main/run/launch'
import { buildConversationSeed } from './chat/launchSeed'
import { workflowPhaseNote } from './workflowNote'
import { RunEventCard } from '../components/RunEventCard'
import { McpPanel } from '../components/McpPanel'
import { toRunCardEntries } from './chat/runCards'
import type { FrozenRunCard } from './chat/runCards'
import type { RunEvent } from '../../main/run/events'
import type { GateDecision, LaneDecision } from '../../main/run/decisions'
// Re-exported for existing importers (WorkspaceView.pickWorkflow.test.tsx) — the single source of
// truth for the implementation now lives in ./chat/launchSeed.ts (P1-1 extraction).
export { buildConversationSeed }
// NOTE: RunLauncher.tsx and WorkflowOverlay.tsx have both been retired (P2-4): launch is an in-chat
// LaunchGateCard (P1), and a live run renders in the right-side 执行 tab via RunExecPanel (P2-1/2)
// — the chat column stays mounted and visible for the whole lifetime of a run.

function importedToChat(im: ImportedMessage, i: number): ChatMessage {
  return { id: String(i), who: im.who, text: im.text, ts: im.ts }
}

// P3-4: freezing a run2 inbox event needs a standalone headline text captured BEFORE the live RunEvent
// disappears from `inbox` — see FrozenRunCard's doc comment (chat/runCards.ts) for exactly which field
// each kind's "title" comes from (gate uses its full `body`, since it has no separate headline field).
function captureRunCardTitle(event: RunEvent): string {
  switch (event.kind) {
    case 'auth': return event.title
    case 'question': return event.title
    case 'doubt': return event.note
    case 'failure': return event.error
    // ①汇总: a finalize gate's body is now the full run summary (markdown, potentially long) — too big
    // for a frozen record's single-line title. Freeze it to a short label instead; the full summary
    // lives in the dedicated "本次运行总结" card appended on completion (see appendSummaryCard below).
    // Fix wave 1 (review): a producesDoc gate's body is likewise the FULL plan markdown (#6) — same
    // problem, same fix. Mirror the finalize special-case: title with the short stage name instead of
    // dumping the whole 技术方案 into `.req-title`. The full doc stays reachable via the frozen card's
    // `docs` (unchanged) — only the title text is shortened here.
    case 'gate':
      if (event.finalize) return '全部完成，收尾确认'
      if (event.producesDoc) return event.stageName || '技术方案已就绪'
      return event.body
    // 'answer' is live-only (never frozen), but the switch stays exhaustive over RunEvent['kind'].
    case 'answer': return event.question
  }
}

// Chinese decision labels for the frozen record's "决定：…" line (RunEventCard's frozen branch).
function describeGateDecision(d: GateDecision): string {
  switch (d.type) {
    case 'advance': return '通过'
    case 'redo': return d.feedback ? `打回本阶段：${d.feedback}` : '打回本阶段'
    case 'jumpBack': return d.feedback ? `回退到 ${d.targetKey}：${d.feedback}` : `回退到 ${d.targetKey}`
    // P4-3/#6: resolves the run-completion finalize gate (see RunEventCard's finalize branch).
    case 'merge': return '合并并完成'
    case 'discard': return '丢弃本次'
    // #6: labels only — the actual buttons/cards for these two routes are Task 7. Kept here purely
    // so this switch (exhaustive over GateDecision) stays exhaustive after decisions.ts grew these
    // two variants.
    case 'park': return '先不合并'
    case 'handoff': return '我自己处理'
    // 'ask' never freezes a gate (the gate stays open after answering), so this label is only for
    // exhaustiveness — the frozen "决定：" line never shows it.
    case 'ask': return '向 AI 提问'
  }
}
function describeLaneDecision(d: LaneDecision): string {
  switch (d.type) {
    case 'authorize': return '批准'
    case 'deny': return '拒绝'
    case 'answer': return `回答：${d.value}`
    // 凝固后的「决定：」那一行 —— 列出选中的选项(多题就都列上),自填的回答接在后面。
    case 'answerQuestions': {
      const parts = [...Object.values(d.answers ?? {}).flat(), ...(d.response?.trim() ? [d.response.trim()] : [])]
      return parts.length ? `回答：${parts.join('、')}` : '回答'
    }
    case 'escalate': return '升级'
    case 'skipLane': return '跳过'
    case 'retry': return '重跑'
    case 'abort': return '终止运行'
    case 'dismiss': return '驳回继续'
    case 'redo': return d.feedback ? `补充说明后继续：${d.feedback}` : '补充说明后继续'
    case 'jumpBack': return d.feedback ? `回退改方案：${d.feedback}` : '回退改方案'
  }
}

const STATE_IDX_MAP: Record<string, string> = {
  wait: '', run: 'run', ok: 'ok', err: 'err',
}

// 「没有」时的固定空数组。★别在渲染里写 `[]` 兜底 —— 每次都是新引用,下游 useMemo / memo 组件全白费。
const EMPTY_PENDING = Object.freeze([]) as unknown as EngineApi['pending']
const EMPTY_INBOX = Object.freeze([]) as unknown as RunEvent[]
const EMPTY_MESSAGES = Object.freeze([]) as unknown as ChatMessage[]

// Stage key → display name (mirrors src/renderer/settings/WorkflowPane.tsx).

// Quick-command chips that seed the composer with a starter prompt.

type TabId = 'agents' | 'changes' | 'files' | 'exec' | 'history'

// P1-3: one in-chat launch-gate card's full state (active or frozen). Keyed by `id`, matched against
// the minimal { id, ts } entry buildTimeline merges into the timeline (see chat/timeline.ts) — the
// timeline only orders by ts; the actual config/frozen record lives here.
// P1-3 follow-up: `error` set when the last confirm's run2.start rejected — card stays active.
// P1-6: `sessionId` — the session this gate was opened in (captured from sessions.activeSessionId at
// creation). Only set for locally-created ACTIVE gates; persisted/frozen ones reconstruct from a
// session-scoped ChatMessage instead (see persistedLaunchGates) and don't need it. Used to scope an
// active gate's visibility to its own session — see mergedLaunchGates below — so an unconfirmed gate
// opened in session A never bleeds into session B's timeline when the user switches tabs.
interface LaunchGateState { id: string; ts: number; config: LaunchGateConfig; frozen?: LaunchGateFrozen; error?: string; sessionId?: string; auto?: boolean; seedLoading?: boolean }

// Shape returned by window.forge.getWorkspace
interface WsStageInfo { key: string; provider: string; model: string }
interface WsProjectInfo { repoId: string; name: string; branch: string; provider: string; model: string }
interface WorkspaceInfo {
  name: string; path: string; workflowId: string;
  stages: WsStageInfo[];
  projects: WsProjectInfo[];
  status: string;
  // The user's configured plugin hooks (workspace-level + stage-scoped). readWorkspace already
  // returns these; the view surfaces them so a custom workflow's plugins are visibly accounted for.
  plugins?: Plugin[];
  stepPlugins?: Plugin[];
  // The workspace's full named-workflow list (Task 11: right-side "at a glance" panel). readWorkspace
  // already returns this (ensureWorkspaceWorkflows guarantees it); optional here only for callers that
  // predate multi-workflow support.
  workflows?: WsWorkflow[];
}

interface WorkspaceViewProps {
  engine: EngineApi
  providers: ProviderInfo[]
  workspacePath?: string   // selected workspace; falls back to the live run's path
  inspectorWidth?: number
  onInspectorHandleDown?: (e: ReactPointerEvent<HTMLDivElement>) => void
  inspectorCollapsed?: boolean
  /** 终端输出等外部来的文字:追加进输入框(不覆盖草稿、不发送),取走后回调。 */
  composerSeed?: { text: string; nonce: number }
  onComposerSeedTaken?: () => void
  searchSignal?: number   // 递增即触发全局搜索:切到文件树并聚焦搜索框(Cmd+Shift+F)
  sessionsApi?: SessionsApi
  onEditWorkspace?: () => void
  archived?: boolean
  createdAt?: number
  archivedAt?: number | null
  /** Open the bottom 实时日志 drawer scoped to one agent (its full output, larger view). */
  onViewAgentLog?: (agentId: string, agentName: string) => void
  /** Open the bottom 实时日志 drawer with NO agent filter (defaults to current-session scope). Used by
   *  a conversational workflow stage's 日志台 button — its output is the main-agent chat, which lives in
   *  the log stream as 主代理/this-session, not under a run2 lane id, so a per-lane filter would be empty. */
  onOpenLog?: () => void
  // Report what the 顶栏「打开位置」button should open (current workspace / previewed file), or null.
  onOpenTargetChange?: (t: OpenTarget | null) => void
  // Session ids with an in-flight agent turn (App's memo) — pulses the matching session-tab dot.
  runningSessionIds?: ReadonlySet<string>
  /** 电脑操作 chip 缺授权时:打开设置页「电脑操作」。 */
  onOpenComputerSettings?: () => void
  onManageModels?: (agentId: string) => void
}

// A truncated overview value: an INSTANT (CSS) tooltip shows the full text on hover, and clicking
// copies it with a prominent 已复制 pill — so long paths/branches aren't lost behind the ellipsis.
// Empty/'—' renders a plain dash (nothing to copy).
function Copyable({ text, className }: { text: string; className?: string }) {
  const [done, setDone] = useState(false)
  const textRef = useRef<HTMLSpanElement>(null)
  const real = !!text && text !== '—'
  // On hover, if the value is truncated, marquee it leftward (via animated text-indent) so the full
  // value scrolls into view without leaving the ellipsized state — measured here, animated in CSS.
  const onEnter = () => {
    const el = textRef.current
    if (!el) return
    const over = el.scrollWidth - el.clientWidth
    el.style.setProperty('--mq', over > 4 ? `-${over}px` : '0px')
  }
  if (!real) return <b className={className}>—</b>
  return (
    <b
      className={(className ? className + ' ' : '') + 'ic-copyable' + (done ? ' copied' : '')}
      data-full={text}
      onMouseEnter={onEnter}
      onClick={() => { void navigator.clipboard?.writeText(text); setDone(true); setTimeout(() => setDone(false), 1100) }}
    >
      <span className="ic-cp-text" ref={textRef}>{text}</span>
      <span className="ic-cp-pill">{done ? '已复制 ✓' : '点击复制'}</span>
    </b>
  )
}

export function WorkspaceView({ engine, providers, workspacePath, inspectorWidth, onInspectorHandleDown, inspectorCollapsed, searchSignal, composerSeed, onComposerSeedTaken, sessionsApi, onEditWorkspace, archived, createdAt, archivedAt, onViewAgentLog, onOpenLog, onOpenTargetChange, runningSessionIds, onOpenComputerSettings, onManageModels }: WorkspaceViewProps) {
  const { resolve, cancel } = engine
  const [activeTab, setActiveTab] = useState<TabId>('agents')
  const onViewChanges = useCallback(() => setActiveTab('changes'), [])
  // 全局搜索(Cmd+Shift+F):App 每次触发就 +1 → 切到文件树 tab;同一信号继续透传给 FileTreePane 聚焦搜索框。
  useEffect(() => { if (searchSignal) setActiveTab('files') }, [searchSignal])
  const [quickSeed, setQuickSeed] = useState<{ text: string; nonce: number; append?: boolean; swap?: string }>()
  const lastSuggestion = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!composerSeed) return
    setQuickSeed({ ...composerSeed, append: true })
    onComposerSeedTaken?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composerSeed?.nonce])
  // P1-3: a workflow "/" command (built-in /开启工作流 or a named workspace-workflow entry) inserts an
  // ACTIVE LaunchGateCard into the chat timeline (replaces the old "open the floating overlay" trigger —
  // see onPickWorkflow below). Each trigger appends a NEW entry so earlier ones stay visible as frozen
  // records after their run starts; `frozen` is set locally here (P1-5 will persist this into the
  // session). `ts` is this gate's position in the merged timeline (buildTimeline in the render below).
  const [launchGates, setLaunchGates] = useState<LaunchGateState[]>([])
  // P3-4: locally-resolved run2 event cards, frozen the instant a decision is made (see freezeRunCard
  // below) — mirrors `launchGates`' local-then-persisted-via-IPC pattern above. `runCardFirstSeenRef`
  // stamps each run2 inbox event's first-observed time ONCE (mirrors LaunchGateState's `ts = Date.now()`
  // stamped once at creation) so toRunCardEntries (chat/runCards.ts) keeps a card's timeline position
  // stable across re-renders instead of it jumping when the event is later resolved/frozen.
  const [resolvedRunCards, setResolvedRunCards] = useState<FrozenRunCard[]>([])
  const runCardFirstSeenRef = useRef<Record<string, number>>({})
  // Task 15/16 shared mechanism: clicking "修改方向…" on a plan card (Task 15) or a stage-gate card
  // (Task 16, not yet wired) seeds a quote marker into the MAIN composer instead of opening a cramped
  // inline textarea; the next send routes back to that item's resolver as a 'modify' decision rather
  // than a normal chat message.
  const [pendingSupplement, setPendingSupplement] = useState<{ kind: 'plan' | 'gate'; id: string; label: string } | null>(null)
  const startSupplement = useCallback((kind: 'plan' | 'gate', id: string, label: string) => {
    setPendingSupplement({ kind, id, label })
    setQuickSeed({ text: `> 针对【技术方案·${label}】补充：\n`, nonce: Date.now() })
  }, [])
  // 门开时的补充模式:当本会话有一个待决的阶段评审门时,主输入框自动进入「补充」态(见 supplementGate 派生
  // 与下方 onSend)。用户点横幅「取消」把这个门 id 记进 dismissedGateId → 该门恢复普通聊天;换一个新门(不同
  // id)会重新进入补充态。用 state 而非 ref,以便取消能立刻触发重渲染隐藏横幅。
  const [dismissedGateId, setDismissedGateId] = useState<string | null>(null)
  // #7 fix round 1 (F4, review): the disk-resume banner's 丢弃 button now genuinely deletes the saved
  // run record (persist.ts's discardResumableRun fix, Task 7) — for the finalizeOnly case that record
  // is the only in-app trace of a run whose temp branch is still sitting there with real work on it.
  // A bare, unconfirmed click at "上次的工作流阶段都跑完了，但收尾没成功" — the exact moment of maximum
  // "my work is gone" fear — is no longer acceptable now that it actually does something. Two-click
  // confirm, same pattern as RunEventCard.tsx's confirmDiscard. Reset whenever a DIFFERENT resumable
  // run is offered (keyed by runId) so a stale confirm state never carries over to a new banner.
  const [confirmDiscardResumable, setConfirmDiscardResumable] = useState<string | null>(null)
  const [selection, setSelection] = useState<{ agentId: string; modelId: string; permissionMode?: import('@shared/permissions').PermissionMode; browserUse?: BrowserUseMode }>()
  // 本机扫描到的当前 provider 的自定义命令/prompt + skills(进 "/" 菜单)。随 provider/workspace 变化拉取。
  const [dynamicCommands, setDynamicCommands] = useState<import('./chat/slashCommands').MenuCommand[]>([])
  const writeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const selForRef = useRef<{ ws?: string; sid?: string }>({}) // which (ws,session) the current `selection` belongs to
  // Pending provider switch awaiting user confirmation (old provider already ran in this session).
  const [pendingSwitch, setPendingSwitch] = useState<{ from: string; to: string; toModel: string; permissionMode?: import('@shared/permissions').PermissionMode; browserUse?: BrowserUseMode } | null>(null)
  const wsPath = workspacePath ?? engine.run?.workspacePath
  // P3-B additive: new run-controller-driven panel, unconditional hook call (rules-of-hooks) — its
  // state stays null/idle unless a run2 run is started, so it has no effect on chat-mode rendering.
  const run2 = useRun2(wsPath)
  // P2-2/P2-4: "is a run2 run currently live" — locks the composer (P2-3) and guards a second
  // launch-gate confirm while one's already running. The chat column itself is always mounted/
  // visible now (P2-4 removed the floating run-mode overlay that used to replace it); a live run
  // only ever shows in the right-side 执行 tab. NOTE: the inspector tab BAR itself is gated on the
  // session-scoped `run2StateForTab` (declared further below), not this — see its comment — so the
  // 执行 tab stays reachable after the run reaches ok/failed, not just while `run2Live`.
  const run2Live = run2.state?.status === 'running' || run2.state?.status === 'awaiting'
  // Default the inspector to the 执行 tab once per NEW run (keyed off runId, not status) so mid-run
  // status churn (running↔awaiting on gate resolutions) never fights a tab the user picked manually —
  // it only fires the moment a genuinely new run's id first appears (including on mount, if a run is
  // already in progress when this workspace opens).
  const run2RunId = run2.state?.machine.plan.runId ?? null
  const execTabDefaultedRunIdRef = useRef<string | null>(null)
  useEffect(() => {
    if (run2RunId && run2RunId !== execTabDefaultedRunIdRef.current) {
      execTabDefaultedRunIdRef.current = run2RunId
      setActiveTab('exec')
    }
  }, [run2RunId])
  const localSessions = useSessions(wsPath)
  const sessions = sessionsApi ?? localSessions
  // 电脑操作只属于本机:看远程主机时 hook 空转(不拉状态、不收事件),卡片也不内联渲染,浮窗是唯一的批准面(V2)。
  // 主机状态还没确认(初值 'local' 不算)时按「不是本机」处理:宁可晚一拍出现,也不在看远程时露出 chip。
  const cuHost = useHost()
  const cuRemote = cuHost.key !== 'local' || !cuHost.known
  const cu = useComputerUse(cuRemote ? '' : (wsPath ?? ''), cuRemote ? '' : (sessions.activeSessionId ?? ''))
  const activeSession = useMemo(
    () => sessions.sessions.find(s => s.id === sessions.activeSessionId),
    [sessions.sessions, sessions.activeSessionId],
  )
  // 对话式工作流(2026-07-30):当前会话的工作流状态,驱动顶部 ribbon、composer 阶段偏置,以及「执行」
  // tab 的显隐(对话阶段没有 run2 但仍要显示进度面板,见 effectiveTab / 执行 tab)。
  const activeWorkflow = activeSession?.workflowSession
  // 进入某会话的某工作流时,自动把右侧 tab 切到「执行」看进度(同 beta.16 运行开始自动切 执行)。按
  // 会话+flowId 记账,只在首次进入该工作流时切一次 —— 之后阶段推进(新对象但同 flowId)不再抢用户手动
  // 切过去的 tab。
  const wfTabDefaultedRef = useRef<string | null>(null)
  useEffect(() => {
    const key = activeWorkflow ? `${sessions.activeSessionId}:${activeWorkflow.flowId}` : null
    if (key && key !== wfTabDefaultedRef.current) {
      wfTabDefaultedRef.current = key
      setActiveTab('exec')
    }
  }, [activeWorkflow, sessions.activeSessionId])
  // Confirm a pending provider switch: apply the selection, persist it, and have the new provider
  // summarize the prior conversation as a visible message (a provider-switch divider auto-inserts).
  const confirmSwitch = useCallback(() => {
    const prev = pendingSwitch
    if (!prev) return
    const s = { agentId: prev.to, modelId: prev.toModel, permissionMode: prev.permissionMode, browserUse: prev.browserUse }
    setSelection(s)
    const sid = sessions.activeSessionId
    if (wsPath && sid) {
      selForRef.current = { ws: wsPath, sid }
      window.forge.sessionSetModel?.({ workspacePath: wsPath, sessionId: sid, agentId: s.agentId, modelId: s.modelId })
      if (s.permissionMode) window.forge.sessionSetPermission?.({ workspacePath: wsPath, sessionId: sid, mode: s.permissionMode })
      // 浏览器开关也是会话级设置,和权限档并排持久化(见下方 onSelectionChange 里同样的写法)。
      if (s.browserUse) window.forge.sessionSetBrowserUse?.({ workspacePath: wsPath, sessionId: sid, mode: s.browserUse })
      void window.forge.chatSwitchSummary?.({ workspacePath: wsPath, sessionId: sid, toAgent: prev.to, model: prev.toModel })
    }
    setPendingSwitch(null)
  }, [pendingSwitch, wsPath, sessions.activeSessionId])
  // NOTE: the seeded composer text (workflow-trigger phrase / supplement quote) is dropped the instant the
  // Composer injects it (onSeedConsumed → setQuickSeed(undefined)), so it can never leak into another
  // session on the next remount. A prior clear-on-session-switch effect couldn't work: the newly-mounted
  // Composer's seed effect (a child mount effect) runs BEFORE the parent's switch effect, so it had
  // already re-injected the stale seed before the clear ran. (User draft lives in draftStore, untouched.)
  // #3: a run belongs to the session that started it. Show the live run + its gate/pending cards ONLY
  // in that session's tab — a run raising a permission gate must NOT steal whatever tab is in front
  // (the "画着图呢，A 的权限门跳到 C" bug). Runs with no sessionId (legacy/direct) show anywhere in the ws.
  const liveRunForTab = engine.run && engine.run.workspacePath === wsPath
    && (!engine.run.sessionId || engine.run.sessionId === sessions.activeSessionId)
    ? engine.run : null
  const run = useLastRun(wsPath, liveRunForTab)
  // ★空的时候用模块级常量:每次渲染一个新 [] 会让下面 liveWindow 的 useMemo 次次失效(引用变了),
  //  整条时间线跟着重建,memo(Message) 也就白搭了。
  const pending = liveRunForTab ? engine.pending : EMPTY_PENDING
  // #3: if a run in THIS workspace but a DIFFERENT session is waiting on a gate, badge that session's
  // tab (single-run engine → at most one such session today; a Set keeps it concurrency-ready).
  const attentionIds = useMemo(() => {
    const s = new Set<string>()
    if (engine.run && engine.run.workspacePath === wsPath && engine.run.sessionId
      && engine.run.sessionId !== sessions.activeSessionId && engine.pending.length > 0) {
      s.add(engine.run.sessionId)
    }
    return s
  }, [engine.run, engine.pending, wsPath, sessions.activeSessionId])
  // #4 (cross-workspace/session gate leak): resolvedRunCards is an EPHEMERAL mirror of just-frozen cards —
  // every entry is ALSO persisted to its OWNING session (chatAppendRunCard in freezeRunCard). But it carries
  // no sessionId, mergedRunCards renders it UNFILTERED, and WorkspaceView never remounts on switch (App reuses
  // one instance, only the workspacePath prop changes). So a gate frozen in workspace A / session 1 kept
  // rendering after switching to workspace B / session 2, and vanished on app restart (fresh mount) — exactly
  // the reported "换工作区还能看到权限门，重进 app 就没了". Clearing on any ws/session change is lossless: the
  // persisted copy re-materializes via persistedRunCards when you return to the owning session.
  useEffect(() => { setResolvedRunCards([]) }, [wsPath, sessions.activeSessionId])
  const council = useCouncil(wsPath, sessions.activeSessionId)
  const chat = useChat(wsPath, sessions.activeSessionId, (mode) => {
    if (mode === 'workflow') setForceChat(false)
  })
  // 插话按钮:点了就先本地禁用(等结果),失败会把这条放回队列原位 —— 不弹说明文字,
  // 只靠「下一次队列事件」把按钮状态交还给 interjectable 本身(见 WorkspaceView.chat.test.tsx)。
  const [pendingInterject, setPendingInterject] = useState<Set<string>>(new Set())
  useEffect(() => { setPendingInterject(new Set()) }, [chat.queue])
  const wsName = run?.workspaceName ?? (wsPath ? baseName(wsPath) : '') ?? ''

  // Inspector mode: forceChat overrides to chat mode; reset when a run for this ws goes live
  const [forceChat, setForceChat] = useState(false)
  const runIsLiveHere = engine.run?.workspacePath === wsPath
  const chatMode = !runIsLiveHere || forceChat

  // When a run for THIS workspace becomes live, reset forceChat so we show workflow mode
  useEffect(() => {
    if (runIsLiveHere) setForceChat(false)
  }, [runIsLiveHere])

  // Load workspace data for the chat panel
  const [wsInfo, setWsInfo] = useState<WorkspaceInfo | null>(null)
  // P4.1(2026-07-30):autoDecide(⚡自动/⚙手动)已删除 —— 提案门废除后失去意义,且与权限档「自动」撞名。
  const reloadWsInfo = useCallback(() => {
    if (!wsPath) { setWsInfo(null); return }
    void window.forge.getWorkspace(wsPath).then((ws: WorkspaceInfo | null) => setWsInfo(ws))
  }, [wsPath])
  useEffect(() => { reloadWsInfo() }, [reloadWsInfo])
  useEffect(() => {
    const off = window.forge.onWorkspacesChanged?.(() => reloadWsInfo())
    return () => { off?.() }
  }, [reloadWsInfo])

  // Provider/model + permission are remembered PER SESSION. On switching session/workspace, restore that
  // session's own saved choice; on a session's first use, seed from the develop stage → first installed
  // provider. Crucially, when only session DATA changes (not a switch) and we already have a selection —
  // e.g. right after the user picked one — we DON'T re-derive, so the user's choice is never overwritten
  // and each session stays independent + stable.
  useEffect(() => {
    if (!wsPath) return
    const sid = sessions.activeSessionId
    // Already resolved a selection for this (ws, session)? Leave it — the user's choice is stable and
    // never overwritten by later provider/session-data churn. (selForRef is also set on user pick.)
    if (selForRef.current.ws === wsPath && selForRef.current.sid === sid) return
    const s = (sessions.sessions ?? []).find(x => x.id === sid)
    const installed = (providers ?? []).filter(p => p.installed)
    const perm = s?.permissionMode ?? DEFAULT_PERMISSION_MODE
    // 浏览器开关也是会话级,和权限档一起恢复(缺省 'off',见 shared/browserUse.ts)。
    const browser = s?.browserUse ?? DEFAULT_BROWSER_USE
    // Value-equal short-circuit: never trigger a re-render (or a render loop) when the derived selection
    // matches what's already there — even if this effect re-runs on churn or a flickering activeSessionId.
    const apply = (next: { agentId: string; modelId: string; permissionMode: typeof perm; browserUse: typeof browser }) => {
      selForRef.current = { ws: wsPath, sid }
      setSelection(prev => (prev && prev.agentId === next.agentId && prev.modelId === next.modelId && prev.permissionMode === next.permissionMode && prev.browserUse === next.browserUse ? prev : next))
    }
    // 1) Session remembers its own agent/model → restore it.
    if (s?.agentId && installed.some(p => p.id === s.agentId)) {
      apply({ agentId: s.agentId, modelId: s.modelId ?? '', permissionMode: perm, browserUse: browser })
      return
    }
    // 2) First use of this session → seed from develop stage, else the first installed provider. Only
    //    commit once we actually have something to seed (so we retry when providers arrive).
    if (!wsInfo) return
    const dev = (wsInfo.workflows ?? []).flatMap(w => w.stages).find(st => st.key === 'develop')
    const seed = (dev && installed.some(p => p.id === dev.provider))
      ? { agentId: dev.provider, modelId: dev.model }
      : installed[0] ? { agentId: installed[0].id, modelId: installed[0].models[0]?.id ?? '' } : undefined
    if (seed) apply({ ...seed, permissionMode: perm, browserUse: browser })
  }, [sessions.activeSessionId, sessions.sessions, wsInfo, providers, wsPath])

  // Fetch the provider's on-disk commands/prompts + skills for the "/" menu (changes with provider/ws).
  useEffect(() => {
    const agentId = selection?.agentId
    if (!agentId) { setDynamicCommands([]); return }
    let live = true
    void window.forge.commandsList?.(agentId, wsPath).then(cs => { if (live) setDynamicCommands(cs) })
    return () => { live = false }
  }, [selection?.agentId, wsPath])

  // "/" menu = on-disk commands/skills + one entry per this workspace's named workflow (Task 13),
  // so the user can name a workflow explicitly instead of relying on the agent's auto-detection.
  const composerCommands = useMemo(
    () => [...dynamicCommands, ...workflowMenuCommands(wsInfo?.workflows ?? [])],
    [dynamicCommands, wsInfo?.workflows],
  )
  // P1-3: picking a workflow from "/" (built-in /开启工作流, called with `undefined`, or a named
  // workspace-workflow entry, called with its id) now inserts an ACTIVE LaunchGateCard into the chat
  // timeline (the floating run-launcher overlay this replaced was removed entirely in P2-4). Reuses
  // the same run2:launch-info path (buildLaunchInfo server-side) for the workflow list + resolved
  // project defaults — no separate data source invented here.
  // `/mcp`:MCP 面板。★它是**这台主机上各 CLI 的配置**,不是会话内容 —— 所以做成一个弹层,
  //  不往消息流里塞任何东西。
  const [mcpOpen, setMcpOpen] = useState(false)
  /**
   * 「+」菜单里那一小段 MCP 列表。★第一次打开菜单时才取:mcpOverview 要逐个 CLI 跑 `mcp list`,
   *  几百毫秒到几秒。换工作区清掉重取(项目级 .mcp.json 的服务器跟着目录走)。
   */
  const [mcpSummary, setMcpSummary] = useState<{ name: string; ok: boolean }[] | undefined>(undefined)
  const mcpAsked = useRef('')
  useEffect(() => { setMcpSummary(undefined); mcpAsked.current = '' }, [wsPath])
  const loadMcpSummary = useCallback(() => {
    const key = wsPath ?? ''
    if (mcpAsked.current === key) return
    mcpAsked.current = key
    void window.forge.mcpOverview?.(wsPath).then(views => {
      const out: { name: string; ok: boolean }[] = []
      const seen = new Set<string>()
      for (const v of views ?? []) {
        for (const srv of v.servers) {
          if (seen.has(srv.name)) continue
          seen.add(srv.name)
          out.push({ name: srv.name, ok: srv.auth === 'connected' })
        }
      }
      setMcpSummary(out)
    }, () => setMcpSummary([]))
  }, [wsPath])

  const onPickWorkflow = useCallback((workflowId?: string) => {
    if (!wsPath) return
    // P1-6: capture the session this gate belongs to right now (at trigger time), not once the async
    // launchInfo round-trip resolves below — the user could switch sessions while it's in flight.
    const sid = sessions.activeSessionId
    const run2Ipc = (window as any).forge?.run2
    const infoPromise: Promise<{
      workflows: { id: string; name: string; stages: { key: string; name: string; gate?: boolean; code?: boolean; producesDoc?: boolean; lensCount?: number; provider?: string; model?: string; projectAgents?: { name: string; provider: string; model: string }[] }[] }[]
      projects: { name: string; provider?: string; model?: string }[]
      hooks?: { id: string; name: string; after: string }[]
    }> = run2Ipc?.launchInfo ? run2Ipc.launchInfo(wsPath) : Promise.resolve({ workflows: [], projects: [], hooks: [] })
    void infoPromise.then((info) => {
      const workflows = info.workflows.map((w) => ({
        id: w.id, name: w.name, stageCount: w.stages.length,
        stages: w.stages.map((s) => ({ key: s.key, name: s.name, gate: !!s.gate, code: !!s.code, producesDoc: !!s.producesDoc, lensCount: s.lensCount ?? 0, provider: s.provider ?? '', model: s.model ?? '', ...(s.projectAgents?.length ? { projectAgents: s.projectAgents } : {}) })),
      }))
      const selectedWorkflowId = workflowId && workflows.some((w) => w.id === workflowId)
        ? workflowId
        : (workflows[0]?.id ?? '')
      const projects = info.projects.map((p) => ({
        name: p.name, selected: true, provider: p.provider ?? '', model: p.model ?? '',
      }))
      // Raw last-N transcript — kept as the FALLBACK requirement (used verbatim if the AI summary below
      // fails/returns empty, and shown greyed under the "正在总结" state so the gate is never blank).
      // Exclude P1-5's synthetic launch-gate marker messages (blank text) — they aren't real conversation.
      const rawSeed = buildConversationSeed(chat.messages.filter((m) => !m.launchGate))
      const config: LaunchGateConfig = {
        seed: '',   // filled by the AI summary (or rawSeed fallback) once summarizeRequirement resolves
        workflows,
        selectedWorkflowId,
        projects,
        supplement: '',
        hooks: info.hooks ?? [],
      }
      const now = Date.now()
      const gateId = `lg-${now}`
      // 「⚡ 自动」(per-workspace autoDecide):不弹确认门,用默认直接启动。门以 auto 标记入列,由下方 effect
      // 自动确认——但先卡在 seedLoading 上,等 AI 需求总结回来再放行(见 effect 的 !g.seedLoading 门)。
      // 需求原文不再是「最后 N 条原始对话」,而是让当前会话的编码代理把整段对话总结成一段可执行需求
      // (可编辑),失败/超时回退 rawSeed。seedLoading=true 时门里展示「正在总结…」。
      // Only ONE active (unconfirmed) launch gate per session: re-picking a workflow (or clicking 启动
      // again) REPLACES the pending gate instead of stacking a second permission door in the chat — the
      // bug where 3 clicks left 3 gates. Frozen (already-launched) records and OTHER sessions' gates stay.
      setLaunchGates((prev) => [...prev.filter((g) => g.frozen || g.sessionId !== sid), { id: gateId, ts: now, config, sessionId: sid, auto: false, seedLoading: true }])
      const agent = selection?.agentId ?? ''
      const summarize = agent
        ? window.forge.chatSummarizeRequirement?.({ workspacePath: wsPath, sessionId: sid ?? '', agent, model: selection?.modelId ?? '' })
        : undefined
      void Promise.resolve(summarize)
        .then((s) => (s && s.trim() ? s.trim() : rawSeed))
        .catch(() => rawSeed)
        .then((seed) => {
          setLaunchGates((prev) => prev.map((g) => (g.id === gateId ? { ...g, config: { ...g.config, seed }, seedLoading: false } : g)))
        })
    })
  }, [wsPath, chat.messages, sessions.activeSessionId, selection?.agentId, selection?.modelId])
  // Launch gate's 确认: resolve the (possibly user-edited) config down to run2's LaunchStartConfig
  // (only the SELECTED projects go over the wire) and start the run. P1-3 follow-up fix: the card used
  // to freeze to a "已启动" record synchronously, BEFORE run2.start's promise resolved (fire-and-forget)
  // — if it rejected (unknown workflow, missing workspace, …) the user was left with a permanent
  // false-positive success record and no error. Now: freeze (and persist, P1-5) only once run2.start
  // actually resolves; on rejection, keep the gate active with an inline error so the user can retry.
  const confirmLaunchGate = useCallback((id: string, config: LaunchGateConfig) => {
    if (!wsPath) return
    // Defense-in-depth (P4-2 review fix): the main-process handler already rejects a second
    // run2:launch-start while this workspace has a live run (before any git touches the working
    // tree) — this guard just stops a stale second gate card's confirm from even attempting the
    // IPC round-trip when the user opened two launch gates before confirming either. Mirror the
    // main process's own rejection message so the UX is identical whichever guard actually fires.
    if (run2Live) {
      setLaunchGates((prev) => prev.map((g) => (g.id === id ? { ...g, config, error: '当前工作区有工作流在执行，请等它结束后再启动' } : g)))
      return
    }
    const selectedProjects = config.projects.filter((p) => p.selected)
    // Spec §8: the run belongs to the session the gate was OPENED in (LaunchGateState.sessionId,
    // captured at open-time — see its P1-6 doc above), not necessarily whichever session is active
    // right now at confirm-time. Falls back to the current activeSessionId if the gate somehow has
    // none (shouldn't happen in practice — every gate is created with `sid` — but keeps this total).
    const ownerSessionId = launchGates.find((g) => g.id === id)?.sessionId ?? sessions.activeSessionId
    const cfg: LaunchStartConfig = {
      workspacePath: wsPath,
      workflowId: config.selectedWorkflowId,
      projects: selectedProjects.map((p) => ({ name: p.name, provider: p.provider, model: p.model })),
      supplement: config.supplement,
      seed: config.seed,
      sessionId: ownerSessionId,
      // Interactive stage/hook choices from the gate (skip unchecked, per-stage provider/model override).
      stages: config.stageChoices,
      hooks: config.hookChoices,
    }
    // Mirror the user's latest edits immediately + clear any stale error from a prior failed attempt
    // (the card stays in its active/non-frozen render until run2.start resolves below).
    setLaunchGates((prev) => prev.map((g) => (g.id === id ? { ...g, config, error: undefined } : g)))
    const sid = sessions.activeSessionId
    const createdTs = launchGates.find((g) => g.id === id)?.ts
    // 对话式工作流(2026-07-30):启动不再自动跑完整个工作流,而是把配置固化成 session 上的 WorkflowSessionState,
    // 进入"阶段0对话态"(顶部 ribbon + 下一步驱动)。执行尾段在推进到扇出阶段时才由 workflow:advance 启动。
    void window.forge.workflowEnter(cfg).then(() => {
      const workflowName = config.workflows.find((w) => w.id === config.selectedWorkflowId)?.name ?? config.selectedWorkflowId
      const decidedAt = Date.now()
      const frozen: LaunchGateFrozen = {
        workflowName,
        projects: selectedProjects.map((p) => p.name),
        supplement: config.supplement,
        decidedAt,
      }
      // Freezes in place — becomes a read-only record in the timeline.
      setLaunchGates((prev) => prev.map((g) => (g.id === id ? { ...g, config, frozen } : g)))
      // P1-5: persist the frozen record onto the session (same id as this gate) so it survives
      // reload/session-switch — reuses the existing synthetic-ChatMessage + appendMessage/broadcast
      // path (see chatAppendLaunchGate), not a new storage layer.
      if (sid) {
        void window.forge.chatAppendLaunchGate?.({
          workspacePath: wsPath,
          sessionId: sid,
          id,
          ts: new Date(createdTs ?? decidedAt).toISOString(),
          workflowName,
          projects: frozen.projects,
          supplement: frozen.supplement,
          decidedAt,
          seed: config.seed,
        })
      }
    }).catch((err) => {
      const message = err instanceof Error ? err.message : String(err ?? '启动失败，请重试')
      setLaunchGates((prev) => prev.map((g) => (g.id === id ? { ...g, config, error: message } : g)))
    })
  }, [wsPath, run2, run2Live, sessions.activeSessionId, launchGates])
  // 「⚡ 自动」auto-confirm: an auto-flagged gate (see onPickWorkflow) launches itself once, reusing
  // confirmLaunchGate wholesale (its run2Live guard + start + freeze/persist + error handling). Guarded
  // by a ref so a re-render never re-fires it; if the launch fails, confirmLaunchGate stamps the gate's
  // error (which clears `pending` → the card turns interactive) and the ref keeps it from auto-retrying,
  // so a failed auto-launch degrades to a normal manual gate the user can retry.
  const autoStartedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    for (const g of launchGates) {
      // Wait for the AI requirement summary (seedLoading) before auto-launching — else the run would
      // start with an empty 需求原文.
      if (g.auto && !g.seedLoading && !g.frozen && !g.error && !autoStartedRef.current.has(g.id)) {
        autoStartedRef.current.add(g.id)
        confirmLaunchGate(g.id, g.config)
      }
    }
  }, [launchGates, confirmLaunchGate])
  // 取消: drop the still-active gate entirely (no record left behind, matching PlanCard's 拒绝/deny —
  // a launch that never happened isn't worth a frozen entry).
  const cancelLaunchGate = useCallback((id: string) => {
    setLaunchGates((prev) => prev.filter((g) => g.id !== id))
  }, [])
  // P1-5: reconstruct frozen launch-gates persisted onto synthetic ChatMessages (see confirmLaunchGate /
  // chatAppendLaunchGate) — this is what makes a frozen gate survive reload/session-switch, since
  // `launchGates` local state above resets to [] on every mount. `config.workflows/selectedWorkflowId/
  // projects` are left empty/blank here: LaunchGateCard only reads them in its ACTIVE branch, and a
  // reconstructed record is always rendered frozen.
  const persistedLaunchGates = useMemo<LaunchGateState[]>(() => (
    chat.messages
      .filter((m): m is ChatMessage & { launchGate: NonNullable<ChatMessage['launchGate']> } => !!m.launchGate)
      .map((m) => {
        const g = m.launchGate
        const parsedTs = Date.parse(m.ts)
        return {
          id: m.id,
          ts: Number.isNaN(parsedTs) ? g.decidedAt : parsedTs,
          config: { seed: g.seed, workflows: [], selectedWorkflowId: '', projects: [], supplement: g.supplement },
          frozen: { workflowName: g.workflowName, projects: g.projects, supplement: g.supplement, decidedAt: g.decidedAt },
        }
      })
  ), [chat.messages])

  // 每个 provider 在**这条会话**里最近一次上报的上下文用量 —— 画在 IDs 面板里那个 provider 的
  // 主 Agent 行旁边。上下文是**跟会话走**的,所以它显示在会话自己的面板里。
  //
  // ★★2026-09-16 输入框里那枚圆环撤掉了(用户:「我用 opus 你显示 200k,太不准了」),
  //  但**这一处保留**(用户:「ids 面板里的不能去掉呀」)。两处不是同一件事:
  //  圆环是「还装得下吗」——要一个可信的百分比才有意义,而窗口大小各家口径不一;
  //  这一行是「这个 agent 在这条会话里烧了多少」——**只报原始 token 数,不算百分比**,
  //  而原始数就是 CLI 自己报的,没有推算成分。所以它留得住,圆环留不住。
  const usageByProvider = useMemo(() => {
    const out: Record<string, ContextUsage> = {}
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      const m = chat.messages[i]
      if (m.who === 'ai' && m.provider && m.usage?.used && !out[m.provider]) out[m.provider] = m.usage
    }
    return out
  }, [chat.messages])

  // Merge: a persisted (message-backed) gate wins over a same-id local entry — once confirmLaunchGate's
  // chatAppendLaunchGate round-trips back into chat.messages, the local copy is redundant. Gates still
  // ACTIVE (not yet confirmed) only exist in local state and pass through untouched — EXCEPT: `launchGates`
  // is component-level state that outlives any single session (it doesn't reset on session switch), so an
  // active gate must also be scoped to the session it was opened in (P1-6) or it bleeds into whichever
  // session happens to be active later. Frozen/persisted gates need no such filter — they already ride on
  // a session-scoped ChatMessage (chat.messages is refetched per sessions.activeSessionId).
  const mergedLaunchGates = useMemo<LaunchGateState[]>(() => {
    const persistedIds = new Set(persistedLaunchGates.map((g) => g.id))
    return [
      ...persistedLaunchGates,
      ...launchGates.filter((g) => !persistedIds.has(g.id) && g.sessionId === sessions.activeSessionId),
    ]
  }, [persistedLaunchGates, launchGates, sessions.activeSessionId])

  // P3-4: reconstruct frozen run-cards persisted onto synthetic ChatMessages (see freezeRunCard /
  // chatAppendRunCard below) — same reload-survival mechanism as persistedLaunchGates above.
  const persistedRunCards = useMemo<FrozenRunCard[]>(() => (
    chat.messages
      .filter((m): m is ChatMessage & { runCard: NonNullable<ChatMessage['runCard']> } => !!m.runCard)
      .map((m) => m.runCard)
  ), [chat.messages])
  // Merge: a persisted (message-backed) frozen record wins over a same-id local one, same dedup
  // reasoning as mergedLaunchGates. resolvedRunCards itself needs no session filter here — it only
  // ever gains an entry via freezeRunCard, which (below) only fires from a card the user could
  // actually see, i.e. already gated to the owning session by run2StateForTab.
  const mergedRunCards = useMemo<FrozenRunCard[]>(() => {
    const persistedIds = new Set(persistedRunCards.map((r) => r.id))
    return [...persistedRunCards, ...resolvedRunCards.filter((r) => !persistedIds.has(r.id))]
  }, [persistedRunCards, resolvedRunCards])
  // Spec §8 / mirrors liveRunForTab above (line ~279): a run2 run belongs to the session that started
  // it — its gate/auth/question/doubt/failure cards must only appear in THAT session's tab, not
  // whichever tab happens to be in front when the run raises one (the same "画着图呢，A 的权限门跳到 C"
  // class of bug the old orchestrator already guards against). A run with no sessionId (legacy /
  // started via a non-gate channel that never threaded one through) shows anywhere in the workspace.
  // Deferred fix (P2-2): also reused above (~line 1151) to gate the 执行 tab BUTTON itself — unlike
  // `run2Live` (running/awaiting only), this stays non-null through ok/failed too (the controller's
  // `lastState` is retained per workspace after the run ends), so the tab remains clickable to review
  // a finished/failed run instead of vanishing the moment it completes. It only goes null again once
  // this session has no run2 state of its own — i.e. on switching to a session that never started one
  // (a session-scoped run for another session, or none at all) — which is exactly when the tab should
  // hide. A brand-new run in this same session simply replaces `run2.state` (new runId), so the tab
  // just keeps showing the latest run — never both stuck open AND stale.
  // #3 (session-scoping leak): a run belongs to the session that started it — the LIVE 执行 panel must
  // show ONLY in that session's tab. The old guard treated a MISSING sessionId as "show in every session"
  // (`!run2.state.sessionId || …`), so an unscoped run (an old disk-resumed one, or a non-gate raw start)
  // leaked its whole workflow UI into every tab — the reported "切到会话B还是会话A的工作流". Strict now:
  // no sessionId, or a different session → not this tab. Resumed runs are given a sessionId on resume
  // (attribute-on-resume, see run2Handlers/manager.resumeFromDisk) so they stay visible in their session.
  const run2StateForTab = run2.state && run2.state.sessionId && run2.state.sessionId === sessions.activeSessionId
    ? run2.state
    : null
  // #3 (right-panel leak): the 执行 pane belongs to the run's OWNING session. `activeTab` is set to
  // 'exec' when a run starts (effect above) and is plain component state that does NOT reset on a
  // session switch — so after switching to a session that does NOT own the run, the 执行 tab BUTTON
  // correctly falls back to 概览 (gated on run2StateForTab) yet the PANE kept rendering the
  // workspace-level run2 (the reported "切会话右侧还是那个工作流；只有切工作区才有用"). Derive the
  // tab actually shown: downgrade a stuck 'exec' to 概览/代理 when this session doesn't own the run.
  // Derived (not a setState) so switching BACK to the owning session restores 执行 automatically.
  // 对话式工作流:即便没有 live run(run2StateForTab 为 null),只要本会话在工作流里,「执行」tab 也要
  // 保持有效(渲染合成的只读进度面板),不降级回概览。
  const effectiveTab: TabId = activeTab === 'exec' && !run2StateForTab && !activeWorkflow ? 'agents' : activeTab
  // Stamp each newly-seen run2 inbox event's arrival time once — mirrors LaunchGateState's `ts =
  // Date.now()` stamped once at creation — so toRunCardEntries keeps a card's timeline position stable
  // across re-renders. Mutated directly on the ref (idempotent: only ever fills in a MISSING id) rather
  // than via setState, since it's a pure ordering cache that shouldn't itself trigger a re-render;
  // toRunCardEntries falls back to inbox array order for any not-yet-stamped id regardless (runCards.ts).
  for (const e of run2StateForTab?.inbox ?? []) {
    if (!(e.id in runCardFirstSeenRef.current)) runCardFirstSeenRef.current[e.id] = Date.now()
  }
  // ★按真实输入 memo(inbox / 已冻结的卡),否则每次渲染都是新数组 → liveWindow 次次重算。
  //  firstSeen 是上面刚补齐的 ref,inbox 一来新 id 本身就会换引用,不会拿到漏戳的旧值。
  const runCardInbox = run2StateForTab?.inbox ?? EMPTY_INBOX
  const runCardEntries = useMemo(
    () => toRunCardEntries(runCardInbox, mergedRunCards, runCardFirstSeenRef.current),
    [runCardInbox, mergedRunCards],
  )
  // 返工反馈:用户在某阶段门上「打回并补充」后,该阶段会重跑,但对话区在阶段跑完重抬门之前不产生任何 inbox
  // 事件,用户「感觉不到新一轮在跑」。这里从 machine 派生一张瞬态「重新XXX中」运行卡(某阶段 running 且
  // round>=1 = 一次重跑,而非首跑),阶段完成状态转 awaiting/done 后条件不再成立,卡片自动消失。永不持久化。
  const reworkRunning = (() => {
    const m = run2StateForTab?.machine
    if (!m || run2StateForTab?.status !== 'running') return null
    const st = m.stages.find((s) => s.status === 'running' && s.round >= 1)
    if (!st) return null
    return { key: st.key, name: m.plan.stages.find((p) => p.key === st.key)?.name ?? st.key }
  })()
  const reworkKey = reworkRunning?.key
  const reworkName = reworkRunning?.name
  const allRunCardEntries = useMemo(
    () => reworkKey != null
      ? [...runCardEntries, { kind: 'run-card' as const, id: `rerunning:${reworkKey}`, ts: Number.MAX_SAFE_INTEGER, rerunning: { stageName: reworkName ?? reworkKey } }]
      : runCardEntries,
    [runCardEntries, reworkKey, reworkName],
  )
  // The stage-review gate (non-finalize) currently awaiting a decision in THIS session, if any. Its
  // presence flips the composer into "supplement" mode so a message typed in the main box feeds the
  // workflow (打回本阶段 + 补充说明 rerun) rather than silently starting an unrelated chat — unless the
  // user dismissed it (dismissedGateId) to send a plain chat instead. run2StateForTab is already scoped
  // to the run's owning session (#3), so this never arms for a gate the user can't see.
  const awaitingStageGate = (run2StateForTab?.inbox ?? []).find(
    (e): e is Extract<RunEvent, { kind: 'gate' }> => e.kind === 'gate' && !e.finalize,
  ) ?? null
  const supplementGate = awaitingStageGate && dismissedGateId !== awaitingStageGate.id ? awaitingStageGate : null
  // Resolving a run2 event (gate advance/redo/jumpBack, or a lane authorize/deny/answer/retry/…) both
  // dispatches the decision to run2 AND freezes the card in place — mirrors confirmLaunchGate's
  // freeze-then-persist pattern, except synchronous (resolveGate/resolveLane fire-and-forget rather
  // than return a promise to await first).
  const freezeRunCard = useCallback((event: RunEvent, decision: string) => {
    const at = Date.now()
    const ts = runCardFirstSeenRef.current[event.id] ?? at
    const frozen: FrozenRunCard = {
      // freezeRunCard is only ever called for a resolvable event (gate/auth/question/doubt/failure) —
      // never an informational 'answer' — so the cast is safe (FrozenRunCard.kind excludes 'answer').
      id: event.id, kind: event.kind as FrozenRunCard['kind'], stageKey: event.stageKey,
      title: captureRunCardTitle(event), decision, at, ts,
      // P4-3: only meaningful for kind 'gate' — preserved into the frozen record so RunEventCard
      // still labels it "收尾确认" (not "阶段评审") once the live event is gone from inbox.
      finalize: event.kind === 'gate' ? event.finalize : undefined,
      // Improvement ①: preserve the gate's artifact refs (e.g. design.md) so the resolved card can
      // still open the full doc after the live event is gone from inbox / after reload.
      docs: event.kind === 'gate' ? event.docs : undefined,
      // #6: preserve the gate's stage name so a reloaded resolved gate keeps its 技术方案设计 title.
      stageName: event.kind === 'gate' ? event.stageName : undefined,
    }
    setResolvedRunCards((prev) => (prev.some((r) => r.id === frozen.id) ? prev : [...prev, frozen]))
    // Spec §8: persist to the run's OWNING session (run2.state.sessionId), NOT necessarily whatever
    // is active right now — the card must land on the record of the session that started the run even
    // if it's somehow resolved while a different tab is in front. Falls back to activeSessionId for a
    // legacy/sessionId-less run (see run2StateForTab above).
    const sid = run2.state?.sessionId ?? sessions.activeSessionId
    if (wsPath && sid) {
      void window.forge.chatAppendRunCard?.({
        workspacePath: wsPath, sessionId: sid, ts: new Date(ts).toISOString(), runCard: frozen,
      })
    }
  }, [wsPath, run2.state?.sessionId, sessions.activeSessionId])
  const onRunGate = useCallback((eventId: string, d: GateDecision) => {
    const event = run2.state?.inbox.find((e) => e.id === eventId)
    run2.resolveGate(eventId, d)
    if (event) freezeRunCard(event, describeGateDecision(d))
  }, [run2, freezeRunCard])
  const onRunLane = useCallback((eventId: string, d: LaneDecision) => {
    const event = run2.state?.inbox.find((e) => e.id === eventId)
    run2.resolveLane(eventId, d)
    if (event) freezeRunCard(event, describeLaneDecision(d))
  }, [run2, freezeRunCard])
  // Deferred fix (P4-3): RunExecPanel's 终止 button used to call run2.abort() directly. abort()
  // force-settles (resolveGate/resolveLane's settleAll) any pending gate/auth/question/doubt/failure
  // event and DROPS it from inbox server-side — bypassing onRunGate/onRunLane above entirely, so no
  // freezeRunCard ever runs. Result: whatever card was pending just vanishes from the chat timeline
  // with no trace the run was even interrupted there. Fix: persist a single frozen "运行已终止"
  // marker into the run's OWNING session (same freezeRunCard pattern) the instant 终止 is clicked —
  // BEFORE calling run2.abort() — rather than trying to infer "was this abort?" from the terminal
  // state afterwards: a plain abort and a genuine stage failure both land on status 'failed' with no
  // distinguishing field (see controller.ts `this.status = this.aborted ? 'failed' : …`), so the
  // click itself is the only reliable signal. Deduped by runId (abortedRunIdsRef) so a double-click
  // before the button disappears, or any re-render, never persists it twice.
  const abortedRunIdsRef = useRef<Set<string>>(new Set())
  const handleRunAbort = useCallback(() => {
    const st = run2.state
    const runId = st?.machine?.plan?.runId
    if (runId && !abortedRunIdsRef.current.has(runId)) {
      abortedRunIdsRef.current.add(runId)
      const at = Date.now()
      const frozen: FrozenRunCard = {
        id: `abort-${runId}`,
        kind: 'aborted',
        stageKey: st!.machine.stages[st!.machine.currentIndex]?.key ?? '',
        title: '运行已终止',
        decision: '用户终止运行',
        at,
        ts: at,
      }
      setResolvedRunCards((prev) => (prev.some((r) => r.id === frozen.id) ? prev : [...prev, frozen]))
      // Spec §8 / mirrors freezeRunCard above: persist to the run's OWNING session, not necessarily
      // whatever tab is active right now.
      const sid = st!.sessionId ?? sessions.activeSessionId
      if (wsPath && sid) {
        void window.forge.chatAppendRunCard?.({
          workspacePath: wsPath, sessionId: sid, ts: new Date(at).toISOString(), runCard: frozen,
        })
      }
    }
    run2.abort()
  }, [run2, wsPath, sessions.activeSessionId])

  // ①汇总: append the "本次运行总结" chat card to the run's OWNING session exactly once, the instant the
  // run reaches terminal 'ok' carrying a summary (the controller sets state.summary BEFORE the finalize
  // gate — see controller.ts's buildRunSummary — so this fires for both temp-branch runs and
  // no-temp-branch runs alike). Effect-driven (not a click handler like handleRunAbort) because
  // completion isn't a user action.
  //
  // Gated on run2StateForTab, NOT the workspace-global run2.state: run2.state is retained per-WORKSPACE
  // (manager keeps the last run's terminal state), so keying off it would (a) DISPLAY the card in
  // whatever session is in front — mergedRunCards feeds the timeline unfiltered — and (b) write it while
  // a DIFFERENT session is active, where persistedRunCards (the ACTIVE session's messages) can't see the
  // owning session's card and so can't dedupe it. run2StateForTab is non-null only when the owning
  // session is the active one (or the run has no sessionId) — the exact same §8 scoping every other
  // frozen run-card already relies on (freezeRunCard/handleRunAbort only ever fire from the visible
  // owning session). The two renderer guards below (ref + persistedRunCards) then cover the common
  // remount case; the remaining fresh-ref-before-chatHistory-loads race is closed server-side —
  // chatAppendRunCard is idempotent by id (handlers.ts), so a lost race just re-writes the same line
  // once, never twice.
  const summaryCardedRunIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const st = run2StateForTab
    if (!st || st.status !== 'ok' || !st.summary) return
    const runId = st.machine?.plan?.runId
    if (!runId || summaryCardedRunIdsRef.current.has(runId)) return
    const cardId = `summary-${runId}`
    if (persistedRunCards.some((r) => r.id === cardId)) { summaryCardedRunIdsRef.current.add(runId); return }
    summaryCardedRunIdsRef.current.add(runId)
    const at = Date.now()
    const frozen: FrozenRunCard = {
      id: cardId, kind: 'summary', stageKey: '__summary__', title: '', body: st.summary, decision: '', at, ts: at,
    }
    setResolvedRunCards((prev) => (prev.some((r) => r.id === frozen.id) ? prev : [...prev, frozen]))
    const sid = st.sessionId ?? sessions.activeSessionId
    if (wsPath && sid) {
      void window.forge.chatAppendRunCard?.({
        workspacePath: wsPath, sessionId: sid, ts: new Date(at).toISOString(), runCard: frozen,
      })
    }
  }, [run2StateForTab, wsPath, sessions.activeSessionId, persistedRunCards])

  // #8:代码CR 阶段完成时,贴一张持久「代码CR 结果」卡(multi-lens 报告)。删阶段门后 CR 结论没地方看,
  // 用户反馈"执行完了就完了"。与总结卡同机制(FrozenRunCard + chatAppendRunCard 幂等),但不等 status==='ok',
  // CR 一完成(state.reviewReports 出现该阶段)就贴,不必等到整轮结束。
  const reviewCardedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const st = run2StateForTab
    const runId = st?.machine?.plan?.runId
    if (!st || !runId || !st.reviewReports) return
    for (const [stageKey, report] of Object.entries(st.reviewReports)) {
      if (!report?.trim()) continue
      const cardId = `review-${runId}-${stageKey}`
      if (reviewCardedRef.current.has(cardId)) continue
      if (persistedRunCards.some((r) => r.id === cardId)) { reviewCardedRef.current.add(cardId); continue }
      reviewCardedRef.current.add(cardId)
      const at = Date.now()
      const frozen: FrozenRunCard = { id: cardId, kind: 'review', stageKey, title: '', body: report, decision: '', at, ts: at }
      setResolvedRunCards((prev) => (prev.some((r) => r.id === frozen.id) ? prev : [...prev, frozen]))
      const sid = st.sessionId ?? sessions.activeSessionId
      if (wsPath && sid) {
        void window.forge.chatAppendRunCard?.({ workspacePath: wsPath, sessionId: sid, ts: new Date(at).toISOString(), runCard: frozen })
      }
    }
  }, [run2StateForTab, wsPath, sessions.activeSessionId, persistedRunCards])

  // Hook 输出进对话:每当一个工作流 hook 微代理产出结果(outcomes 里 laneId 以 "hook:" 开头),就贴一张
  // 持久「插件 · HOOK」卡到对话里(title=hook 名、body=它的输出)——让 hook 的产出出现在左侧对话,而不是只
  // 藏在右侧 HookNode。与 summary/review 卡同机制(FrozenRunCard + chatAppendRunCard 幂等),按 laneId 逐个贴。
  const hookCardedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const st = run2StateForTab
    const runId = st?.machine?.plan?.runId
    if (!st || !runId) return
    const hooks = st.machine.plan.hooks ?? []
    for (const [laneId, outs] of Object.entries(st.outcomes)) {
      if (!laneId.startsWith('hook:')) continue
      const outcome = outs[0]
      if (!outcome) continue
      const cardId = `hook-${runId}-${laneId}`
      if (hookCardedRef.current.has(cardId)) continue
      if (persistedRunCards.some((r) => r.id === cardId)) { hookCardedRef.current.add(cardId); continue }
      hookCardedRef.current.add(cardId)
      const name = hooks.find((h) => `hook:${h.id}` === laneId)?.name ?? laneId.slice(5)
      const body = outcome.status === 'ok'
        ? (outcome.result?.summary || '（hook 已完成，无输出）')
        : `⚠️ hook 执行未成功：${outcome.error || '未知错误'}`
      const at = Date.now()
      const frozen: FrozenRunCard = { id: cardId, kind: 'hook', stageKey: laneId, title: name, body, decision: '', at, ts: at }
      setResolvedRunCards((prev) => (prev.some((r) => r.id === frozen.id) ? prev : [...prev, frozen]))
      const sid = st.sessionId ?? sessions.activeSessionId
      if (wsPath && sid) {
        void window.forge.chatAppendRunCard?.({ workspacePath: wsPath, sessionId: sid, ts: new Date(at).toISOString(), runCard: frozen })
      }
    }
  }, [run2StateForTab, wsPath, sessions.activeSessionId, persistedRunCards])

  // Clear any pending debounce write timer on unmount.
  useEffect(() => () => { if (writeTimer.current) clearTimeout(writeTimer.current) }, [])

  // Read-only imported session: load full history via sessionImportRead (not chatHistory).
  // Permission mode is remembered PER SESSION. When the active session changes (switch/create),
  // restore its saved mode into the composer selection; absent = default 'auto'. Only touches the
  // permission facet — agent/model stay as seeded.
  // Per-session permission is restored by the unified selection effect above (on session switch).
  const activePerm = activeSession?.permissionMode ?? DEFAULT_PERMISSION_MODE
  // 浏览器开关:和 activePerm 并排,持久化时用它判断「这次选择是否真的变了」(见下方 onSelectionChange)。
  const activeBrowserUse = activeSession?.browserUse ?? DEFAULT_BROWSER_USE
  // codex 快速档:会话级设置,直接落盘(主进程广播回来后 activeSession.fast 就是新值,chip 跟着变)。
  const onFastChange = useCallback((on: boolean) => {
    const sid = sessions.activeSessionId
    if (wsPath && sid) void window.forge.sessionSetFast?.({ workspacePath: wsPath, sessionId: sid, fast: on })
  }, [wsPath, sessions.activeSessionId])
  // 推理强度:同样是会话级设置,直接落盘;undefined = 回到默认(不传参数)
  const onEffortChange = useCallback((e: import('@shared/effort').Effort | undefined) => {
    const sid = sessions.activeSessionId
    if (wsPath && sid) void window.forge.sessionSetEffort?.({ workspacePath: wsPath, sessionId: sid, effort: e ?? null })
  }, [wsPath, sessions.activeSessionId])
  // D1(图2修复):执行阶段把 run2 的 liveLanes 镜像到对话区(下方 WorkflowExecBlock)。
  const execLanes = useMemo(() => {
    const st = run2.state
    if (!st || activeWorkflow?.phase !== 'executing') return []
    const hooks = st.machine.plan.hooks ?? []
    return Object.entries(st.liveLanes).map(([laneId, l]) => {
      // A live hook lane (laneId "hook:<id>") should read by its plugin NAME in the conversation mirror,
      // not the raw "hook:<id>" stageKey — so a running hook shows as "当前时间 执行中…" inline instead of
      // looking like a mystery lane (part of surfacing hooks in the conversation, not just the右侧面板).
      const hookName = laneId.startsWith('hook:') ? hooks.find((h) => `hook:${h.id}` === laneId)?.name : undefined
      return { laneId, label: hookName ?? l.project ?? l.stageKey, stageName: l.stageKey, state: l.state, activity: l.activity }
    })
  }, [run2.state, activeWorkflow?.phase])
  // 停在对话阶段时,把 composer 的 provider/model/权限偏置到当前阶段配置(切阶段即"换挡")。切阶段
  // (currentIndex/phase 变化)会重跑;value-equal 短路避免无谓 re-render。用户手动切 provider 不会被
  // 覆盖(依赖项不含 selection,且只在阶段变化时触发)。
  useEffect(() => {
    if (!wsPath) return
    const wf = activeWorkflow
    if (!wf || wf.phase !== 'chatting') return
    const stage = wf.stages[wf.currentIndex]
    if (!stage) return
    // 工作流阶段配置里没有浏览器档这一维(只有权限档) —— 切阶段时沿用当前浏览器档,不跟着阶段
    // 重置,否则用户刚打开的浏览器开关会在换阶段的瞬间被悄悄关掉。
    // ★★取值一定是 activeBrowserUse(活动会话自己落盘的值),不能是 `selection?.browserUse`:
    //  这个效果也会在【切会话】时触发(依赖项里有 activeSession?.id),而切会话那一刻 `selection`
    //  还是闭包里上一个会话的旧值 —— 用它会把 A 会话的浏览器档写进刚切过去的 B 会话的 composer,
    //  那条假值还会被当场发出去,且从未落盘,下次再切一轮又悄悄消失,很难查。
    const next = { agentId: stage.provider, modelId: stage.model, permissionMode: (stage.permissionMode ?? DEFAULT_PERMISSION_MODE), browserUse: activeBrowserUse }
    selForRef.current = { ws: wsPath, sid: sessions.activeSessionId }
    setSelection(prev => (prev && prev.agentId === next.agentId && prev.modelId === next.modelId && prev.permissionMode === next.permissionMode && prev.browserUse === next.browserUse ? prev : next))
  }, [activeWorkflow?.currentIndex, activeWorkflow?.phase, activeSession?.id, wsPath, sessions.activeSessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  // D3/D4:推进的可编辑草稿(跨 provider 的交接稿 / 进执行前的每项目简报)。null = 无待确认草稿。
  const [advanceDraft, setAdvanceDraft] = useState<{ mode: 'handoff' | 'briefs'; handoff: string; briefs: Record<string, string>; loading: boolean; warn?: string; skip?: Record<string, boolean> } | null>(null)
  const onWorkflowAdvance = useCallback(() => {
    const wf = activeWorkflow
    if (!wsPath || !sessions.activeSessionId || !wf) return
    const cur = wf.stages[wf.currentIndex]
    const nxt = wf.stages[wf.currentIndex + 1]
    const sid = sessions.activeSessionId
    // 收尾,或"同 provider 的下一个对话阶段"→ 直接推进,不打断。
    if (!nxt || (nxt.scope !== 'per-project' && nxt.provider === cur?.provider)) {
      void window.forge.workflowAdvance({ workspacePath: wsPath, sessionId: sid }); return
    }
    // 进入执行(扇出)→ 每项目可编辑任务简报。预填 = 蒸馏本会话对话(需求评审 + 技术方案设计两阶段
    // 达成的结论,以最新为准),而非原始需求那一句话 —— 否则扇出的 agent 只拿到最初一句、不知道方案定了
    // 什么,技术方案白做。蒸馏期间 loading,拿到后填进每个项目(用户再逐项目编辑);失败回退原 seed
    // (不劣于旧行为)。
    if (nxt.scope === 'per-project') {
      // Change 2(doc-as-contract):进代码开发前,每项目简报预填 = 技术方案文档里该项目那一节(而非盲蒸馏)。
      // 缺文档 → 警告 + 回退到蒸馏摘要(不劣于旧行为,但提醒用户编码 agent 拿不到完整方案)。
      const empty: Record<string, string> = {}
      for (const p of wf.projects) empty[p.name] = ''
      setAdvanceDraft({ mode: 'briefs', handoff: '', briefs: empty, loading: true, warn: undefined })
      const names = wf.projects.map((p) => p.name)
      // #2:某项目本次无需改动 → 默认勾"跳过"(不启动它的 lane,省 token)。判据:该项目那节为空,或明确写了
      // "无需改动/不需要开发"。用户仍可在卡片上手动改。
      const noWork = (t: string) => !t.trim() || /无需改动|不需要开发|无需开发|无改动|不需修改|no\s*change/i.test(t)
      const fillEach = (per: Record<string, string>, warn?: string) => setAdvanceDraft((d) => {
        if (!d || d.mode !== 'briefs') return d
        const briefs: Record<string, string> = {}
        const skip: Record<string, boolean> = {}
        for (const p of wf.projects) { briefs[p.name] = per[p.name] ?? ''; skip[p.name] = noWork(briefs[p.name]) }
        return { ...d, briefs, loading: false, warn, skip }
      })
      const distillFallback = (warn: string) =>
        Promise.resolve(window.forge.chatSummarizeRequirement?.({ workspacePath: wsPath, sessionId: sid, agent: cur?.provider ?? '', model: cur?.model ?? '' }))
          .then((sum: string | undefined) => {
            const text = (sum && sum.trim()) ? sum.trim() : (wf.seed ?? '')
            const per: Record<string, string> = {}
            for (const n of names) per[n] = text
            fillEach(per, warn)
          })
          .catch(() => { const per: Record<string, string> = {}; for (const n of names) per[n] = wf.seed ?? ''; fillEach(per, warn) })
      void Promise.resolve(window.forge.workflowPrepareBriefs?.({ workspacePath: wsPath, stageKey: cur?.key ?? 'design', projects: names }))
        .then((res) => {
          if (res?.docExists) {
            // 用每项目那一节预填;文档里没有某项目的节 → 该项目留空提示用户补(编码 agent 仍会读整份文档)。
            fillEach(res.sections ?? {}, undefined)
          } else {
            void distillFallback('⚠ 未找到技术方案文档(forge-docs)，编码 agent 将拿不到完整方案。已用对话摘要预填，建议先补出方案或逐项目写清任务。')
          }
        })
        .catch(() => { void distillFallback('⚠ 读取技术方案文档失败,已用对话摘要预填。') })
      return
    }
    // 跨 provider 的对话阶段推进 → 由"当前"provider 蒸馏交接稿,用户可编辑。
    setAdvanceDraft({ mode: 'handoff', handoff: '', briefs: {}, loading: true })
    void Promise.resolve(window.forge.chatSummarizeRequirement?.({ workspacePath: wsPath, sessionId: sid, agent: cur?.provider ?? '', model: cur?.model ?? '' }))
      .then((sum: string | undefined) => setAdvanceDraft((d) => (d && d.mode === 'handoff' ? { ...d, handoff: (sum && sum.trim()) ? sum.trim() : '', loading: false } : d)))
      .catch(() => setAdvanceDraft((d) => (d && d.mode === 'handoff' ? { ...d, loading: false } : d)))
  }, [wsPath, sessions.activeSessionId, activeWorkflow])
  const confirmAdvanceDraft = useCallback(() => {
    if (!wsPath || !sessions.activeSessionId || !advanceDraft) return
    const payload: { workspacePath: string; sessionId: string; handoffText?: string; briefs?: Record<string, string>; skip?: string[] } = { workspacePath: wsPath, sessionId: sessions.activeSessionId }
    if (advanceDraft.mode === 'handoff') payload.handoffText = advanceDraft.handoff
    else {
      payload.briefs = advanceDraft.briefs
      // #2:勾了"跳过"的项目不进执行(至少保留一个,全跳过就当作不跳,交给用户)。
      const skip = Object.entries(advanceDraft.skip ?? {}).filter(([, v]) => v).map(([k]) => k)
      if (skip.length && skip.length < Object.keys(advanceDraft.briefs).length) payload.skip = skip
    }
    void window.forge.workflowAdvance(payload)
    setAdvanceDraft(null)
  }, [wsPath, sessions.activeSessionId, advanceDraft])
  const onWorkflowExit = useCallback(() => {
    if (!wsPath || !sessions.activeSessionId) return
    setAdvanceDraft(null)
    void window.forge.workflowExit({ workspacePath: wsPath, sessionId: sessions.activeSessionId })
  }, [wsPath, sessions.activeSessionId])
  // 执行尾段 run 走到终态(ok/failed,含 finalize 合并/丢弃已决)→ 把工作流置 done,ribbon 不再卡"执行中"。
  useEffect(() => {
    const wf = activeWorkflow
    if (!wf || wf.phase !== 'executing') return
    const st = run2.state
    if (!st || st.machine?.plan?.runId !== wf.runId) return
    if ((st.status === 'ok' || st.status === 'failed') && wsPath && sessions.activeSessionId) {
      void window.forge.workflowFinish({ workspacePath: wsPath, sessionId: sessions.activeSessionId })
    }
  }, [activeWorkflow?.phase, activeWorkflow?.runId, run2.state?.status, run2.state?.machine?.plan?.runId, wsPath, sessions.activeSessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Imported history: loaded for BOTH a pure read-only imported session AND a session that was
  // "基于此历史继续" (writable but still carries `external`), so the continued chat can show the
  // imported history above a divider — the user keeps the original context inline.
  const [roMessages, setRoMessages] = useState<ChatMessage[]>([])
  useEffect(() => {
    const s = activeSession
    if (!s?.external || !wsPath) { setRoMessages([]); return }
    let live = true
    void window.forge.sessionImportRead({
      source: s.external.source,
      externalId: s.external.externalId,
      cwd: wsPath,
      filePaths: s.external.filePaths,
      title: s.title,
      // 以下四个字段为占位值：readSession 实际只用 source/externalId/cwd/filePaths 定位文件，
      // startedAt/lastTs/messageCount/hasBody 在此处不影响读取行为。
      startedAt: 0,
      lastTs: 0,
      messageCount: 0,
      hasBody: true,
    }).then((msgs: import('@shared/types').ImportedMessage[]) => {
      if (live) setRoMessages(msgs.map(importedToChat))
    })
    return () => { live = false }
  }, [activeSession, wsPath])

  // Which messages to render. Read-only imported session → imported history only. A continued session →
  // imported history (above a divider) + the live conversation. A plain session → live conversation.
  const isReadOnlySession = !!activeSession?.readonly
  const isContinuedSession = !!activeSession?.continuedFrom
  const importedHistory = (isReadOnlySession || isContinuedSession) ? roMessages : []
  const liveMessages = isReadOnlySession ? EMPTY_MESSAGES : chat.messages
  const visibleMessages = useMemo(
    () => (importedHistory.length ? [...importedHistory, ...liveMessages] : liveMessages),
    [importedHistory, liveMessages],
  )

  /**
   * 当前这条对话一次渲染多少条。★★这里原来是**整条时间线一次性 map 出来** —— 用户 2026-10-03
   *  报的「点开会话都要加载一下」就是它:实测一个 1.2MB 的真会话(98 条消息 / 238 张工具卡)
   *  一次渲染约 700ms,主线程全程堵死。导入的历史(MessageStream)一直是窗口化的,
   *  偏偏天天在用的当前对话漏了(见 timelineWindow.ts)。
   * ★换会话要重置回默认窗口,否则在长会话里点开过「加载更早」,切到别的会话还按那个大窗口渲染。
   */
  const [shownCount, setShownCount] = useState(LIVE_WINDOW)
  useEffect(() => { setShownCount(LIVE_WINDOW) }, [sessions.activeSessionId, wsPath])
  // ⌘F 跳到一条还没渲染的旧消息:把窗口放大到包含它。下标是 visibleMessages 的(导入段在前)。
  const importedLen = importedHistory.length
  const liveLen = liveMessages.length
  const ensureShown = useCallback((index: number) => {
    const live = index - importedLen
    if (live >= 0) setShownCount(n => shownCountFor(liveLen, live, n))
  }, [importedLen, liveLen])
  /**
   * 大段工具输出点开时去哪儿取(见 chat/toolOutput.ts)。★按当前工作区 + 当前会话取 ——
   * 所以必须在这里提供,ToolBlock 自己不知道这两件事。
   */
  const toolOutputApi = useMemo(() => ({
    load: async (messageId: string, toolId: string): Promise<string> => {
      const sid = sessions.activeSessionId
      if (!wsPath || !sid) throw new Error('没有当前会话')
      const r = await window.forge.chatToolOutput({ workspacePath: wsPath, sessionId: sid, messageId, toolId })
      return r.output
    },
  }), [wsPath, sessions.activeSessionId])

  // ★进行中的共商区块(暂停/继续/结束在里面)和门一样,不许被「加载更早」收掉
  //  暂停的那场不占会话(R9),可能和一场新开的同时存在 —— 两场都要留着
  const liveCouncilKey = council.states.filter(s => s.status === 'running' || s.status === 'paused' || s.status === 'finalizing').map(s => s.id).join('\n')
  const liveCouncils = useMemo(() => new Set(liveCouncilKey ? liveCouncilKey.split('\n') : []), [liveCouncilKey])
  const liveWindow = useMemo(
    () => windowTimeline(buildTimeline(liveMessages, pending, chat.confirms, chat.plans, mergedLaunchGates, allRunCardEntries), shownCount, liveCouncils),
    [liveMessages, pending, chat.confirms, chat.plans, mergedLaunchGates, allRunCardEntries, shownCount, liveCouncils],
  )
  // rc3: each turn's computer-use log block sits right after that turn's reply (cuAnchor.ts), not at the tail
  const cuStream = useMemo(
    () => weaveCuTurns(liveWindow.visible, cuRemote ? [] : groupCuTurns(cu.log, cuUserTs(liveWindow.visible)), liveWindow.hiddenCount).items,
    [liveWindow, cuRemote, cu.log],
  )
  const cuOpen = useCuTurnOpen()

  // Text-fallback warning: show when this is a continued session that cannot use native --resume.
  // Native resume = same-source provider that supports --resume (claude/cursor/qoder).
  // Cross-provider continues, or codex/gemini sources, fall back to a text preamble (context may be lost).
  const cont = activeSession?.continuedFrom
  const willUseTextFallback = !!cont && !!selection && !(selection.agentId === cont.source && providerSupportsResume(cont.source))

  // Auto-scroll the chat to the bottom as messages stream in, so the latest AI output is
  // never hidden behind the composer. Sending a message (or the AI starting a new one) always
  // pins to the bottom; mid-stream deltas only follow when you're already near the bottom, so
  // scrolling up to read history isn't yanked back down.
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const prevLenRef = useRef(0)
  // A newly-opened launch gate isn't part of visibleMessages (it lives in mergedLaunchGates, merged into
  // the timeline separately), so the visibleMessages-length check below would never pin to it. Track the
  // gate count on its own and treat a new gate as a "must be seen" turn — otherwise clicking 开启工作流
  // drops the gate card in below the fold and the user has no idea anything happened.
  const prevGateLenRef = useRef(0)
  /**
   * 「加载更早」:更早的一批插在**上面**,人正在看的那条原地不动,接着往上滚就是新放出来的内容。
   * ★原来只改 shownCount —— 浏览器的滚动锚点挑中了顶上那颗按钮,按钮不动,于是看到的是新一批的
   *  最顶端,人得再往下滚回刚才的位置(用户原话:「本来往上滚动的」)。这里记下离底部的距离,
   *  布局完成后按它还原。
   */
  const loadAnchorRef = useRef<number | null>(null)
  const hiddenCount = liveWindow.hiddenCount
  const loadEarlier = useCallback(() => {
    if (hiddenCount <= 0 || loadAnchorRef.current !== null) return
    const el = scrollRef.current
    if (el) loadAnchorRef.current = el.scrollHeight - el.scrollTop
    setShownCount(n => n + LIVE_WINDOW_STEP)
  }, [hiddenCount])
  useLayoutEffect(() => {
    const el = scrollRef.current
    const fromBottom = loadAnchorRef.current
    if (!el || fromBottom === null) return
    el.scrollTop = el.scrollHeight - fromBottom
    loadAnchorRef.current = null
  }, [liveWindow])
  const onChatScroll = () => {
    const el = scrollRef.current
    if (!el) return
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    // 滚到顶部附近就自动放出更早的一批,不用每次去点。
    if (el.scrollTop < 240 && !isReadOnlySession) loadEarlier()
  }
  // AI 最后一条回复里建议的答复(见 suggestedReplies):点一下进输入框,不发送。
  const lastMsg = visibleMessages.at(-1)
  const canSuggest = !!lastMsg && lastMsg.who === 'ai' && !lastMsg.ext && !lastMsg.delegate && !chat.busy && !chat.streamingIds.has(lastMsg.id) && !archived && !isReadOnlySession
  const suggestions = useMemo(() => (canSuggest ? suggestedReplies(lastMsg!.text) : []), [canSuggest, lastMsg?.text])
  /**
   * 计划模式第二步:只读档里方案写完了,给一个「按方案执行」——
   * 点一下切到「自动(工作区)」并把这句话发出去,不用自己去切档再敲一遍。见 chat/planMode.ts。
   */
  const offerPlanRun = shouldOfferPlanRun({
    permissionMode: selection?.permissionMode ?? activePerm,
    busy: chat.busy || chat.queue.length > 0,
    lastMessage: lastMsg,
    streaming: !!lastMsg && chat.streamingIds.has(lastMsg.id),
    archived: !!archived,
    readOnlySession: isReadOnlySession,
  })
  /** 「额度用完」那一条上的「继续」:按当前选的代理 / 模型发一句「继续」。 */
  const continueAfterLimit = useCallback(() => {
    if (!selection) return
    const agent = providers.find(p => p.id === selection.agentId)
    chat.send({
      agent: selection.agentId, agentLabel: agent?.displayName ?? selection.agentId, model: selection.modelId,
      text: '继续', attachments: [], permissionMode: selection.permissionMode, browserUse: selection.browserUse,
      fast: activeSession?.fast, effort: activeSession?.effort,
    })
  }, [selection, providers, chat, activeSession?.fast, activeSession?.effort])
  const runPlan = useCallback(() => {
    const sid = sessions.activeSessionId
    if (!wsPath || !sid || !selection) return
    const agent = providers.find(p => p.id === selection.agentId)
    window.forge.sessionSetPermission?.({ workspacePath: wsPath, sessionId: sid, mode: 'auto' })
    setSelection({ ...selection, permissionMode: 'auto' })
    chat.send({
      agent: selection.agentId,
      agentLabel: agent?.displayName ?? selection.agentId,
      model: selection.modelId,
      text: PLAN_RUN_TEXT,
      attachments: [],
      permissionMode: 'auto',
      browserUse: selection.browserUse,
      fast: activeSession?.fast,
      effort: activeSession?.effort,
    })
  }, [wsPath, sessions.activeSessionId, selection, providers, chat, activeSession?.fast, activeSession?.effort])
  // 终端 / 日志面板把对话区顶矮时,原来停在底部的要继续停在底部,否则最新输出又被藏到下面。
  useEffect(() => {
    const el = scrollRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (stickRef.current) el.scrollTop = el.scrollHeight })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (visibleMessages.length > prevLenRef.current) stickRef.current = true   // new turn → pin to bottom
    if (mergedLaunchGates.length > prevGateLenRef.current) stickRef.current = true   // a new launch gate → pin
    prevLenRef.current = visibleMessages.length
    prevGateLenRef.current = mergedLaunchGates.length
    // rAF: wait for the new Markdown / think-block layout before measuring scrollHeight,
    // otherwise we scroll to a stale (too-short) height and the latest output stays hidden.
    if (stickRef.current) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
  }, [visibleMessages, mergedLaunchGates.length, chat.streamingIds, chat.plans.length, chat.confirms.length, pending.length])

  // Inspector worktree: switch which project's 变更/文件树 we show, or aggregate across all.
  // UNION of the live run's projects (first — their cwds are authoritative) and the workspace config's
  // projects, de-duped by cwd. A run that only touches some projects must not hide the others: an
  // override here collapsed a 2-project workspace to one project and dropped the 全部项目 option.
  const projects = useMemo(() => {
    const out: { name: string; cwd: string }[] = [...(run?.projects ?? [])]
    for (const p of wsInfo?.projects ?? []) {
      const name = p.name || p.repoId
      const cwd = `${wsPath}/${name}`
      if (!out.some(o => o.cwd === cwd || o.name === name)) out.push({ name, cwd })
    }
    return out
  }, [run?.projects, wsInfo, wsPath])
  const multi = projects.length > 1
  const [activeCwd, setActiveCwd] = useState<string | undefined>(undefined)
  // The picker choice belongs to the workspace it was made in. WorkspaceView is reused across
  // workspace switches (only the prop changes), so without this a one-project pick stuck forever —
  // coming back to the workspace showed just that project's files instead of 全部项目.
  useEffect(() => { setActiveCwd(undefined) }, [wsPath])
  // Valid inspector targets: the "全部项目" sentinel (only when >1 project) + each project worktree.
  const validCwd = (c: string | undefined) =>
    !!c && ((c === ALL_PROJECTS && multi) || projects.some(p => p.cwd === c))
  // Default: aggregate across all projects when there's more than one; else the single project.
  const selected = validCwd(activeCwd) ? activeCwd! : (multi ? ALL_PROJECTS : (projects[0]?.cwd ?? wsPath))
  const aggregate = selected === ALL_PROJECTS
  // useWorktree drives single-project mode; in aggregate mode we use changesMulti instead.
  const cwd = aggregate ? undefined : selected
  const wt = useWorktree(cwd)

  // Aggregate changes across every project worktree (only fetched in "全部项目" mode).
  const [multiChanges, setMultiChanges] = useState<MultiChanges | null>(null)
  const projectCwds = useMemo(() => projects.map(p => p.cwd), [projects])
  useEffect(() => {
    if (!aggregate || projectCwds.length === 0) { setMultiChanges(null); return }
    let live = true
    void window.forge.changesMulti(projectCwds).then((m: MultiChanges) => { if (live) setMultiChanges(m) })
    return () => { live = false }
  }, [aggregate, projectCwds])
  // Group changes by project name (byProject is keyed by cwd; map back to names).
  const changeGroups = useMemo(() => {
    if (!multiChanges) return undefined
    const nameByCwd = new Map(projects.map(p => [p.cwd, p.name]))
    return multiChanges.byProject.map(b => ({ name: nameByCwd.get(b.cwd) ?? b.cwd, cwd: b.cwd, changes: b.changes }))
  }, [multiChanges, projects])
  const totalChangeCount = aggregate ? (multiChanges?.total ?? 0) : wt.changes.length

  // Aggregate file tree for workspace root (only fetched in "全部项目" mode).
  const [aggTree, setAggTree] = useState<import('@shared/types').TreeNode[]>([])
  useEffect(() => {
    if (!aggregate || !wsPath) { setAggTree([]); return }
    let live = true
    void window.forge.fsTree(wsPath).then((t: import('@shared/types').TreeNode[]) => { if (live) setAggTree(t) })
    return () => { live = false }
  }, [aggregate, wsPath])

  // Manual 刷新: re-read the file tree + changes now. Aggregate mode is fetched once on entry (no
  // git watcher), so a file the AI just wrote — especially one at the workspace ROOT, outside any
  // project's git repo — won't appear until refreshed. Single-project mode has a watcher but we still
  // expose refresh for parity / an immediate re-read.
  const refreshInspector = useCallback(() => {
    if (aggregate) {
      if (wsPath) void window.forge.fsTree(wsPath).then(setAggTree)
      if (projectCwds.length) void window.forge.changesMulti(projectCwds).then(setMultiChanges)
    } else {
      wt.refresh()
    }
  }, [aggregate, wsPath, projectCwds, wt])

  const treeForPane = aggregate ? aggTree : wt.tree
  // Root cwd for file-tree content (full-text) search: the workspace root in aggregate mode
  // (its tree paths are relative to it), else the selected single project.
  const treeSearchRoot = aggregate ? wsPath : selected

  // File preview overlay state. In aggregate mode each file carries its own (group) cwd;
  // otherwise it falls back to the selected single-project cwd.
  const [preview, setPreview] = useState<{ file: string; type: ChangeType; cwd: string; mode?: 'diff' | 'full' } | null>(null)
  // Report the 「打开位置」target upward: a previewed file (open its worktree + reveal it) wins;
  // else the selected project folder (or workspace root in aggregate mode). Cleared on unmount.
  const openBaseFolder = aggregate ? (wsPath ?? '') : (selected ?? wsPath ?? '')
  useEffect(() => {
    onOpenTargetChange?.(deriveOpenTarget(preview ? { file: preview.file, cwd: preview.cwd } : null, openBaseFolder))
  }, [preview, openBaseFolder, onOpenTargetChange])
  useEffect(() => () => { onOpenTargetChange?.(null) }, [onOpenTargetChange])

  const openPreview = (file: string, type: ChangeType, groupCwd?: string) => {
    // Aggregate mode has no single cwd; the file-tree pane passes none either, so fall back to the
    // workspace root (its tree nodes are paths relative to it, read via fs). Without this the
    // guard silently dropped file-tree clicks in 全部项目 mode → "preview won't open".
    const target = pickPreviewCwd(groupCwd, cwd, wsPath)
    if (target) setPreview({ file, type, cwd: target })
  }

  // 文件树/变更 tab both open files in the full-screen browser (sidebar left, big content right)
  // instead of the cramped inspector split. `browse` doubles as the sidebar source: 'files' shows
  // the file tree, 'changes' shows the changes list (continuous review picking, default diff mode).
  const [browse, setBrowse] = useState<false | 'files' | 'changes'>(false)
  // Browsing the file tree opens 全文 by default — you're reading a file, not reviewing a change, and
  // for an unchanged/untracked file a "diff" is either empty or a misleading all-added dump. The 变更
  // (changes-review) entry below keeps diff as its default. openDoc passes 'full' explicitly.
  const openBrowse = (file: string, type: ChangeType, groupCwd?: string, mode: 'diff' | 'full' = 'full') => {
    const target = pickPreviewCwd(groupCwd, cwd, wsPath)
    if (target) { setPreview({ file, type, cwd: target, mode }); setBrowse('files') }
  }
  // 变更 pane entry — same overlay, but the sidebar lists the session's changes (no mode → 'diff').
  const openChangeBrowse = (file: string, type: ChangeType, groupCwd?: string) => {
    const target = pickPreviewCwd(groupCwd, cwd, wsPath)
    if (target) { setPreview({ file, type, cwd: target }); setBrowse('changes') }
  }
  const closeBrowse = () => { setBrowse(false); setPreview(null) }
  // Open a design doc reported at the gate in the full-screen viewer, in rendered markdown ('full')
  // mode (a freshly-written doc has no diff). The doc's own cwd (its worktree/workspace root) wins.
  // ★必须稳定:它作为 onOpenDoc 传给每一条 memo(Message),每次渲染换一个新函数 = 每个流式 delta
  //  都把整屏已答完的消息重画一遍。openBrowse 除 setState 外只闭包了 cwd/wsPath,依赖它俩就够。
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const openDoc = useCallback((doc: DesignDocRef) => openBrowse(doc.path, 'M', doc.cwd, 'full'), [cwd, wsPath])

  // 对话正文里 [设计文档](docs/design.md) 这类链接的落点。以前点了完全没反应(MdLink 只放行 http)。
  // bases 按优先级:当前会话的 worktree → 工作区根 —— 模型写的相对路径通常相对前者,但聚合模式下没有
  // 单一 cwd,只能靠工作区根兜底。存在性/是不是目录/有没有越界都由主进程判(renderer 没有 fs)。
  const openFileBases = useMemo(() => [cwd, wsPath].filter(Boolean) as string[], [cwd, wsPath])
  // 只依赖 openFileBases:openBrowse 除了 setState 就只闭包了 cwd/wsPath,而它俩一变 openFileBases
  // 也跟着变,所以这里不会拿到过期的 cwd。
  const openFileApi = useMemo(() => makeOpenFileApi(openFileBases, {
    resolveFileRef: window.forge.resolveFileRef,
    openFilePath: window.forge.openFilePath,
    openInViewer: (file, fileCwd) => openBrowse(file, 'M', fileCwd, 'full'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [openFileBases])

  // Collect all agent ids
  const allAgentIds = useMemo(() => {
    if (!run) return []
    return run.stages.flatMap(s => s.agents.map(a => a.id))
  }, [run])

  // Total agent count for orch-note
  const totalAgents = allAgentIds.length

  // Seed open ids from running agents; update when run changes
  const [openIds, setOpenIds] = useState<Set<string>>(() => {
    if (!run) return new Set()
    const running = run.stages.flatMap(s => s.agents.filter(a => a.state === 'run').map(a => a.id))
    return new Set(running)
  })
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set())

  // Sync: when run changes, add any newly-running agents to openIds
  // (use a ref-free approach: compute derived open set each render)
  const effectiveOpenIds = useMemo(() => {
    if (!run) return openIds
    const runningIds = run.stages.flatMap(s =>
      s.agents.filter(a => a.state === 'run').map(a => a.id)
    )
    // merge: keep all user-toggled states, ensure running agents are open
    const merged = new Set(openIds)
    runningIds.forEach(id => { if (!closedIds.has(id)) merged.add(id) })
    return merged
  }, [run, openIds, closedIds])

  const allOpen = allAgentIds.length > 0 && allAgentIds.every(id => effectiveOpenIds.has(id))

  const handleExpandAll = () => {
    if (allOpen) {
      setOpenIds(new Set())
      setClosedIds(new Set(allAgentIds))
    } else {
      setOpenIds(new Set(allAgentIds))
      setClosedIds(new Set())
    }
  }

  const handleToggle = (id: string) => {
    setOpenIds(prev => {
      const next = new Set(prev)
      // also seed current state from effectiveOpenIds so toggling works correctly
      allAgentIds.forEach(aid => {
        if (effectiveOpenIds.has(aid)) next.add(aid)
      })
      if (next.has(id)) {
        next.delete(id)
        setClosedIds(c => new Set(c).add(id))
      } else {
        next.add(id)
        setClosedIds(c => { const n = new Set(c); n.delete(id); return n })
      }
      return next
    })
  }

  // Derive chat-panel data from wsInfo
  const selProvider = providers.find(p => p.id === selection?.agentId)
  const agentLabel = selProvider
    ? `${selProvider.displayName} · ${selection!.modelId}`
    : '—'
  // provider id → 显示名,复用已检测的 providers 目录(与上面 selProvider 同一份数据源);未检测到
  // (已卸载/未知 provider)时退回裸 id,而不是新造一张标签表。
  const providerLabel = useCallback(
    (id: string) => providers.find(p => p.id === id)?.displayName ?? id,
    [providers],
  )
  const displayPath = wsPath ?? '—'
  const loadedContext = useMemo(() => {
    for (let i = chat.messages.length - 1; i >= 0; i--) {
      const ctx = chat.messages[i].context
      if (ctx && (ctx.skills.length || ctx.rules.length || ctx.mcps?.length)) return ctx
    }
    return undefined
  }, [chat.messages])

  // 本次对话引用: every unique file attached across this session's messages (dedupe by path+name).
  const sessionRefs = useMemo(() => {
    const seen = new Set<string>()
    const out: Attachment[] = []
    for (const m of chat.messages) {
      for (const f of m.files ?? []) {
        const key = `${f.path}::${f.name}`
        if (seen.has(key)) continue
        seen.add(key)
        out.push(f)
      }
    }
    return out
  }, [chat.messages])

  // Drive the width INLINE for both states. Collapse used to rely on removing the inline width so the
  // `.insp-collapsed { width:0 }` CSS could win — but inline style always beats CSS, so any lingering
  // inline width silently defeated the collapse (first click "did nothing"). Setting 0 explicitly makes
  // collapse deterministic regardless of CSS ordering/transition timing.
  const inspectorStyle = inspectorWidth !== undefined
    ? { flex: inspectorCollapsed ? '0 0 0px' : `0 0 ${inspectorWidth}px`, width: inspectorCollapsed ? 0 : inspectorWidth, minWidth: 0 }
    : undefined

  return (
    <OpenFileCtx.Provider value={openFileApi}>
    <div className="view on" id="view-ws">
      {/* 对话主列 — always mounted (P2-4 removed the floating run-mode overlay that used to replace
          this column while a run was active; a live run now only renders in the right 执行 tab). */}
      <div className="chat" style={{ position: 'relative' }}>
        <SessionTabs
          sessions={sessions.sessions}
          activeSessionId={sessions.activeSessionId}
          onSwitch={sessions.switchSession}
          onClose={sessions.closeSession}
          onRename={sessions.renameSession}
          onNew={archived ? () => {} : sessions.newSession}
          workspacePath={wsPath}
          archived={archived}
          attentionIds={attentionIds}
          runningIds={runningSessionIds}
          usageByProvider={usageByProvider}
        />
        {/* 修图5:工作流 ribbon 作为对话列的固定头(在滚动区之外),始终吸顶,不随消息滚动。 */}
        {activeWorkflow ? (() => {
          const wf = activeWorkflow
          // 执行尾段是 ONE run2 run 覆盖 stages[currentIndex..](代码开发/写单测/代码CR),workflow 的
          // currentIndex 停在尾段起点不动 → ribbon 会卡在"代码开发 2/4"。执行时把 run2 尾段内部的
          // currentIndex 叠加上来,得到真实的"当前在第几步"(代码开发→2/4、写单测→3/4、代码CR→4/4)。
          const execOffset = wf.phase === 'executing' && run2.state
            ? Math.min(run2.state.machine.currentIndex, Math.max(0, wf.stages.length - 1 - wf.currentIndex))
            : 0
          // 重启后中断态:phase 冻结在 'executing',但没有匹配本 run 的活 run2、却有可恢复断点。此时 ribbon
          // 该显示"已中断·可恢复"、并把阶段对齐到真实断点(恢复提示里的 resumeStageKey),而不是卡在尾段起点
          // 的"代码开发 · 执行中"和下面的"从写单测继续"打架。
          const liveMatch = !!run2.state && run2.state.machine?.plan?.runId === wf.runId
          const interrupted = wf.phase === 'executing' && !liveMatch && run2.resumable?.runId === wf.runId
          let effIndex = wf.currentIndex + execOffset
          if (interrupted && run2.resumable) {
            const ri = wf.stages.findIndex((s) => s.key === run2.resumable!.resumeStageKey)
            if (ri >= 0) effIndex = ri
          }
          const stage = wf.stages[effIndex]
          const nextStage = wf.stages[effIndex + 1]
          // 修图7:不再在对话阶段把按钮叫「开始执行」(让人以为已自动执行);统一为「下一步 · <下一阶段名>」,
          // 跨 provider 时补注「换 X」。真正的"开始执行"发生在点下一步后的任务简报卡上。
          const advanceLabel = wf.phase === 'done' ? ''
            : !nextStage ? '完成工作流'
            : stage && nextStage.provider !== stage.provider ? `下一步 · ${nextStage.name}（换 ${providerLabel(nextStage.provider)}）`
            : `下一步 · ${nextStage.name}`
          return (
            <WorkflowRibbon
              flowName={wf.flowName}
              stageIndex={effIndex}
              stageCount={wf.stages.length}
              stageName={stage?.name ?? ''}
              provider={providerLabel(stage?.provider ?? '')}
              phase={wf.phase}
              advanceDisabled={chat.busy || !!advanceDraft}
              advanceHint={chat.busy ? '当前有对话在进行，请等它结束' : advanceDraft ? '请先确认或取消上面的交接稿/简报' : undefined}
              advanceLabel={advanceLabel}
              interrupted={interrupted}
              onAdvance={onWorkflowAdvance}
              onExit={onWorkflowExit}
            />
          )
        })() : null}
        {/* P-C2/T3 (disk-resume): a workflow was mid-run when the app last exited/crashed for this
            workspace — offer to continue it (rebuild from the last saved stage on disk) or discard it.
            Never auto-resumes — always asks. Hidden for an archived (read-only) workspace. Reuses the
            supplement-banner shell (same text-then-actions layout as the provider-switch confirm
            banner below) so this needs no new CSS.
            N1: also gated on session ownership (same legacy-fallback convention as run2StateForTab
            above) — resumable.sessionId comes from the saved run2-state (manager.ts's
            summarizeResumable), so an OLDER saved state without it still shows unscoped, but a
            sessionId-bearing one only shows in the session that started the run — not every session
            in the workspace. */}
        {run2.resumable && !archived && (!run2.resumable.sessionId || run2.resumable.sessionId === sessions.activeSessionId) && (
          <div className="supplement-banner">
            {/* 所有阶段都跑完、只是收尾(合并临时分支)失败时,说的必须是「重新收尾」——原来它按「第一个未完成
                阶段」找,找不到就回落到最后一个阶段,于是把合并冲突说成了「从代码CR继续」,指着一个早就跑完的
                阶段,用户完全无法理解。
                #7 fix round 1 (F4):这也是「我的工作没了」恐慌感最重的一刻 —— 补一句诚实的安心话。
                Task 8:原文案曾把 run2.resumable.error 的原始 git 报错(冲突文件路径……)直接嵌进这句安心
                话里,读起来又长又吓人。原始报错交给点「继续」重新收尾时弹出的 FinalizeFailureCard(Tasks
                1-7)去展开——这里只负责一件事,点名分支、说清收尾没成。
                Task 8 fix round 1 (I1 — 上一版这里断言"改动完整保留"是无条件的,错了):`finalizeOnly` 只看
                "阶段是否都跑完"(manager.ts 的 summarizeResumable),不管收尾当时选的是合并/丢弃/保留 ——
                一次「丢弃」在项目 A 上成功、在项目 B 上失败,同样会落到这个 finalizeOnly 分支,而 A 的临时
                分支这时是真的已经没了。把这里错认成"discardResumableRun 还没执行"(那是清磁盘记录的按钮,
                跟收尾门自己的丢弃动作是两回事)才写出了无条件断言——这里必须和下面丢弃确认那句「通常」
                打同一个折扣,两句话不能互相矛盾。 */}
            {run2.resumable.finalizeOnly ? (
              <span>
                上次的工作流阶段都跑完了，但收尾没能自动完成。改动通常还在 <code>forge/run-{run2.resumable.runId}</code> 分支上（除非当时选的是「丢弃」且已经生效）。要重新收尾吗？
              </span>
            ) : (
              <span>上次有工作流未完成，从「{run2.resumable.resumeStageName}」继续？（已完成 {run2.resumable.doneCount}/{run2.resumable.totalStages} 个阶段）</span>
            )}
            <button className="supplement-ok" onClick={() => { void run2.resumeFromDisk(sessions.activeSessionId ?? undefined) }}>继续</button>
            {/* #7 fix round 1 (F4): 丢弃 now genuinely deletes the saved run record (persist.ts's
                discardResumableRun fix, same task) — no longer safe to fire on a single bare click,
                same two-click pattern RunEventCard.tsx's finalize-gate 彻底丢弃 already uses. Keyed to
                THIS resumable's runId so switching to a different offered run never inherits a stale
                confirm state. */}
            {confirmDiscardResumable === run2.resumable.runId ? (
              <>
                <span className="supplement-discard-warn">
                  {/* #7 fix round 2 (N4): applied the same hedge here as the banner's own copy above
                      — this line was making the identical unconditional "不受影响，仍完整保留"
                      claim, in the SAME banner, one line down. A partially-successful discard really
                      does delete some projects' temp branches; leaving this one overstated while
                      fixing the banner above it would still be lying in the same interaction. */}
                  {run2.resumable.finalizeOnly
                    ? '确定丢弃这条运行记录吗？这条记录不会再出现在运行历史里；改动本身通常不受影响（除非当时选的是「丢弃」且已经生效）。'
                    : '确定丢弃这次未完成的运行吗？丢弃后无法恢复到当前进度。'}
                </span>
                {/* Task 8 fix round 3 (minor):这颗按钮真的会删掉这条运行记录,不能跟旁边的「取消」
                    共用同一套灰字样式(RunEventCard.tsx 的同类二次确认用的是 `wfo-btn danger`)。 */}
                <button className="supplement-danger" onClick={() => { setConfirmDiscardResumable(null); void run2.discardResumable() }}>确认丢弃</button>
                <button className="supplement-cancel" onClick={() => setConfirmDiscardResumable(null)}>取消</button>
              </>
            ) : (
              // Task 8:「丢弃」这两个字对一个"代码全在、只是没能自动合并"的状态来说太吓人了——这个按钮
              // 实际做的事只是清掉磁盘上那条 resumable 记录(discardResumableRun),从不碰 git、从不碰
              // forge/run-<runId> 分支本身。改名 + 补一句 title 把这点说清楚,免得用户以为点了就丢代码。
              <button
                className="supplement-cancel"
                title="只关掉这条提示，不会删除任何代码"
                onClick={() => setConfirmDiscardResumable(run2.resumable!.runId)}
              >不用管了</button>
            )}
          </div>
        )}
        {/* 只读会话: 基于此历史继续 */}
        {isReadOnlySession && canContinue(activeSession!, roMessages.length) && !archived && (
          <div className="si-continue-bar">
            <button
              className="btn-add"
              onClick={async () => {
                const ext = activeSession!.external!
                // sessionContinueFrom creates a new writable session and broadcasts sessionsChanged.
                // useSessions.onSessionsChanged picks up the update automatically (including the new
                // activeSessionId), so no explicit switchSession call is needed.
                await window.forge.sessionContinueFrom({
                  wsPath: wsPath!,
                  source: ext.source,
                  externalId: ext.externalId,
                  title: activeSession!.title,
                  filePaths: ext.filePaths,
                })
              }}
            >
              基于此历史继续
            </button>
            <span className="si-ro-hint">只读导入会话 · 点击开始新对话</span>
          </div>
        )}
        {/* ★fromIndex 只在「没有导入历史」时给:那时 visibleMessages 就是 liveMessages,下标一一对应。
            有导入历史的续聊里,导入段(MessageStream)和当前对话各自从 0 开始编 data-user-msg,下标本来
            就是错开的(既有问题,不在这次改动范围内)——那种情况下给 0 = 和改动前逐字一致,不新增失灵的锚点。 */}
        <ChatJumpRail messages={visibleMessages} scrollRef={scrollRef} fromIndex={importedHistory.length ? 0 : liveWindow.fromIndex} />
        <div className="chat-scroll" ref={scrollRef} onScroll={onChatScroll}>
          <div className="find-anchor">
            <FindBar messages={visibleMessages} scrollRef={scrollRef} ensureShown={ensureShown} resetKey={`${wsPath}::${sessions.activeSessionId ?? ''}`} />
          </div>
          {archived && <ArchiveNote createdAt={createdAt ?? 0} archivedAt={archivedAt ?? null} />}
          {willUseTextFallback && (
            <div className="ws-archive-note">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              <span>⚠️ 此续聊以历史摘要重建，可能丢失部分上下文</span>
            </div>
          )}
          <ContinueCtx.Provider value={continueAfterLimit}>
          <ToolOutputCtx.Provider value={toolOutputApi}>
          <div className="chat-inner">
            {/* ★★★历史还在路上时说一句,别留一屏空白。
                本机那个 RPC 几乎瞬时,所以这个空窗一直没人注意到;走中转时同一个往返被放大成两秒,
                于是「点进会话先是空的,过两秒才有内容」(2026-09-17 真机,另一台电脑连过来时)。
                ★空白和「这个会话本来就没消息」**长得一模一样** —— 分不清「还没到」和「没有」,
                 是这一类交互最糟的地方:人会以为自己点错了会话,或者以为记录丢了。 */}
            {chat.historyLoading && (
              <div className="chat-loading" role="status">
                <ThinkSpinner size={16} />
                <span>正在取这条会话的记录…</span>
              </div>
            )}
            {/* 导入的历史对话(只读)——位于分隔条上方 */}
            {importedHistory.length > 0 && (
              <>
                <MessageStream messages={importedHistory} streamingIds={new Set()} onViewChanges={onViewChanges} windowSize={60} />
                {isContinuedSession && (
                  <div className="imported-sep" role="separator">
                    <span className="line" />
                    <span className="lbl"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>以上为导入的历史对话 · 以下为当前对话</span>
                    <span className="line" />
                  </div>
                )}
              </>
            )}
            {/* 当前对话:消息与子代理/主代理的交互卡片按时间线归并内联渲染 */}
            {!isReadOnlySession && liveWindow.hiddenCount > 0 && (
              <div className="msg-earlier-bar" role="separator">
                <span className="line" />
                <button className="msg-load-earlier" type="button" onClick={loadEarlier}>
                  ↑ 还有 {liveWindow.hiddenCount} 条更早的消息
                </button>
                <span className="line" />
              </div>
            )}
            {!isReadOnlySession && cuStream.map(entry => {
              if (entry.kind === 'cu-turn') {
                const t = entry.turn
                const dflt = entry.latest && chat.busy
                return <CuTurnBlock key={`cu-${t.key}`} rows={t.rows} open={cuOpen.isOpen(t.key, dflt)} onToggle={() => cuOpen.toggle(t.key, dflt)} thumb={cu.thumb} />
              }
              if (entry.kind === 'provider-switch') {
                return (
                  <ProviderSwitchDivider
                    key={`ps-${entry.ts}-${entry.from}-${entry.to}`}
                    from={providerLabel(entry.from)}
                    to={providerLabel(entry.to)}
                  />
                )
              }
              if (entry.kind === 'council') {
                return (
                  <CouncilBlock
                    key={`council-${entry.id}`}
                    id={entry.id}
                    messages={entry.messages}
                    state={council.states.find(s => s.id === entry.id)}
                    streamingIds={chat.streamingIds}
                    providers={providers}
                    controls={council}
                  />
                )
              }
              if (entry.kind === 'message') {
                // 老版本落盘的「🛡 已按当前权限档…自动放行」系统行:现在记在工具卡上了,旧的不再显示。
                if (isAutoAllowNote(entry.msg)) return null
                return (
                  <Message
                    key={entry.msg.id}
                    msg={entry.msg}
                    index={entry.index}
                    streaming={chat.streamingIds.has(entry.msg.id)}
                    onViewChanges={onViewChanges}
                    onOpenDoc={openDoc}
                  />
                )
              }
              if (entry.kind === 'pending') {
                const a = entry.action
                return (
                  <ReqCard
                    key={a.id}
                    action={a}
                    onResolve={(p) => {
                      // Allow/deny on the stage-gate this supplement targets abandons the pending supplement too.
                      if (pendingSupplement?.kind === 'gate' && pendingSupplement.id === a.id) setPendingSupplement(null)
                      resolve(p)
                    }}
                    onOpenDoc={openDoc}
                    onSupplement={a.kind === 'confirm' && a.reworkable
                      ? () => startSupplement('gate', a.id, a.role ?? a.title)
                      : undefined}
                  />
                )
              }
              if (entry.kind === 'confirm') {
                const c = entry.confirm
                // 带 questions = 这不是「批准执行」而是模型在提问(claude AskUserQuestion),画成可点的
                // 选项卡,并把选择原样带回;走普通确认卡的话「允许」什么也没答,模型只会收到「没等到回复」。
                if (c.questions?.length) {
                  return (
                    <AskQuestionCard
                      key={c.id}
                      id={c.id}
                      questions={c.questions}
                      agentName="主代理"
                      provider="claude"
                      onResolve={(p) => chat.resolveConfirm(p)}
                    />
                  )
                }
                return (
                  <ReqCard
                    key={c.id}
                    action={{ id: c.id, kind: 'confirm', agentId: 'chat', agentName: '主代理', wsName, provider: 'claude', title: c.title, where: c.where }}
                    onResolve={(p) => chat.resolveConfirm({ id: p.id, decision: p.decision === 'allow' ? 'allow' : 'deny', value: p.value })}
                  />
                )
              }
              if (entry.kind === 'launch-gate') {
                const gate = mergedLaunchGates.find((g) => g.id === entry.id)
                if (!gate) return null
                return (
                  <LaunchGateCard
                    key={gate.id}
                    config={gate.config}
                    frozen={gate.frozen}
                    error={gate.error}
                    pending={!!gate.auto && !gate.frozen && !gate.error}
                    seedLoading={!!gate.seedLoading}
                    providers={providers}
                    onConfirm={(c) => confirmLaunchGate(gate.id, c)}
                    onCancel={() => cancelLaunchGate(gate.id)}
                    baseInfo={(window as any).forge?.run2?.baseInfo ? () => (window as any).forge.run2.baseInfo(wsPath) : undefined}
                  />
                )
              }
              if (entry.kind === 'run-card') {
                // 返工瞬态「重新XXX中」运行卡(WorkspaceView 从 machine 派生注入,见 allRunCardEntries)——
                // 既非活跃 inbox 事件、也非冻结决定,单独渲染一张带脉冲点的运行提示,让用户看到新一轮在跑。
                if (entry.rerunning) {
                  return (
                    <div key={entry.id} className="rerun-card">
                      <span className="rerun-dot" aria-hidden="true" />
                      正在根据你的补充重新进行「{entry.rerunning.stageName}」…
                      <span className="rerun-tag">运行中</span>
                    </div>
                  )
                }
                // P3-4: run2 inbox event card (active) or its frozen record (resolved) — see runCards.ts/
                // RunEventCard.tsx. onGate/onLane both dispatch the decision to run2 AND freeze the card
                // (freezeRunCard above), so there's no separate "resolve" step here.
                return (
                  <RunEventCard
                    key={entry.id}
                    event={entry.event}
                    frozen={entry.frozen}
                    onGate={onRunGate}
                    onLane={onRunLane}
                    onOpenDoc={openDoc}
                    stages={run2StateForTab?.machine.plan.stages}
                  />
                )
              }
              return (
                <PlanCard
                  key={entry.plan.id}
                  req={entry.plan}
                  onResolve={(d) => {
                    // Allow/deny on the plan this supplement targets abandons the pending supplement too.
                    if (pendingSupplement?.kind === 'plan' && pendingSupplement.id === entry.plan.id) setPendingSupplement(null)
                    chat.resolvePlan({ id: entry.plan.id, decision: d.decision, value: d.value, selection: d.selection })
                  }}
                  // onSwitchWorkflow (re-propose under a different workflow) removed with
                  // chat:repropose-workflow — the old orch.startRun trigger it backed is gone; the
                  // dropdown still renders (PlanCard treats the prop as optional) but is now inert.
                  onSupplement={() => startSupplement('plan', entry.plan.id, '方案')}
                />
              )
            })}
            {offerPlanRun && (
              <div className="plan-run">
                <button type="button" className="plan-run-go" onClick={runPlan}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="6 4 19 12 6 20" /></svg>
                  按方案执行
                </button>
                <span className="plan-run-n">切到「自动(工作区)」继续</span>
              </div>
            )}
            {suggestions.length > 0 && (
              <div className="sug-replies">
                {suggestions.map(t => (
                  <button key={t} type="button" title={t} onClick={() => {
                    setQuickSeed({ text: t, nonce: Date.now(), append: true, swap: lastSuggestion.current })
                    lastSuggestion.current = t
                  }}>{t}</button>
                ))}
              </div>
            )}
            <CuStreamTail remote={cuRemote} gates={cu.gates} gateErrors={cu.gateErrors} />
            {chat.asks.map(a => (
              <ReqCard
                key={a.id}
                action={a.options && a.options.length
                  ? { id: a.id, kind: 'select', agentId: 'delegate', agentName: a.agentName ?? '委派子代理', wsName, provider: 'claude', title: a.title, options: a.options }
                  : { id: a.id, kind: 'input', agentId: 'delegate', agentName: a.agentName ?? '委派子代理', wsName, provider: 'claude', title: a.title }}
                onResolve={(p) => chat.resolveAsk({ id: p.id, decision: p.decision === 'deny' ? 'deny' : 'allow', value: p.value, choice: p.choice })}
              />
            ))}
            {execLanes.length > 0 ? (
              <WorkflowExecBlock
                stageName={activeWorkflow?.stages[activeWorkflow.currentIndex]?.name ?? '执行'}
                lanes={execLanes}
              />
            ) : null}
          </div>
          </ToolOutputCtx.Provider>
          </ContinueCtx.Provider>
        </div>
        <BusyElsewhereStrip app={chat.blockedApp} onRetry={() => chat.retryBlocked()} />
        <BackgroundStrip count={chat.backgroundTasks} tasks={chat.backgroundList} onStop={() => chat.stop()} />
        {chat.queue.length > 0 && (
          // Same horizontal inset as .composer-wrap so the queue lines up exactly with the input box
          // (it's a sibling of the Composer, which is padded in by composer-wrap — without this the
          // queue rows run wider than the input box).
          <div className="tq-wrap">
            <div className="task-queue show">
              <div className="tq-head"><span className="tq-dot" />队列中 {chat.queue.length} 条指令 · 当前任务完成后依次执行<button className="tq-clear" onClick={() => chat.clearQueue()}>全部取消</button></div>
              {chat.queue.map((q, i) => (
                <div className="tq-item" key={q.id}>
                  <span className="tq-ord">{i + 1}</span>
                  <span className="tq-txt">{q.text}</span>
                  {q.source !== '你' && <span className="tq-src">来自{q.source}</span>}
                  <span className="tq-wait">排队中</span>
                  {q.interjectable && (
                    <button
                      className="tq-interject"
                      title="插话"
                      disabled={pendingInterject.has(q.id)}
                      onClick={() => { setPendingInterject(s => new Set(s).add(q.id)); chat.interject(q.id) }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><polyline points="15 10 20 15 15 20" /><path d="M4 4v7a4 4 0 0 0 4 4h12" /></svg>
                    </button>
                  )}
                  <button className="tq-x" title="取消(AI 尚未读取)" onClick={() => { void chat.cancelQueued(q.id).then(ok => { if (ok) setQuickSeed({ text: q.text, nonce: Date.now() }) }) }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg></button>
                </div>
              ))}
            </div>
          </div>
        )}
        {pendingSupplement && (
          <div className="supplement-banner">
            <span>补充中：针对【{pendingSupplement.label}】—— 发送后作为修改方向</span>
            <button className="supplement-cancel" onClick={() => setPendingSupplement(null)}>取消</button>
          </div>
        )}
        {supplementGate && !pendingSupplement && (
          <div className="supplement-banner">
            <span>补充中：针对【{supplementGate.stageName}】—— 发送即把补充意见<b>打回本阶段重跑</b>（点取消改为与工作流并行的独立聊天）</span>
            <button className="supplement-cancel" onClick={() => setDismissedGateId(supplementGate.id)}>取消</button>
          </div>
        )}
        {pendingSwitch && (
          <div className="supplement-banner switch-banner">
            <span>当前对话由 <b>{providerLabel(pendingSwitch.from)}</b> 执行。切换到 <b>{providerLabel(pendingSwitch.to)}</b> 会丢失原生上下文；确认后将由 {providerLabel(pendingSwitch.to)} 读取并总结已有对话（会花一些 token）再继续。</span>
            <button className="supplement-ok" onClick={confirmSwitch}>确认切换</button>
            <button className="supplement-cancel" onClick={() => setPendingSwitch(null)}>取消</button>
          </div>
        )}
        {/* D3/D4:推进工作流时的可编辑交接稿 / 每项目任务简报卡(贴 composer 上方)。 */}
        {advanceDraft && activeWorkflow ? (() => {
          const nxt = activeWorkflow.stages[activeWorkflow.currentIndex + 1]
          return (
            <WorkflowAdvanceCard
              mode={advanceDraft.mode}
              toStageName={nxt?.name ?? '执行'}
              toProvider={nxt ? providerLabel(nxt.provider) : ''}
              loading={advanceDraft.loading}
              warn={advanceDraft.warn}
              handoff={advanceDraft.handoff}
              briefs={activeWorkflow.projects.map((p) => ({ project: p.name, text: advanceDraft.briefs[p.name] ?? '', skip: !!advanceDraft.skip?.[p.name] }))}
              onChangeHandoff={(v) => setAdvanceDraft((d) => (d ? { ...d, handoff: v } : d))}
              onChangeBrief={(proj, v) => setAdvanceDraft((d) => (d ? { ...d, briefs: { ...d.briefs, [proj]: v } } : d))}
              onToggleSkip={(proj, skip) => setAdvanceDraft((d) => (d ? { ...d, skip: { ...d.skip, [proj]: skip } } : d))}
              onConfirm={confirmAdvanceDraft}
              onCancel={() => setAdvanceDraft(null)}
            />
          )
        })() : null}
        {/* 上下文 % 进度条已移除:window 是按模型猜的、CLI 不暴露「自动压缩前还剩多少」,百分比不准且误导。
            模型真实上报的 token 数仍在会话 IDs 面板(SessionIdsPanel「上下文 … tokens」)按真实数值展示。 */}
        <Composer
          providers={providers}
          disabled={!wsPath || !!archived}
          // ChatQueue no longer blocks chat behind a workflow (chatQueue.ts: runDone is a no-op, pump only
          // serializes per-session) — a message sent while a run is live runs IMMEDIATELY as an independent
          // chat, NOT queued-until-the-run-ends. lockedReason is therefore just an honest placeholder, not a
          // queue promise. Three cases: (a) a stage gate is awaiting → supplement mode (the typed text 打回
          // 本阶段 reruns with it; see supplementGate/onSend); (b) a run is otherwise live → the message is a
          // parallel independent chat that does NOT enter the workflow; (c) no run → normal composer.
          lockedReason={
            supplementGate
              ? `补充给【${supplementGate.stageName}】：发送将打回本阶段并带补充重跑 · 点上方「取消」改为独立聊天`
              : run2Live
                ? '工作流运行中 · 在此发送是与它并行的独立对话，不会进入该工作流'
                : undefined
          }
          busy={chat.busy}
          running={chat.busy && chat.running != null}
          onStop={() => chat.stop()}
          // Has the running turn produced assistant text yet? Stopping before any output restores the
          // sent message to the box; stopping after output (possible changes) does not.
          turnHasOutput={chat.running?.text === '' || liveMessages.some(m => m.who === 'ai' && chat.streamingIds.has(m.id) && !!m.text.trim())}
          readOnly={isReadOnlySession}
          archived={!!archived}
          seedText={quickSeed}
          onSeedConsumed={() => setQuickSeed(undefined)}
          // Remount the composer per chat so its unsent draft is isolated per session (persisted in a
          // module store keyed by the same value) — no draft leaking across sessions, no re-render storm.
          key={`composer ${wsPath ?? ''} ${sessions.activeSessionId ?? ''}`}
          draftKey={`${wsPath ?? ''} ${sessions.activeSessionId ?? ''}`}
          selection={selection}
          dynamicCommands={composerCommands}
          onPickWorkflow={onPickWorkflow}
          onOpenMcp={() => setMcpOpen(true)}
          mcpSummary={mcpSummary}
          onToolsOpen={loadMcpSummary}
          onManageModels={onManageModels}
          fast={activeSession?.fast === true}
          effort={activeSession?.effort}
          onEffortChange={onEffortChange}
          onFastChange={onFastChange}
          council={council}
          computerUse={{
            supported: window.forge?.platform === 'darwin',
            mode: cu.mode, status: cu.status, busyBy: cu.busyBy, remote: cuRemote,
            setMode: cu.setMode, stop: cu.stop, refreshStatus: cu.refreshStatus,
            openSettings: () => onOpenComputerSettings?.(),
          }}
          onSelectionChange={(s) => {
            // Provider switch guard: agent changed AND the old provider already ran this session → don't
            // switch yet; raise a confirm banner (switch loses native context; the new provider will
            // summarize prior conversation, spending some tokens). Model-only changes pass through.
            const cur = selection?.agentId
            if (cur && s.agentId !== cur && chat.messages.some(m => m.who === 'ai' && m.provider === cur)) {
              setPendingSwitch({ from: cur, to: s.agentId, toModel: s.modelId, permissionMode: s.permissionMode, browserUse: s.browserUse })
              return
            }
            setSelection(s)
            const sid = sessions.activeSessionId
            if (wsPath && sid) {
              selForRef.current = { ws: wsPath, sid } // this selection now belongs to the active session
              // Agent/model are remembered PER SESSION (not the workflow's develop stage anymore, which
              // used to leak the input-box choice across sessions + workflow config). Persist immediately
              // so the restore effect reads the fresh value.
              window.forge.sessionSetModel?.({ workspacePath: wsPath, sessionId: sid, agentId: s.agentId, modelId: s.modelId })
              // Permission mode is per-session — persist it onto the active session when it changed.
              if (s.permissionMode && s.permissionMode !== activePerm) {
                window.forge.sessionSetPermission?.({ workspacePath: wsPath, sessionId: sid, mode: s.permissionMode })
              }
              // 浏览器开关也是会话级设置,和权限档并排持久化。
              if (s.browserUse && s.browserUse !== activeBrowserUse) {
                window.forge.sessionSetBrowserUse?.({ workspacePath: wsPath, sessionId: sid, mode: s.browserUse })
              }
            }
          }}
          onSend={(m) => {
            // A pending supplement (Task 15 plan / Task 16 gate) hijacks the next send: it routes back
            // to that item's resolver as a 'modify' decision instead of a normal chat message.
            if (pendingSupplement) {
              if (pendingSupplement.kind === 'plan') {
                chat.resolvePlan({ id: pendingSupplement.id, decision: 'modify', value: m.text })
              } else {
                // kind === 'gate' → the orchestrator stage-gate resolver (same one the removed inline
                // textarea used): injects reworkNote and reruns the stage, then re-gates.
                resolve({ id: pendingSupplement.id, decision: 'modify', value: m.text })
              }
              setPendingSupplement(null)
              return
            }
            // Auto supplement to an awaiting run2 stage gate (Option C): route the typed text back to the
            // workflow as a 打回本阶段(redo)+补充说明 rerun instead of a silent unrelated chat. Cancelled
            // via the banner (dismissedGateId) → falls through to chat.send below. onRunGate also freezes
            // the gate card, same as clicking 打回本阶段 on the card itself.
            if (supplementGate && m.text.trim()) {
              onRunGate(supplementGate.id, { type: 'redo', feedback: m.text.trim() })
              return
            }
            // The agent is waiting on a forge_ask (an inline 选项 card). That turn is busy, so a normal
            // send would just enqueue BEHIND the very turn blocked waiting for this answer — a deadlock
            // the user could only escape by clicking the card. If a question is pending for this session,
            // route the typed text to it as the custom answer (same path as the card's 自定义 input).
            const pendingAsk = chat.asks[chat.asks.length - 1]
            if (pendingAsk && m.text.trim()) {
              chat.resolveAsk({ id: pendingAsk.id, decision: 'allow', value: m.text.trim() })
              return
            }
            chat.send(m)
          }}
          onPaste={wsPath ? async (f) => window.forge.savePaste({ workspacePath: wsPath, name: f.name, dataBase64: f.dataBase64 }) : undefined}
        />
      </div>

      {/* 右侧检查器 resize handle — ALWAYS mounted (hidden via CSS when collapsed) so toggling the
          panel never unmounts/remounts it; a remount used to leave the strip unhittable on alternate
          collapse→expand cycles. */}
      {onInspectorHandleDown && (
        <ResizeHandle className="insp-resize" onPointerDown={onInspectorHandleDown} />
      )}

      {/* 右侧检查器 */}
      <aside className={'inspector' + (chatMode ? ' chat' : '') + (preview && !browse ? ' previewing' : '')} style={inspectorStyle}>
        {/* 检查器标签栏 — 在对话/工作流模式下均可见。run2 运行中(或运行已结束但仍是当前会话最后一个
            run,即 run2StateForTab 非空)时 执行 替换 概览/代理(P2-2；deferred fix: 原先用 run2Live
            门控，运行一结束 tab 按钮就消失，用户切去变更/文件树后再也点不回执行面板去看终态/合并失败
            错误 —— 改用 session 域的 run2StateForTab，运行结束后 tab 仍可点；换会话/换新 run 才隐藏)。 */}
        <div className="insp-tabs">
            {run2StateForTab ? (
              <button
                className={`insp-tab${effectiveTab === 'exec' ? ' on' : ''}`}
                data-pane="exec"
                onClick={() => setActiveTab('exec')}
              >
                执行
              </button>
            ) : activeWorkflow ? (
              /* 对话式工作流(无 live run):概览 与 执行(进度)并列,用户可自由切换,进度不再堆在概览上。 */
              <>
                <button
                  className={`insp-tab${effectiveTab === 'exec' ? ' on' : ''}`}
                  data-pane="exec"
                  onClick={() => setActiveTab('exec')}
                >
                  执行
                </button>
                <button
                  className={`insp-tab${effectiveTab === 'agents' ? ' on' : ''}`}
                  data-pane="agents"
                  onClick={() => setActiveTab('agents')}
                >
                  概览
                </button>
              </>
            ) : (
              <button
                className={`insp-tab${effectiveTab === 'agents' ? ' on' : ''}`}
                data-pane="agents"
                onClick={() => setActiveTab('agents')}
              >
                {chatMode ? '概览' : '代理'}
                {!chatMode && run && (
                  <span className="badge">
                    {totalAgents}
                  </span>
                )}
              </button>
            )}
            <button
              className={`insp-tab${activeTab === 'changes' ? ' on' : ''}`}
              data-pane="changes"
              onClick={() => setActiveTab('changes')}
            >
              变更
              {totalChangeCount > 0 && (
                <span className="badge">{totalChangeCount}</span>
              )}
            </button>
            <button
              className={`insp-tab${activeTab === 'files' ? ' on' : ''}`}
              data-pane="files"
              onClick={() => setActiveTab('files')}
            >
              文件树
            </button>
            {/* Spec §12.7: 运行历史 — always present (not gated on a live/finished run like 执行 is)
                so past runs stay reachable even after this session's run2StateForTab has gone null
                (e.g. after switching sessions). */}
            <button
              className={`insp-tab${activeTab === 'history' ? ' on' : ''}`}
              data-pane="history"
              onClick={() => setActiveTab('history')}
            >
              运行历史
            </button>
          </div>
        <div className="insp-body">
            {/* 执行 pane — run2 运行时的执行面板(P2-2:进度+阶段流程+代码阶段分支扇出+运行级暂停/继续/终止)。 */}
            <div className={`insp-pane${effectiveTab === 'exec' ? ' on' : ''}`} id="pane-exec">
              {effectiveTab === 'exec' && (
                run2StateForTab
                  ? <RunExecPanel
                      run2={run2}
                      onAbort={handleRunAbort}
                      onViewLog={onViewAgentLog}
                      // 执行尾段:把尾段之前已完成的对话阶段(技术方案设计等)作为前置 done 卡显示,进度按完整
                      // 工作流算(1/4 而非 0/3),design 阶段不再消失。
                      leadingDoneStages={activeWorkflow
                        ? activeWorkflow.stages.slice(0, activeWorkflow.currentIndex).map((s) => ({ key: s.key, name: s.name, provider: s.provider, model: s.model }))
                        : undefined}
                    />
                  : activeWorkflow
                    ? (() => {
                        // 对话阶段:复用 beta.16 的 RunExecPanel(合成只读 state);头部覆盖为"工作流·<名>"、
                        // 隐藏临时分支与运行控制,其余卡片样式与真运行逐字节一致。
                        // 见 workflowNote.ts:phase=done 涵盖了 ok 和 failed 两种终态,所以「已完成」这句
                        // 不能只看 phase —— 合并临时分支失败时它得说实话。
                        // Task 8 fix round 2 (C1):传 `run2.state.finalizeFailure` 而不是 `.error` ——
                        // `error` 在 controller.ts 里有两个赋值点(收尾失败 + start() 最外层 catch 的
                        // 兜底,后者对阶段循环里任何一处抛错都会置),不能用来判断"阶段是否真的都跑完、
                        // 只是收尾没成";只有 `finalizeFailure` 才是(见 workflowNote.ts 的类型注释)。
                        // Task 8 fix round 3 (I4):重启之后 run2.state 是空的(manager.get() 和
                        // lastStateFor() 都没有),而盘上的 wf.phase 还是 'done' —— 这句话于是说
                        // 「已完成」,几像素之外的恢复横幅同时在说「收尾没能自动完成」。把盘上那条
                        // resumable 记录一并传进去,重启后它才是唯一的事实源。
                        const note = workflowPhaseNote(activeWorkflow, run2.state?.machine?.plan?.runId
                          ? { status: run2.state.status, runId: run2.state.machine.plan.runId, finalizeFailure: run2.state.finalizeFailure }
                          : null, run2.resumable)
                        // 把左侧会话区当前 AI 的实时输出镜像成当前对话阶段卡的「执行过程」(img20 诉求:执行
                        // 过程也输出、随左侧流式更新)。scanContext 负责真实的 skill/rule/mcp chips。
                        const curStage = activeWorkflow.stages[activeWorkflow.currentIndex]
                        // Issue 2:当前步 AI 是否正在流式输出 → 执行中;否则(输出完/空闲)→ 已完成。
                        const curStreaming = liveMessages.some((m) => m.who === 'ai' && chat.streamingIds.has(m.id))
                        let logsOverride: Record<string, import('../../main/run/controller').RunLogLine[]> | undefined
                        if (activeWorkflow.phase !== 'done' && curStage?.scope === 'root') {
                          const curAi = [...liveMessages].reverse().find((m) => m.who === 'ai' && !!m.text.trim())
                          if (curAi) {
                            const laneId = `${curStage.key}:root`
                            logsOverride = {
                              [laneId]: curAi.text.split('\n').map((text) => ({
                                laneId, stageKey: curStage.key, agentName: curStage.name,
                                line: { ts: '', text, level: 'info' as const, kind: 'output' as const },
                              })),
                            }
                          }
                        }
                        return (
                          <RunExecPanel
                            staticState={toWorkflowProgressState(activeWorkflow, wsPath ?? '', curStreaming)}
                            titleOverride={`工作流 · ${activeWorkflow.flowName}`}
                            statusOverride={note}
                            logsOverride={logsOverride}
                            // 对话阶段的「日志台」:不按 lane 过滤(其输出是主代理聊天,不在 run2 lane 下),
                            // 直接打开底部实时日志(默认当前会话作用域)。
                            onViewLog={onOpenLog ? () => onOpenLog() : undefined}
                          />
                        )
                      })()
                    : null
              )}
            </div>

            {/* Spec §12.7: 运行历史 pane — list of past/interrupted runs for this workspace; clicking a
                row shows that run's saved state read-only through the same RunExecPanel. */}
            <div className={`insp-pane${activeTab === 'history' ? ' on' : ''}`} id="pane-history">
              {activeTab === 'history' && (
                <RunHistoryPanel
                  key={wsPath}
                  listRuns={run2.listRuns}
                  loadRun={run2.loadRun}
                  liveRunId={run2.state?.machine.plan.runId ?? null}
                  deleteRun={run2.deleteRun}
                />
              )}
            </div>

            {/* 代理编排 / 对话模式 pane */}
            <div className={`insp-pane${effectiveTab === 'agents' ? ' on' : ''}`} id="pane-agents">
              <div id="mainFlow">
              {run && (
                <>
                  <div className="orch-note">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <path d="M12 16v-4M12 8h.01" />
                    </svg>
                    <span>
                      <b>主代理</b> 已编排 <b>{totalAgents}</b> 个子代理 · 点击任意节点查看执行过程
                    </span>
                  </div>
                  <div className="orch-bar">
                    <span className="orch-legend">
                      <i className="run">执行中</i>
                      <i className="ok">完成</i>
                      <i className="wait">等待</i>
                    </span>
                    <span className="grow" />
                    {engine.run?.workspacePath === wsPath && engine.run?.status === 'run' && (
                      <button
                        className="txt-btn"
                        id="cancelRun"
                        title="终止当前运行"
                        onClick={() => cancel()}
                      >
                        取消运行
                      </button>
                    )}
                    {/* 继续执行 / 终止退出 (resumeRun / discardRun → old orchestrator) removed entirely:
                        the legacy orchestrator run channels are gone. run2 owns its own disk-resume and
                        run-history; this read-only old-run panel only ever renders from an injected
                        engine.run (never in production, where engine.run is always null). */}
                    <button
                      className="txt-btn"
                      id="agentExpandAll"
                      onClick={handleExpandAll}
                    >
                      {allOpen ? '收起全部' : '展开全部'}
                    </button>
                  </div>
                </>
              )}

              <div className="pipe" id="agentTree">
                {run?.stages.map((stage, idx) => {
                  const n = stage.agents.length
                  const stageMode = n > 1 ? `并行 · ${n} 代理` : '单代理'
                  const isParallel = n > 1
                  return (
                    <div
                      key={stage.key}
                      className={`stage${STATE_IDX_MAP[stage.state] ? ' ' + STATE_IDX_MAP[stage.state] : ''}${isParallel ? ' parallel' : ''}`}
                    >
                      <div className="stage-head">
                        <span className="stage-idx">{idx + 1}</span>
                        <span className="stage-name">{stage.name}</span>
                        <span className="stage-mode">{stageMode}</span>
                      </div>
                      <div className={`stage-agents${isParallel ? ' parallel' : ''}`}>
                        {isParallel && (
                          <div className="conc-tag"><span className="conc-pulse" />{n} 个代理同时执行</div>
                        )}
                        {stage.agents.map(agent => (
                          agent.hook || stage.key.startsWith('hook:')
                            ? <HookNode
                                key={agent.id}
                                agent={agent}
                                open={effectiveOpenIds.has(agent.id)}
                                onToggle={() => handleToggle(agent.id)}
                              />
                            : <AgentNode
                                key={agent.id}
                                agent={agent}
                                open={effectiveOpenIds.has(agent.id)}
                                onToggle={() => handleToggle(agent.id)}
                                onViewLog={onViewAgentLog ? () => onViewAgentLog(agent.id, agent.name) : undefined}
                              />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
              </div>{/* /mainFlow */}

              <div id="mainChat">
                {/* 工作流进度不再堆在概览上 —— 它在右侧独立的「执行」tab 里(见上方 #pane-exec:
                    对话阶段渲染 workflowProgressAdapter 合成的只读 RunExecPanel,执行尾段渲染 live run2)。
                    进工作流时自动切到「执行」tab(见 wfTabDefaultedRef effect)。 */}
                {/* 统一「工作流」区:工作区的全部工作流,每个可展开看阶段、每行可直接「启动」(选任意流,不再是
                    硬编码的「当前工作流」),顶部一个「编辑」入口。取代旧的「当前工作流」卡(它只显 workflows[0]、
                    切不了,又和下面的列表重复)。legacy 只有 stages 的旧工作区合成一条展示,避免回归。 */}
                {/* 修图8:工作流进行中隐藏"模板+启动按钮"列表(避免像没启动那样误导);进度看上方 wf-prog。 */}

                {chat.plans.length > 0 && (
                  <div className="ic-card workflow-pending-card">
                    <div className="ic-card-h">工作流待确认</div>
                    <div className="wf-pending-title">{chat.plans[0].task ?? '待执行任务'}</div>
                    <div className="wf-pending-steps">
                      {chat.plans[0].stages.map((stage, idx) => (
                        <div className="wf-pending-step" key={`${stage.name}-${idx}`}>
                          <span>{idx + 1}</span>
                          <b>{stage.name}</b>
                          <i>{stage.agents} agent{stage.agents > 1 ? 's' : ''}</i>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 概览(2026-12 改版):会话 → 改动 → 工作流 → 引用的文件 → 收起的技能和 MCP。快捷指令删掉了(写死的示例,和项目无关)。 */}
                <OvSessionCard
                  agent={selProvider?.displayName ?? '—'}
                  model={selProvider?.models.find(m => m.id === selection?.modelId)?.label ?? selection?.modelId ?? ''}
                  perm={PERMISSION_MODES.find(m => m.id === (selection?.permissionMode ?? DEFAULT_PERMISSION_MODE))?.label}
                  path={displayPath}
                  repos={(wsInfo?.projects ?? []).map(p => ({ name: p.name || p.repoId, branch: p.branch }))}
                />
                <OvChangesCard
                  groups={aggregate ? (changeGroups ?? []) : [{ name: projects[0]?.name ?? '', changes: wt.changes }]}
                  onOpen={() => setActiveTab('changes')}
                />
                {!activeWorkflow && (
                  <WorkflowGlance
                    workflows={wsInfo?.workflows?.length ? wsInfo.workflows : (wsInfo?.stages?.length ? [{ id: wsInfo.workflowId || 'standard', name: '工作流', stages: wsInfo.stages }] : [])}
                    onEdit={() => onEditWorkspace?.()}
                    onLaunch={onPickWorkflow}
                    archived={!!archived}
                  />
                )}
                <OvRefsCard refs={sessionRefs} bases={wsPath ? [wsPath] : []} onOpen={f => { void window.forge.revealPath?.(f.path) }} />
                {loadedContext && (
                  <OvFold
                    title="已加载的技能和 MCP"
                    summary={[...loadedContext.skills, ...loadedContext.rules, ...(loadedContext.mcps ?? [])].map(x => x.name).slice(0, 2).join('、') + ` · ${loadedContext.skills.length + loadedContext.rules.length + (loadedContext.mcps?.length ?? 0)}`}
                  >
                    <AgentContextMeta context={loadedContext} />
                  </OvFold>
                )}
              </div>{/* /mainChat */}
            </div>

            {/* 变更 pane — 项目选择器只在与项目相关的 变更/文件树 里出现 */}
            <div className={`insp-pane${activeTab === 'changes' ? ' on' : ''}`} id="pane-changes">
              {activeTab === 'changes' && <>
                <ProjectPicker projects={projects} activeCwd={selected} onSelect={setActiveCwd} />
                <ChangesPane changes={wt.changes} groups={aggregate ? changeGroups : undefined} cwd={cwd} onOpen={openChangeBrowse} onRefresh={refreshInspector} />
              </>}
            </div>

            {/* 文件树 pane */}
            <div className={`insp-pane${activeTab === 'files' ? ' on' : ''}`} id="pane-files">
              {activeTab === 'files' && <>
                <ProjectPicker projects={projects} activeCwd={selected} onSelect={setActiveCwd} />
                <FileTreePane tree={treeForPane} onOpen={openBrowse} selected={browse ? preview?.file : undefined} searchRoot={treeSearchRoot} onRefresh={refreshInspector} focusSignal={searchSignal} />
              </>}
            </div>
          </div>

        {/* 文件预览 — 分屏:位于检查器下半,上方列表(文件树/变更)保持可见,方便点选其它文件。
            cwd is the file's own (group) cwd in aggregate mode, else the selected single-project cwd. */}
        {preview && !browse && (
          <FilePreview
            open={!!preview}
            cwd={preview.cwd}
            file={preview.file}
            type={preview.type}
            onClose={() => setPreview(null)}
          />
        )}
      </aside>

      {/* 全屏文件浏览器 — 文件树/变更 tab 点击文件触发,覆盖整个工作区(左侧边栏+右大内容)。
          变更入口的左栏是变更清单(连续点选评审),文件树入口保持左树。 */}
      {browse && (
        <FileBrowser
          tree={treeForPane}
          projects={projects}
          activeCwd={selected}
          onSelectProject={setActiveCwd}
          preview={preview}
          onOpen={openBrowse}
          onClose={closeBrowse}
          source={browse}
          changes={wt.changes}
          groups={aggregate ? changeGroups : undefined}
          changesCwd={cwd}
          searchRoot={treeSearchRoot}
          onOpenChange={openChangeBrowse}
          onRefresh={refreshInspector}
        />
      )}
      {/* `/mcp` 开的那个面板。★它问的是**主机**上各 CLI 的 mcp 配置,所以带上当前工作区目录:
          项目级(.mcp.json)的服务器只有在那个目录里跑命令才看得见。 */}
      {mcpOpen && <McpPanel workspacePath={wsPath} onClose={() => setMcpOpen(false)} />}
    </div>
    </OpenFileCtx.Provider>
  )
}
