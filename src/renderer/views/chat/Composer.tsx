import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Attachment, ProviderInfo } from '@shared/types'
import { getBuiltinProvider } from '@shared/providerCatalog'
import { PERMISSION_MODES, DEFAULT_PERMISSION_MODE, permissionModeLabel, providerSupportsPermissions, providerEnforcesReadonly, type PermissionMode } from '@shared/permissions'
import { BROWSER_USE_MODES, DEFAULT_BROWSER_USE, browserUseLabel, providerSupportsBrowserUse, browserPermissionConflict, type BrowserUseMode } from '@shared/browserUse'
import { usePhysicalPress, type IsPhysical } from './cuPhysical'
import { EFFORT_LABEL, effortLevels, effectiveEffort, type Effort } from '@shared/effort'
import { COMPUTER_USE_MODES, COMPUTER_USE_CHIP, CU_HELPER_LABEL, CU_SET_MODE_ERR, computerUseConflict, providerSupportsComputerUse, type ComputerUseMode, type CuSetModeCode, type CuStatus } from '@shared/computerUse'
import { isSlashQuery, mergeCommands, type MenuCommand } from './slashCommands'
import type { ContextUsage } from '@shared/types'
import { applyListContinuation } from './listContinuation'
import { shouldOffloadPaste, pastedFileName, pastedFileNameForFile, base64OfUtf8, insertPastePlaceholder, insertPastedText, resolvePasteSelection } from './largePaste'
import { agentIcon } from '../../components/AgentLogo'
import type { CouncilApi } from '../../state/useCouncil'
import type { CouncilConfig } from '@shared/council'
import { CouncilSetup, councilStartError, type CouncilSetupHandle } from './council/CouncilSetup'
import { flashToast } from '../../components/flashToast'
import { Lightbox } from '../../components/Lightbox'
import { Sketch } from './sketch/Sketch'
import { useAttachThumbs, IMAGE_EXT, splitPath } from './attachThumbs'

// ---- module-level SVG consts (1:1 with the prototype markup) ----
const CHEV_DD = (
  <svg className="dd-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 12 15 18 9" /></svg>
)
const CHECK = (
  <svg className="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
)
const PLUS_TOOLS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg>
)
const TOOLS_SKILLS = 5
const TOOLS_MCP = 4
const SKETCH_IC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" /><path d="M14 6.5l3.5 3.5" /></svg>
)
const SKILL_IC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m12 3 2.4 5.3L20 9.6l-4 4.1.9 5.8L12 16.8 7.1 19.5l.9-5.8-4-4.1 5.6-1.3z" /></svg>
)
const PEOPLE_IC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-3 3-5 6-5s6 2 6 5M15 15c3 0 6 1.5 6 4" /></svg>
)
const PAPERCLIP = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" /></svg>
)
const SHIELD = (
  <svg className="cb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" /></svg>
)
const BROWSER_IC = (
  <svg className="cb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><circle cx="12" cy="12" r="9" /><line x1="3" y1="12" x2="21" y2="12" /><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z" /></svg>
)
const COMPUTER_IC = (
  <svg className="cb-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="3" y="4" width="18" height="12" rx="2" /><line x1="8" y1="20" x2="16" y2="20" /><line x1="12" y1="16" x2="12" y2="20" /></svg>
)
const SEND_ARROW = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="12" y1="19" x2="12" y2="5" /><polyline points="5 12 12 5 19 12" /></svg>
)
const FILE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></svg>
)
const X_ICON = (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
)
const EXPAND_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 3 21 3 21 9" /><polyline points="9 21 3 21 3 15" /><line x1="21" y1="3" x2="14" y2="10" /><line x1="3" y1="21" x2="10" y2="14" /></svg>
)
const STOP_ICON = (
  <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><rect x="5" y="5" width="14" height="14" rx="2" /></svg>
)
const COLLAPSE_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 14 10 14 10 20" /><polyline points="20 10 14 10 14 4" /><line x1="14" y1="10" x2="21" y2="3" /><line x1="3" y1="21" x2="10" y2="14" /></svg>
)

// Resolve logo bg/color/glyph from the shared provider catalog by provider id.
// Falls back to neutral values for any provider not in the catalog.
const FALLBACK_LOGO = { bg: 'oklch(70% .03 250 / .25)', color: 'var(--fg-2)', glyph: '◆' }
function logoFor(id: string): { bg: string; color: string; glyph: string } {
  const meta = getBuiltinProvider(id)
  if (!meta) return FALLBACK_LOGO
  return { bg: meta.brandBg, color: meta.brandColor, glyph: meta.glyph }
}

function fmtSize(bytes: number): string {
  if (!bytes && bytes !== 0) return ''
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}

const MAX_H = 180

// Per-chat unsent drafts, keyed by draftKey (`${wsPath} ${sessionId}`). Module-level so it survives the
// Composer being remounted on session switch (see the draft note in the component).
const draftStore: Record<string, { text: string; attachments: Attachment[] }> = {}

/** 电脑操作 chip 的全部输入(档位 / 状态由父组件的 useComputerUse 给)。remote = 窗口正在看远程主机,此时 chip 不出现(spec V2)。 */
const CU_RANK: Record<ComputerUseMode, number> = { off: 0, ask: 1, allow: 2 }

export interface ComposerComputerUse {
  supported: boolean
  mode: ComputerUseMode
  status: CuStatus | null
  busyBy?: { title: string }
  remote: boolean
  /** 返回拒绝码(restart_required 等);成功返回 null / undefined */
  setMode(m: ComputerUseMode): void | Promise<CuSetModeCode | null | void>
  stop(): void
  openSettings(): void
  /** 点开 chip 时才拉 helper 状态(从不挂载时拉) */
  refreshStatus?(): Promise<CuStatus | null>
  /** 测试注入;默认 isTrusted(cuPhysical.ts) */
  isPhysical?: IsPhysical
}

interface Props {
  providers: ProviderInfo[]
  disabled: boolean
  busy?: boolean
  /** When true, the textarea and send button are disabled (read-only imported session). */
  readOnly?: boolean
  /** When true, the workspace is archived — render an unmistakable disabled (read-only) look. */
  archived?: boolean
  /** When true, a turn is currently running. Empty input shows a stop button; non-empty shows send (queue). */
  running?: boolean
  /** Called when the user clicks the stop button or presses Escape while running. */
  onStop?: () => void
  /** True once the running turn has produced assistant output. Stopping BEFORE any output restores the
      sent message to the box (edit/resend); stopping AFTER output does not (changes may be irreversible). */
  turnHasOutput?: boolean
  onSend: (m: { agent: string; agentLabel: string; model: string; text: string; attachments: Attachment[]; permissionMode: PermissionMode; browserUse: BrowserUseMode; fast: boolean; effort?: Effort }) => void
  onPaste?: (f: { name: string; dataBase64: string }) => Promise<Attachment | null>
  // When set (with a fresh nonce), fills the textarea with a starter prompt (快捷指令 chips / workflow
  // trigger phrase / supplement quote).
  seedText?: { text: string; nonce: number; append?: boolean; swap?: string }
  // Fired the instant a seed is injected, so the parent can drop it immediately (one-shot). Without this,
  // the seed lingers in parent state and the Composer — which is remounted per session (key=draftKey) —
  // re-injects the stale seed into whatever session you switch to next (the workflow-prompt leak).
  onSeedConsumed?: () => void
  /** 受控选中态：提供时 Composer 以它为准并通过 onSelectionChange 上报变化（概览跟随）。 */
  selection?: { agentId: string; modelId: string; permissionMode?: PermissionMode; browserUse?: BrowserUseMode }
  onSelectionChange?: (s: { agentId: string; modelId: string; permissionMode: PermissionMode; browserUse: BrowserUseMode }) => void
  /** 本机扫描到的该 provider 的自定义命令/prompt + skills(经 IPC),与 Forge 内置命令一起进 "/" 菜单。 */
  dynamicCommands?: MenuCommand[]
  /** Picking a workflow entry from the "/" menu (MenuCommand.workflowId set) calls this instead of
      just filling the textarea with a template — see chooseSlash. Called with `undefined` when the
      built-in /工作流 command (MenuCommand.openLauncher) is picked: open the launcher with no
      preselected workflow (defaults to the first one) instead of seeding a chat trigger phrase. */
  onPickWorkflow?: (workflowId?: string) => void
  /** `/mcp`:打开 MCP 面板(不是发给模型的消息 —— 它是 app 自己的命令)。 */
  onOpenMcp?: () => void
  /** 这个工作区连上的 MCP 服务器(「+」菜单里列出来)。undefined = 还没取。 */
  mcpSummary?: { name: string; ok: boolean; tools?: number }[]
  /** 「+」菜单打开时通知一次 —— MCP 列表要跑 CLI,值得等到真打开再取。 */
  onToolsOpen?: () => void
  /** 模型下拉底部「管理模型…」:打开设置 → 编码代理,定位到这一家 */
  onManageModels?: (agentId: string) => void
  /** Identifies the current chat (e.g. `${wsPath}::${sessionId}`). The unsent draft (text + attachments)
      is kept PER key, so switching session/workspace hides this draft there and restores it on return —
      instead of one shared draft leaking across every session. */
  /** 「允许 LLM 自行决策」(per-workspace):开=工作流不弹选择门,主代理自填门决策直接启动。 */
  draftKey?: string
  /** Set while a workflow run is active. Puts the composer in QUEUE mode (NOT hard-disabled): the user
      can still type and send — the message queues on the main side and runs after the workflow finishes.
      This text replaces the placeholder/send-title, and the slash menu is suppressed while it's set. */
  lockedReason?: string
  /** codex 快速档(会话级,由父组件落盘)。chip 只在 codex + 模型报了快速档 + 给了 onFastChange 时出现。 */
  fast?: boolean
  /** 推理强度(会话级)。undefined = 默认 */
  effort?: Effort
  onEffortChange?: (e: Effort | undefined) => void
  onFastChange?: (on: boolean) => void
  /** AI 共商(本会话)。给了才出「AI 共商」按钮;进行中时输入框改成插话。 */
  council?: CouncilApi
  /** 电脑操作 chip(macOS)。不给 = 不出现。 */
  computerUse?: ComposerComputerUse
}

export function Composer({ providers, disabled, busy, readOnly, archived, running, onStop, turnHasOutput, onSend, onPaste, seedText, onSeedConsumed, selection, onSelectionChange, dynamicCommands, onPickWorkflow, onOpenMcp, mcpSummary, onToolsOpen, onManageModels, draftKey, lockedReason, fast, onFastChange, effort, onEffortChange, council, computerUse }: Props) {
  // Per-chat unsent draft, persisted in a module-level store keyed by draftKey. The parent remounts the
  // Composer per session (key={draftKey}), so draftKey is CONSTANT for this instance — no effect reacts
  // to it changing (that caused a re-render storm). We seed from the store on mount and write back on
  // change; a remount restores the leaving session's draft and loads the entering one. Isolated + stable.
  // `lockedReason` (set while a workflow run is active) puts the composer in QUEUE mode — it does NOT
  // hard-disable input anymore. The user can keep typing and send; the message queues on the main side
  // (ChatQueue holds it while the run2 workflow runs — see chatQueue.isRunActive) and executes in order
  // once the run finishes. Gate/decision interaction still happens via the cards above, so the slash
  // menu stays suppressed while a run is active. (See WorkspaceView's `run2Live` derivation.)
  const runQueued = !!lockedReason
  const queueing = !!busy || runQueued
  // ★共商进行中(running)回车 = 插话;暂停 / 结束后恢复普通发送。收尾(finalizing)时插话会被丢掉,干脆禁用输入。
  const councilActive = council?.active
  // ★轮间等用户(waitingForUser)时输入框是「补充」:提交同样走 interject,引擎把它归到下一轮
  const councilBreak = councilActive?.status === 'paused' && !!councilActive.waitingForUser
  const interjecting = councilActive?.status === 'running' || councilBreak
  const councilFinalizing = councilActive?.status === 'finalizing'
  const [councilOpen, setCouncilOpen] = useState(false)
  // ★设置区第一次打开才挂载(拉项目列表等),之后收起只是隐藏 —— 选好的席位不因收起而丢。
  const [councilMounted, setCouncilMounted] = useState(false)
  // 开始请求在路上时按钮禁用,双击不会发两次 council:start。
  const [councilStarting, setCouncilStarting] = useState(false)
  const councilStartingRef = useRef(false)
  // ★面板开着时发送键 = 「开始讨论」(B4):能否开始由面板报上来,开始也交给面板(配置在它那儿)
  const councilSetupRef = useRef<CouncilSetupHandle>(null)
  const [councilCanStart, setCouncilCanStart] = useState(false)
  // ★共商在跑 / 轮间等用户 / 收尾时:面板关掉、按钮禁用 —— 回车只能是插话 / 补充,不能被「开始讨论」吞掉。
  //  普通暂停(用户暂停 / 领导者失败)不算:那时可以另开一场(R9)。
  const councilLive = !!councilActive && (councilActive.status !== 'paused' || !!councilActive.waitingForUser)
  // ★普通对话正忙时回车照常排队 —— 只有「能开始」的那条路换成开始讨论
  const councilGo = !!council && councilOpen && !councilLive && !busy
  useEffect(() => { if (councilLive) setCouncilOpen(false) }, [councilLive])
  const effectiveDisabled = disabled || councilFinalizing
  const dk = draftKey ?? ''
  const [text, setText] = useState(() => (dk ? draftStore[dk]?.text : '') ?? '')
  const [attachments, setAttachments] = useState<Attachment[]>(() => (dk ? draftStore[dk]?.attachments : undefined) ?? [])
  // 图片附件的缩略图 / 看大图(和已发出的消息共用,见 attachThumbs.ts)。
  // ★只在会话内活着(不进 draftStore):它只是认图用的,丢了不影响任何语义,而把几张图的 dataURL
  //  塞进草稿缓存反而是几 MB 的常驻内存。
  const { thumbs, setThumbs, preview, setPreview, openPreview } = useAttachThumbs(attachments)
  // 正在存盘的图:远程主机上存盘要先把字节传过去,几秒钟里框里什么都没有,像是粘贴没生效。
  // 字节在手上,先画一格缩略图占位,存好后换成真附件。
  const [uploading, setUploading] = useState<{ key: string; name: string; src: string }[]>([])
  /** 绘图:null = 没开;'' = 新建空白画布;其它 = 在这张图(dataUrl)上标注。 */
  const [sketchOn, setSketchOn] = useState<string | null>(null)
  useEffect(() => { if (dk) draftStore[dk] = { text, attachments } }, [dk, text, attachments])
  // The last message we sent, so stopping the turn BEFORE the AI produced any output restores it to the
  // box for editing/resending (the user would otherwise retype/copy it back). Once the AI has output —
  // and possibly executed irreversible changes — we don't restore. Also skip if the box isn't empty.
  const lastSentRef = useRef('')
  const handleStop = () => {
    onStop?.()
    if (!turnHasOutput && !text.trim() && lastSentRef.current) setText(lastSentRef.current)
  }
  const [localAgentId, setLocalAgentId] = useState<string>('')
  const [localModelId, setLocalModelId] = useState<string>('')
  const [localPerm, setLocalPerm] = useState<PermissionMode>(DEFAULT_PERMISSION_MODE)
  // ★浏览器开关和权限档并排受控:默认关(DEFAULT_BROWSER_USE),同样走 controlled/local 两套存法。
  const [localBrowserUse, setLocalBrowserUse] = useState<BrowserUseMode>(DEFAULT_BROWSER_USE)
  const controlled = selection !== undefined
  const agentId = controlled ? selection!.agentId : localAgentId
  const modelId = controlled ? selection!.modelId : localModelId
  const permissionMode = (controlled ? selection!.permissionMode : localPerm) ?? DEFAULT_PERMISSION_MODE
  const browserUse = (controlled ? selection!.browserUse : localBrowserUse) ?? DEFAULT_BROWSER_USE
  const setAgentId = (id: string) => { if (controlled) onSelectionChange?.({ agentId: id, modelId, permissionMode, browserUse }); else setLocalAgentId(id) }
  const setModelId = (id: string) => { if (controlled) onSelectionChange?.({ agentId, modelId: id, permissionMode, browserUse }); else setLocalModelId(id) }
  const setPermissionMode = (m: PermissionMode) => { if (controlled) onSelectionChange?.({ agentId, modelId, permissionMode: m, browserUse }); else setLocalPerm(m) }
  const setBrowserUse = (m: BrowserUseMode) => { if (controlled) onSelectionChange?.({ agentId, modelId, permissionMode, browserUse: m }); else setLocalBrowserUse(m) }
  const [openMenu, setOpenMenu] = useState<'agent' | 'ver' | 'perm' | 'browser' | 'computer' | 'tools' | null>(null)
  // Slash-command menu: shown while typing a "/token" (before any space). slashSel = highlighted row;
  // slashDismissed lets Esc close it until the query changes.
  const [slashSel, setSlashSel] = useState(0)
  const [slashDismissed, setSlashDismissed] = useState(false)
  const [customModelMode, setCustomModelMode] = useState(false)
  const [customModelInput, setCustomModelInput] = useState('')
  const [expanded, setExpanded] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const slashPopRef = useRef<HTMLDivElement>(null)

  // Only installed providers are selectable (an uninstalled CLI can't run).
  const installedProviders = useMemo(() => providers.filter(p => p.installed), [providers])

  // Seed agent + its first model once providers arrive; keep selection valid as install state changes.
  // In controlled mode, the parent owns initial values — skip seeding.
  useEffect(() => {
    if (controlled) return
    if (!installedProviders.length) return
    if (localAgentId && installedProviders.some(p => p.id === localAgentId)) return
    const seed = installedProviders[0]
    setLocalAgentId(seed.id)
    setLocalModelId(seed.models[0]?.id ?? '')
  }, [installedProviders, localAgentId, controlled])

  // Close the open menu on an outside click (matches the prototype's document click handler).
  useEffect(() => {
    if (!openMenu) return
    function onDocClick(e: MouseEvent) {
      const t = e.target as Element | null
      if (t && t.closest('.menu')) return
      setOpenMenu(null)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [openMenu])

  const menuSkills = useMemo(() => (dynamicCommands ?? []).filter(c => c.kind === 'skill'), [dynamicCommands])
  const agent = useMemo(() => providers.find(p => p.id === agentId), [providers, agentId])
  const models = agent?.models ?? []
  // 模型选择器左栏正在看的那一家(没点开时 = 当前代理)
  const [browseId, setBrowseId] = useState<string | null>(null)
  const browse = useMemo(() => providers.find(p => p.id === (browseId ?? agentId)) ?? agent, [providers, browseId, agentId, agent])
  const browseModels = browse?.models ?? []
  const browsingOther = !!browse && browse.id !== agentId
  const model = models.find(m => m.id === modelId)
  /** 左栏点到别家时,底部那两项(推理强度 / 快速)跟着**正在看的那一家**走 —— 否则点了 Codex
   *  却还显示 Claude 的档位,或者干脆不显示(用户报的「选了 codex 但是没有推理强度」)。 */
  const browseModel = browsingOther ? browseModels[0] : model
  // 浏览器开关只在支持的 provider(目前只有 claude)上出,别处显示一个点了没用的开关比不显示更糟。
  const browserUseSupported = providerSupportsBrowserUse(agentId)
  // 「完全访问」+「每次询问」这组合下 CLI 不升门,「每次询问」是假的——这里只报,不自动降档(见 shared/browserUse.ts)。
  const browserConflict = browserUseSupported ? browserPermissionConflict(browserUse, permissionMode) : null
  // codex 快速档:只在 codex 且所选模型在 models_cache 里报了 priority 档时出现;没有档位信息就不出。
  // 推理强度:这个代理 / 模型支持哪些档;会话里存的档在当前模型下不可用就按默认处理(不传参数)
  const effortOpts = onEffortChange ? effortLevels(agentId, model) : null
  const effortNow = effortOpts ? effectiveEffort(agentId, model, effort) : undefined
  /** 菜单底部那一排档位:按**正在看的那一家 + 它的模型**算。 */
  const browseEffortOpts = onEffortChange ? effortLevels(browse?.id ?? agentId, browseModel) : null
  const fastAvailable = agentId === 'codex' && model?.fastTier === true && !!onFastChange
  /** 菜单里那一行:看的是哪一家就按哪一家算。 */
  const fastShown = browse?.id === 'codex' && browseModel?.fastTier === true && !!onFastChange
  const fastOn = fastAvailable && fast === true
  // ★★设计 §4.3 的原话是「Forge **拒绝**这个组合」——所以不只是提示,这一轮**发不出去**:
  //  只提示不拦住的话,chip 上还写着「每次询问」、回车照样发,而这一轮是 bypassPermissions + --chrome,
  //  浏览器里的任何动作都没有一道门。拦的是**发送**(输入框照旧能打字,草稿不丢),横幅继续在下面
  //  当解释;两个 chip 都没禁用,改权限档或改浏览器档任意一个就立刻解锁 —— 不替用户改任何一个。
  const browserBlocked = !!browserConflict
  // 电脑操作:chip 显示条件 = 平台支持 + provider 在能力表里 + 不是在看远程主机。冲突同样拦整轮发送,横幅沿用浏览器那条。
  const cuShown = !!computerUse && computerUse.supported && !computerUse.remote && providerSupportsComputerUse(agentId)
  // 状态还不知道时按「都正常」算:只读 / codex 非完全访问这两条和 helper 状态无关,不能等状态到了才挡。
  const cuConflict = cuShown
    ? computerUseConflict({ mode: computerUse!.mode, perm: permissionMode, provider: agentId, status: computerUse!.status ?? { supported: true, osOK: true, helper: 'ok', screen: true, ax: true } })
    : null
  const cuBlocked = !!cuConflict
  const [cuRestart, setCuRestart] = useState(false)
  const [cuErr, setCuErr] = useState<CuSetModeCode | null>(null)
  // C: a helper that won't start says so (组件异常 / 组件缺失); its screen/ax are false only because nobody could ask
  const cuHelperBad = cuShown && !!computerUse!.status && computerUse!.status.helper !== 'ok'
  const cuNeedsGrant = cuShown && !!computerUse!.status && (!computerUse!.status.screen || !computerUse!.status.ax)
  const cuDisabled = !!readOnly || !!computerUse?.busyBy || (computerUse?.mode === 'off' && permissionMode === 'readonly')
  const [cuConfirm, setCuConfirm] = useState(false)
  // 回到窗口时刷新:用户刚去系统设置里授了权。只对已经开过 / 已经看到缺授权的人做,从没用过的人不去碰 helper。
  const cuRefresh = computerUse?.refreshStatus
  const cuWatch = cuShown && (computerUse!.mode !== 'off' || cuNeedsGrant)
  useEffect(() => {
    if (!cuWatch || !cuRefresh) return
    const onFocus = () => { void cuRefresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [cuWatch, cuRefresh])
  useEffect(() => {
    if (!cuConfirm) return
    const h = setTimeout(() => setCuConfirm(false), 5000)
    return () => clearTimeout(h)
  }, [cuConfirm])
  async function onCuChip() {
    if (!computerUse) return
    if (cuRestart) {
      // 有任务在跑时重启会把它打断:第一下只换成确认,第二下才重启
      if ((busy || running) && !cuConfirm) { setCuConfirm(true); return }
      void window.forge.appRelaunch?.({ computerUse: true }); setOpenMenu(null); return
    }
    if (openMenu === 'computer') { setOpenMenu(null); return }
    setCuErr(null)
    // 档位关着或缺授权时缓存的状态可能是旧的(刚去授过权),每次都重新问
    let st = computerUse.status
    if ((!st || computerUse.mode === 'off' || !st.screen || !st.ax) && computerUse.refreshStatus) st = (await computerUse.refreshStatus()) ?? st
    // a broken helper while the mode is on must not trap the user: the menu still offers 关闭 / 停止
    if (st && st.helper !== 'ok' && computerUse.mode !== 'off') { setOpenMenu('computer'); return }
    if (st && (st.helper !== 'ok' || !st.screen || !st.ax)) { computerUse.openSettings(); return }
    setOpenMenu('computer')
  }
  // I-2:放宽(关→开、询问→放行)和浮窗的「允许」同一道物理按下检查;收窄(→关闭、放行→询问)和停止键盘照样能按
  const cuPress = usePhysicalPress(computerUse?.isPhysical)
  const cuWidens = (m: ComputerUseMode) => CU_RANK[m] > CU_RANK[computerUse?.mode ?? 'off']
  async function pickCuMode(m: ComputerUseMode) {
    const code = await computerUse!.setMode(m)
    if (code === 'restart_required') { setCuRestart(true); setOpenMenu(null); return }
    if (code) { setCuErr(code); return }
    setOpenMenu(null)
  }
  const cuLabel = !computerUse ? '' : computerUse.busyBy ? `电脑 · ${computerUse.busyBy.title}在用` : cuRestart ? (cuConfirm ? '确认重启 · 会中断运行中的任务' : '电脑 · 需重启') : cuHelperBad ? `电脑 · ${CU_HELPER_LABEL[computerUse.status!.helper]}` : cuNeedsGrant ? '电脑 · 需授权' : COMPUTER_USE_CHIP[computerUse.mode]

  function chooseModel(id: string) {
    // 左边看的是另一家:换代理 + 这家的这个模型,一步到位
    if (browse && browse.id !== agentId) {
      if (controlled) onSelectionChange?.({ agentId: browse.id, modelId: id, permissionMode, browserUse })
      else { setLocalAgentId(browse.id); setLocalModelId(id) }
    } else setModelId(id)
    setOpenMenu(null)
  }

  function openCustomModel() {
    setCustomModelMode(true)
    setCustomModelInput('')
  }

  function confirmCustomModel() {
    const v = customModelInput.trim()
    if (v) setModelId(v)
    setCustomModelMode(false)
    setCustomModelInput('')
    setOpenMenu(null)
  }

  // After a programmatic edit (list continuation) sets `text`, restore the caret to the intended spot —
  // a controlled textarea otherwise jumps the caret to the end on re-render.
  const pendingCursor = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (pendingCursor.current != null && taRef.current) {
      const c = pendingCursor.current
      taRef.current.selectionStart = taRef.current.selectionEnd = c
      pendingCursor.current = null
    }
  }, [text])

  function autosize() {
    const ta = taRef.current
    if (!ta) return
    if (expanded) {
      // Enlarged mode: a tall fixed editing area so long input is easy to read/edit.
      const big = Math.round((typeof window !== 'undefined' ? window.innerHeight : 800) * 0.55)
      ta.style.height = big + 'px'
      return
    }
    ta.style.height = 'auto'
    ta.style.height = Math.min(ta.scrollHeight, MAX_H) + 'px'
  }

  // Re-apply sizing whenever the enlarge toggle flips.
  useEffect(() => { autosize() }, [expanded])

  // 快捷指令 chips seed the composer with a starter prompt; focus so the user can edit/send.
  useEffect(() => {
    if (!seedText) return
    // swap:草稿就是上一次填进来的那句(没改过)→ 换掉它,换个建议答复不会叠成两段。
    if (seedText.append) setText(t => (t.trim() && t.trim() !== seedText.swap?.trim() ? `${t.replace(/\s+$/, '')}\n\n` : '') + seedText.text)
    else setText(seedText.text)
    const ta = taRef.current
    if (ta) { ta.focus(); requestAnimationFrame(autosize) }
    // One-shot: tell the parent to drop the seed now so it can't be re-injected into another session on
    // the next remount (see onSeedConsumed).
    onSeedConsumed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedText?.nonce])

  function resetBox() {
    setText('')
    setAttachments([])
    // Reset to natural single-row height (matches the prototype's `autosize()` after
    // clearing). A hardcoded MIN_H px is shorter than one line + padding, which forces
    // a stray scrollbar after sending.
    const ta = taRef.current
    if (ta) { if (expanded) autosize(); else ta.style.height = 'auto' }
  }

  async function startCouncil(cfg: CouncilConfig) {
    if (!council || councilStartingRef.current) return
    councilStartingRef.current = true
    setCouncilStarting(true)
    try {
      await council.start(cfg)
    } catch (e) {
      flashToast(councilStartError(e))
      return
    } finally {
      councilStartingRef.current = false
      setCouncilStarting(false)
    }
    resetBox()
    setCouncilOpen(false)
  }

  function send() {
    if (councilGo) { councilSetupRef.current?.start(); return }
    const t = text.trim()
    if (!t || effectiveDisabled || uploading.length) return
    if (interjecting && council && councilActive) {
      // 插话只带文字;附件留在框里,不悄悄丢。
      council.interject(councilActive.id, t)
      setText('')
      return
    }
    if (!agent) return
    // 被拒绝的浏览器档 + 权限档组合:回车这条路也必须拦(按钮禁用只挡鼠标那一半)。
    if (browserBlocked || cuBlocked) return
    onSend({ agent: agent.id, agentLabel: agent.displayName, model: modelId, text: t, attachments, permissionMode, browserUse, fast: fastOn, effort: effortNow })
    lastSentRef.current = t
    resetBox()
  }

  // Slash-command dropdown (derived each render). Only while typing a "/token" and not dismissed.
  const slashCmds = (!disabled && !readOnly && !archived && !runQueued && !interjecting && isSlashQuery(text) && !slashDismissed)
    ? mergeCommands(agentId, text, dynamicCommands ?? [])
    : []
  const showSlash = slashCmds.length > 0
  const slashActive = showSlash ? Math.min(slashSel, slashCmds.length - 1) : 0
  /** 把「/」菜单打开(用户在「+」菜单里点了「全部」)。 */
  function openSlashMenu() {
    setText('/')
    setSlashDismissed(false)
    const ta = taRef.current
    if (ta) { ta.focus(); requestAnimationFrame(autosize) }
  }
  function chooseSlash(c: MenuCommand) {
    // A workspace-workflow entry (Task 13): hand off to the parent instead of filling the (empty)
    // template verbatim — the parent seeds a workflow-scoped trigger phrase via its own seedText
    // plumbing (same mechanism as the 快捷指令 chips), so the user types the task and sends normally.
    if (c.workflowId) { setText(''); onPickWorkflow?.(c.workflowId) }
    // The built-in /工作流 command: open the run2 launcher with no preselection instead of seeding a
    // chat message (chat is pure chat — a seeded trigger phrase never auto-starts a workflow).
    else if (c.openLauncher) { setText(''); onPickWorkflow?.(undefined) }
    // `/mcp`:开面板,不往输入框里塞字 —— 它不是一句要发给模型的话。
    else if (c.openMcp) { setText(''); onOpenMcp?.() }
    else setText(c.template)
    setSlashDismissed(true)
    const ta = taRef.current
    if (ta) { ta.focus(); requestAnimationFrame(autosize) }
  }
  // Keep the highlighted slash row in view as ↑/↓ moves past the visible window.
  useEffect(() => {
    if (!showSlash) return
    try { slashPopRef.current?.querySelector('.slash-item.on')?.scrollIntoView({ block: 'nearest' }) } catch { /* jsdom / unsupported */ }
  }, [slashActive, showSlash])

  async function pickFiles() {
    const a = await window.forge.openFiles()
    if (a && a.length) setAttachments(prev => [...prev, ...a])
  }

  function removeAttach(idx: number) {
    setAttachments(prev => prev.filter((_, i) => i !== idx))
  }

  // ── 把文件拖进输入框 ──────────────────────────────────────────────────────────────────
  // 用户原话:「我将文件 拖拽到 输入框,应该跟粘贴或者上传一样,就被当前输入框引用」。
  //
  // ★对齐的是**「上传」**(附加文件按钮):访达来的文件按 `{name, path, size}` 直接引用原文件,
  //  不复制、不把字节搬过 IPC —— 拖一段 2G 的录屏进来不该把 app 卡死。也因此不插 [文件名] 占位符:
  //  拖放没有「插入点」这回事(光标停在哪儿跟你把文件扔在哪儿毫无关系),上传按钮也不插。
  // ★★从网页里拖出来的图片**没有本机路径**(它只是内存里的一段字节),那一类回落到粘贴那条路存盘。
  //  两种来源在 DataTransfer 里长得一模一样,不分开处理就会静默丢文件。
  const [dropping, setDropping] = useState(false)
  // 进/出要配对着数:拖过输入框里任何一个子元素(chip、按钮、textarea)都会各来一对 enter/leave,
  // 只看 leave 就会在还悬在框里的时候把高亮灭掉,一路闪。
  const dragDepth = useRef(0)
  const dropDisabled = effectiveDisabled || readOnly || archived
  const isFileDrag = (dt: DataTransfer | null) => !!dt && Array.from(dt.types ?? []).includes('Files')

  /**
   * ★★文件拖拽一律 preventDefault + stopPropagation,**连只读会话也不例外**:
   *  不拦,Electron 就把整个窗口导航到那个 `file://` 地址(白屏,没有地址栏可退回来);
   *  不 stopPropagation,窗口级兜底(shell/dropGuard.ts)会把 dropEffect 改回 'none',
   *  光标就在唯一能放的地方显示「不能放」。收不收附件是另一回事,由 dropDisabled 单独决定。
   */
  function onDragOverComposer(e: React.DragEvent) {
    if (!isFileDrag(e.dataTransfer)) return
    e.preventDefault(); e.stopPropagation()
    e.dataTransfer.dropEffect = dropDisabled ? 'none' : 'copy'
  }
  function onDragEnterComposer(e: React.DragEvent) {
    if (!isFileDrag(e.dataTransfer) || dropDisabled) return
    e.preventDefault(); e.stopPropagation()
    dragDepth.current += 1
    setDropping(true)
  }
  function onDragLeaveComposer(e: React.DragEvent) {
    if (!isFileDrag(e.dataTransfer)) return
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (!dragDepth.current) setDropping(false)
  }
  async function onDropComposer(e: React.DragEvent) {
    if (!isFileDrag(e.dataTransfer)) return
    e.preventDefault(); e.stopPropagation()
    dragDepth.current = 0
    setDropping(false)
    if (dropDisabled) return
    const files = Array.from(e.dataTransfer.files ?? [])
    const byPath: Attachment[] = []
    const byBytes: File[] = []
    for (const f of files) {
      // filePath 是 preload 的 webUtils.getPathForFile(Electron 32 起 `File.path` 已经没了)。
      // 老客户端 / 手机端没有这个方法 —— 不是错误,回落到存盘那条路就好。
      let p = ''
      try { p = window.forge.filePath?.(f) ?? '' } catch { p = '' }
      if (p) byPath.push({ name: f.name, path: p, size: f.size })
      else byBytes.push(f)
    }
    if (byPath.length) setAttachments(prev => [...prev, ...byPath])
    if (byBytes.length) await saveFilesAsAttachments(byBytes)
  }

  /**
   * 把一批「只有字节、没有本机路径」的文件存成附件(粘贴的截图、从网页里拖出来的图)。
   * 存盘走的是 onPaste(chatSavePaste),落在 `.forge/attachments` 下。
   * 粘贴和拖拽共用这一份 —— 两处各写一遍的话,重名去重、缩略图、失败跳过这些细节迟早会走岔。
   */
  async function saveFilesAsAttachments(files: File[]): Promise<Attachment[]> {
    if (!onPaste) return []
    const saved: Attachment[] = []
    for (const file of files) {
      const dataBase64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const res = String(reader.result)
          const i = res.indexOf('base64,')
          resolve(i >= 0 ? res.slice(i + 'base64,'.length) : res)
        }
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      // 剪贴板截图没有真名字(Chrome 一律 image.png),改成 img-时分秒;用户自己起的名字原样保留。
      let att: Attachment | null = null
      const name = pastedFileNameForFile(file.name, new Date())
      const key = `${name}::${Math.random()}`
      if (file.type.startsWith('image/')) setUploading(prev => [...prev, { key, name, src: `data:${file.type};base64,${dataBase64}` }])
      try {
        att = await onPaste({ name, dataBase64 })
      } catch {
        att = null
      } finally {
        setUploading(prev => prev.filter(u => u.key !== key))
      }
      if (!att) continue
      // 缩略图:字节就在手上,不必再读盘。三张图都叫 img-xxxxxx.png,一眼看图比读名字快得多。
      if (file.type.startsWith('image/')) setThumbs(prev => ({ ...prev, [att!.path]: `data:${file.type};base64,${dataBase64}` }))
      saved.push(att)
      setAttachments(prev => [...prev, att!])
    }
    return saved
  }

  // 全局快捷键截的图(主进程推过来):和粘贴一张图走同一条路 —— 存盘、缩略图、进附件。
  useEffect(() => window.forge?.onMainAttachImage?.(async (img) => {
    if (!onPaste) return
    let att: Attachment | null = null
    const key = `${img.name}::${Math.random()}`
    setUploading(prev => [...prev, { key, name: img.name, src: `data:image/png;base64,${img.dataBase64}` }])
    try { att = await onPaste(img) } catch { att = null } finally { setUploading(prev => prev.filter(u => u.key !== key)) }
    if (!att) return
    setThumbs(prev => ({ ...prev, [att!.path]: `data:image/png;base64,${img.dataBase64}` }))
    setAttachments(prev => [...prev, att!])
    taRef.current?.focus()
  }), [onPaste])

  async function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const cd = e.clipboardData
    if (!cd) return
    const files = cd.files
    // Very large TEXT paste (no files): offload to a temp-file attachment instead of dumping it into the
    // controlled textarea — a huge value makes every later keystroke re-render + reflow, so typing lags
    // badly behind the IME. The chip is one-click removable and the agent reads it via the 附件 path.
    if ((!files || !files.length) && onPaste) {
      const pasted = cd.getData('text')
      if (pasted && shouldOffloadPaste(pasted)) {
        e.preventDefault()
        // 选区要在 await 之前读:onPaste 是异步的,等它回来时 textarea 的选区早就不是粘贴那一刻了。
        const ta = taRef.current
        const selStart = ta?.selectionStart ?? text.length
        const selEnd = ta?.selectionEnd ?? text.length
        const name = pastedFileName(pasted, new Date())
        // 正文也要在 await 之前留一份快照:下面用它跟「最新正文」比对,判断当时的选区还准不准。
        const textAtPaste = text
        // onPaste 是存盘 IPC(chatSavePaste):盘满 ENOSPC、无权限 EPERM、只读工作树都会 reject。
        // preventDefault() 已经把原生粘贴吃掉了,这里不接住的话异常会变成控制台里一条没人理的
        // unhandled rejection,用户粘的正文就此凭空消失。reject 和 handler 主动返回的 null 是
        // 同一种「转文件失败」,所以都归到 att=null,走下面与 `att === null` 相同的兜底分支
        // (插回原文,见 insertPastedText 的注释)。
        let att: Attachment | null = null
        try {
          att = await onPaste({ name, dataBase64: base64OfUtf8(pasted) })
        } catch {
          att = null
        }
        // ★ 一律用函数式更新。`text` 是 await 之前捕获的闭包值,存盘那几百毫秒里用户还在打字 ——
        // 直接 setText(insertPastePlaceholder(text, …)) 会把这期间敲进去的字连同光标一起回滚掉。
        // 选区落点的取舍见 resolvePasteSelection 的注释(原位 vs 追加到末尾)。
        // 注:updater 里写 pendingCursor 是刻意的 —— 只有在 updater 内部才拿得到最新正文,而这段
        // 计算是幂等的(同一个 prev 永远算出同一个 caret),React 严格模式重复调用也无副作用。
        setText(prev => {
          const sel = resolvePasteSelection(prev, textAtPaste, selStart, selEnd)
          const next = att
            // 在粘贴处留一个 [文件名] 占位:附件本身是无序的一排 chip,只有正文里的占位符能说清
            // 「这个报错」「那份配置」分别指哪一个。用 att.name 而不是 name —— 主进程可能因重名改过名。
            ? insertPastePlaceholder(prev, sel.start, sel.end, att.name || name)
            // 存盘失败(onPaste 返回 null):e.preventDefault() 已经把原生粘贴吃掉了,这里不补的话
            // 用户粘的东西凭空消失、连个占位符都没有。转文件只是优化,失败就退回原生行为把原文插回去 ——
            // 大文本留在输入框里会卡,但「卡」远好过「丢」。
            : insertPastedText(prev, sel.start, sel.end, pasted)
          pendingCursor.current = next.caret
          return next.text
        })
        if (att) setAttachments(prev => [...prev, att])
        return
      }
    }
    if (!files || !files.length || !onPaste) return
    e.preventDefault()
    // 文件/图片粘贴以前只 push 附件、不动正文 —— 于是粘三张图就是三个孤立 chip,正文里没有任何位置标记,
    // agent 和用户都分不清「这张」「那张」各指哪句话。这里与大文本粘贴走同一套:在粘贴处留 [文件名] 占位。
    // 选区同样要在 await 之前读(存盘期间用户还在打字),判定逻辑复用 resolvePasteSelection。
    const ta = taRef.current
    const selStart = ta?.selectionStart ?? text.length
    const selEnd = ta?.selectionEnd ?? text.length
    const textAtPaste = text
    const saved = await saveFilesAsAttachments(Array.from(files))
    // 占位符一次性插完(而不是每个文件插一次):setText 的 updater 不保证同步执行,循环里插会拿到陈旧的
    // 光标位置,后面几个占位符就会互相踩。攒齐再插,updater 内部按顺序推进插入点,天然保住粘贴顺序。
    // 存盘失败的文件不在 saved 里 —— 没有附件的占位符是在骗 agent。
    if (saved.length) {
      setText(prev => {
        const sel = resolvePasteSelection(prev, textAtPaste, selStart, selEnd)
        let cur = prev, start = sel.start, end = sel.end
        for (const a of saved) {
          const r = insertPastePlaceholder(cur, start, end, a.name)
          cur = r.text
          start = end = r.caret
        }
        pendingCursor.current = start
        return cur
      })
    }
  }

  const logo = logoFor(agent?.id ?? '')

  return (
    <div className="composer-wrap">
      {/* ★开始被拦的情形:普通对话忙、本会话有工作流在跑/排队(runQueued,同理占着会话)、开始请求在路上、
          已有一场共商未结束、输入框本身不可用。 */}
      {council && councilMounted && (
        <CouncilSetup
          ref={councilSetupRef}
          onCanStartChange={setCouncilCanStart}
          hidden={!councilOpen}
          providers={providers}
          lastConfig={council.lastConfig}
          projects={council.projects}
          topic={text}
          attachments={attachments}
          blocked={!!busy || runQueued || councilStarting || interjecting || councilFinalizing || effectiveDisabled || !!readOnly || !!archived}
          onStart={startCouncil}
        />
      )}
      <div
        className={`composer${archived ? ' archived' : ''}${dropping ? ' dropping' : ''}`}
        onDragEnter={onDragEnterComposer}
        onDragOver={onDragOverComposer}
        onDragLeave={onDragLeaveComposer}
        onDrop={onDropComposer}
      >
        <div className="composer-attach" id="composerAttach">
          {attachments.map((a, i) => {
            const isImage = !!thumbs[a.path] || IMAGE_EXT.test(a.name)
            const label = `${a.name} · ${fmtSize(a.size)}`
            // ★★图片画成缩略图格子而不是一行文件名:用户 2026-10-06 一次拖进二十来张 32 位哈希名的 jpg,
            //   每个 chip 宽度刚好过半,只能一行一个,把输入框整个顶出视口,而 18px 的小图标根本认不出是哪张。
            //   名字仍留在 DOM 里(视觉隐藏 + title),屏幕阅读器和悬停都看得到。
            if (isImage) return (
              <span className="attach-chip is-image" key={a.path + '::' + i} title={label}>
                <span
                  className="attach-view" role="button" tabIndex={0} aria-label={`查看 ${a.name}`}
                  onClick={() => openPreview(a)}
                  onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPreview(a) } }}
                >
                  {thumbs[a.path]
                    ? <img className="attach-thumb" src={thumbs[a.path]} alt="" />
                    : <span className="attach-ph" aria-hidden="true">{(a.name.split('.').pop() || '').toUpperCase()}</span>}
                </span>
                <span className="attach-name">{a.name}</span>
                {onPaste && thumbs[a.path] && (
                  <button className="attach-draw" data-draw={a.name} title={`在 ${a.name} 上标注`} aria-label={`在 ${a.name} 上标注`}
                    onClick={() => setSketchOn(thumbs[a.path])}>{SKETCH_IC}</button>
                )}
                <button title={`移除 ${a.name}`} onClick={e => { e.stopPropagation(); removeAttach(i) }}>{X_ICON}</button>
              </span>
            )
            return (
              <span className="attach-chip" key={a.path + '::' + i} title={label}>
                {FILE_ICON}
                <span className="attach-name">{a.name}</span> <span className="sz">{fmtSize(a.size)}</span>
                <button title={`移除 ${a.name}`} onClick={() => removeAttach(i)}>{X_ICON}</button>
              </span>
            )
          })}
          {uploading.map(u => (
            <span className="attach-chip is-image is-uploading" key={u.key} title={u.name} aria-busy="true">
              <span className="attach-view"><img className="attach-thumb" src={u.src} alt="" /></span>
              <span className="attach-name">{u.name}</span>
            </span>
          ))}
        </div>
        {preview ? <Lightbox src={preview.src} alt={preview.alt} onClose={() => setPreview(null)} /> : null}
        {sketchOn !== null && (
          <Sketch
            baseImage={sketchOn || undefined}
            onClose={() => setSketchOn(null)}
            onDone={async (dataBase64) => {
              setSketchOn(null)
              // 和粘贴图片同一条路:存成工作区里的临时文件,拿回一个附件
              const att = await onPaste?.({ name: pastedFileNameForFile('image.png', new Date()).replace(/^img-/, 'sketch-'), dataBase64 }).catch(() => null)
              if (att) setAttachments(prev => [...prev, att])
            }}
          />
        )}
        {showSlash && (
          <div className="slash-pop" role="listbox" aria-label="斜杠命令" ref={slashPopRef}>
            <div className="slash-hd">命令 · {agent?.displayName ?? agentId}</div>
            {slashCmds.map((c, i) => (
              <button
                key={c.cmd}
                type="button"
                role="option"
                aria-selected={i === slashActive}
                className={'slash-item' + (i === slashActive ? ' on' : '')}
                onMouseEnter={() => setSlashSel(i)}
                onMouseDown={e => { e.preventDefault(); chooseSlash(c) }}
              >
                <span className="slash-cmd">{c.cmd}</span>
                <span className="slash-title">
                  {c.title}
                  {c.kind !== 'forge' && <span className="slash-tag">{c.kind === 'skill' ? '技能' : '本机'}</span>}
                </span>
                <span className="slash-desc">{c.desc || '本机自定义命令'}</span>
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={taRef}
          id="composerInput"
          rows={1}
          placeholder={councilBreak ? '补充' : interjecting ? '插话' : runQueued ? lockedReason : archived ? '工作区已归档，只能查看历史。恢复后才能继续会话。' : readOnly ? '只读会话 · 请点击上方「基于此历史继续」按钮开始新对话' : council && councilOpen ? '议题' : busy ? '当前任务执行中… 继续输入将排队,依次发送' : '给主代理下达任务…  ↩ 发送 · ⇧↩ 换行 · 可粘贴 / 拖入文件、截图'}
          value={text}
          disabled={effectiveDisabled || readOnly}
          onChange={e => {
            const v = e.target.value
            setText(v); setSlashSel(0)
            if (!isSlashQuery(v)) setSlashDismissed(false)   // reset so a fresh "/" re-opens the menu
            autosize()
          }}
          onPaste={handlePaste}
          onKeyDown={e => {
            // Slash menu owns navigation keys while open.
            if (showSlash) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSlashSel(s => Math.min(s + 1, slashCmds.length - 1)); return }
              if (e.key === 'ArrowUp') { e.preventDefault(); setSlashSel(s => Math.max(s - 1, 0)); return }
              if (e.key === 'Escape') { e.preventDefault(); setSlashDismissed(true); return }
              if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing && !e.shiftKey) {
                e.preventDefault(); chooseSlash(slashCmds[slashActive]); return
              }
            }
            // Shift+Tab cycles the permission mode (只读审阅 → 自动 → 完全访问 → …). Bound to THIS
            // textarea's keydown on purpose, so it's scoped to the focused composer — never a global
            // shortcut. Mirrors clicking through the split-button picker.
            if (e.key === 'Tab' && e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              const order = PERMISSION_MODES.map(m => m.id)
              const i = order.indexOf(permissionMode)
              setPermissionMode(order[(i + 1) % order.length])
              return
            }
            if (e.key === 'Escape' && running) { e.preventDefault(); handleStop(); return }
            if (e.key !== 'Enter') return
            // Never send mid-IME-composition (Chinese/Japanese/etc.) — that Enter just
            // commits the candidate. Sending here would fire half-typed pinyin.
            if (e.nativeEvent.isComposing) return
            // Shift+Enter inserts a newline (native).
            if (e.shiftKey) return
            // Smart list continuation: on a list line, plain Enter continues the list (1.→2., -→-,
            // - [x]→- [ ]) or exits an empty item — instead of sending. ⌘/Ctrl+Enter always sends, so
            // it's the escape hatch to send a message that ends in a list.
            if (!e.metaKey && !e.ctrlKey) {
              const ta = e.currentTarget
              const edit = applyListContinuation(ta.value, ta.selectionStart, ta.selectionEnd)
              if (edit) {
                e.preventDefault()
                pendingCursor.current = edit.cursor
                setText(edit.value)
                autosize()
                return
              }
            }
            e.preventDefault()
            send()
          }}
        />
        {/* 排队提示。placeholder 里本来就写了「继续输入将排队」,但 placeholder 只在输入框为空时可见 ——
            用户一开始打字它就消失,等按下回车那一刻反而什么都看不到,于是「我明明看它答完了,怎么没发出去」。
            这条在**有字且当前回合仍在进行**时常驻,让「这条会排队」在真正要发送的那一刻仍然在场。
            (provider 一轮里可能分多次输出,「看起来答完了」并不等于回合结束,所以这个错觉很常见。) */}
        {busy && !runQueued && !archived && !readOnly && text.trim() !== '' && (
          <div className="composer-queue-hint">当前回合仍在进行 · 这条会排队,结束后自动发送</div>
        )}
        <div className="composer-bar">
          {/* 「+」:附件、电脑操作、浏览器、AI 共商都收在这里。开着的工具以 chip 留在「+」右边(下面各自的条件),
              关着就不占工具栏 —— 平时只剩代理 / 模型 / 权限三个。各工具自己的菜单和检查逻辑原样复用。 */}
          <div className={'menu' + (openMenu === 'tools' ? ' open' : '')} id="toolsMenu">
            <button className="cb-btn cb-tools" data-menu="toolsMenu" title="添加文件和工具" aria-label="添加文件和工具"
              onClick={() => { if (openMenu !== 'tools') onToolsOpen?.(); setOpenMenu(openMenu === 'tools' ? null : 'tools') }}>{PLUS_TOOLS}</button>
            <div className="menu-pop tools-pop">
              <button className="menu-item tools-item" data-tool="attach" onClick={() => { setOpenMenu(null); pickFiles() }}>
                <span className="ti-ic">{PAPERCLIP}</span><span className="ti-t">添加图片或文件</span>
              </button>
              {onPaste && (
                <button className="menu-item tools-item" data-tool="sketch" onClick={() => { setOpenMenu(null); setSketchOn('') }}>
                  <span className="ti-ic">{SKETCH_IC}</span><span className="ti-t">绘图</span>
                </button>
              )}
              {(cuShown || browserUseSupported) && <div className="tools-sep" />}
              {cuShown && (
                <button className="menu-item tools-item" data-tool="computer" disabled={cuDisabled}
                  onClick={() => { setOpenMenu(null); void onCuChip() }}>
                  <span className="ti-ic">{COMPUTER_IC}</span><span className="ti-t">电脑操作</span>
                  <span className={'ti-st' + (computerUse!.mode !== 'off' ? ' on' : '')}>{cuLabel.replace(/^电脑 · /, '')}</span>
                </button>
              )}
              {browserUseSupported && (
                <button className="menu-item tools-item" data-tool="browser" onClick={() => setOpenMenu('browser')}>
                  <span className="ti-ic">{BROWSER_IC}</span><span className="ti-t">浏览器</span>
                  <span className={'ti-st' + (browserUse !== 'off' ? ' on' : '')}>{browserUseLabel(browserUse)}</span>
                </button>
              )}
              {council && !readOnly && !archived && (
                <>
                  <div className="tools-sep" />
                  <button className="menu-item tools-item" data-tool="council" disabled={councilLive}
                    onClick={() => { setOpenMenu(null); setCouncilMounted(true); setCouncilOpen(o => !o) }}>
                    <span className="ti-ic">{PEOPLE_IC}</span><span className="ti-t">AI 共商</span>
                    <span className={'ti-st' + (councilOpen ? ' on' : '')}>{councilOpen ? '已打开' : '多个模型讨论'}</span>
                  </button>
                </>
              )}
              {/* 技能:点一个 = 把它的命令填进输入框(和「/」菜单同一份数据、同一个动作)。
                  ★只列前几个;「全部」把「/」菜单打开,那里能搜。 */}
              {menuSkills.length > 0 && (
                <>
                  <div className="tools-sec">技能<button className="tools-all" data-tool="all-skills" onClick={() => { setOpenMenu(null); openSlashMenu() }}>全部 ›</button></div>
                  {menuSkills.slice(0, TOOLS_SKILLS).map(c => (
                    <button className="menu-item tools-item tools-sk" key={c.cmd} data-skill={c.cmd}
                      onClick={() => { setOpenMenu(null); chooseSlash(c) }}>
                      <span className="ti-ic">{SKILL_IC}</span><span className="ti-t">{c.title}</span>
                    </button>
                  ))}
                </>
              )}
              {/* MCP:这个工作区连上的服务器 + 状态。点一个开 MCP 面板(在那里登录 / 看工具)。 */}
              {mcpSummary && mcpSummary.length > 0 && (
                <>
                  <div className="tools-sec">MCP</div>
                  {mcpSummary.slice(0, TOOLS_MCP).map(m => (
                    <button className="menu-item tools-item tools-mcp" key={m.name} data-mcp={m.name}
                      onClick={() => { setOpenMenu(null); onOpenMcp?.() }}>
                      <span className={'ti-dot' + (m.ok ? ' ok' : '')} />
                      <span className="ti-t">{m.name}</span>
                      <span className="ti-st">{m.ok ? (m.tools ? `${m.tools} 个工具` : '已连接') : '未连接'}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
          {/* 浏览器开关 — agent 能不能操作用户已登录的那个 Chrome(照权限 chip 的结构来,只在支持的
              provider 上渲染:显示一个点了没用的开关比没有更糟,见 shared/browserUse.ts 的 BROWSER_USE_PROVIDERS)。 */}
          {/* 权限模式选择 — agent 能自主动多少(只读/自动/完全) */}
          <div className={'menu' + (openMenu === 'perm' ? ' open' : '')} id="permMenu">
            <button
              className={'cb-btn cb-perm perm-' + permissionMode}
              data-menu="permMenu"
              title={(providerSupportsPermissions(agentId, agent?.acpUnavailable) || (permissionMode === 'readonly' && providerEnforcesReadonly(agentId, agent?.acpUnavailable))) ? '权限模式:agent 能自主执行到什么程度 · ⇧⇥ 切换' : '当前编码代理不支持权限档,按其默认行为运行 · ⇧⇥ 切换'}
              onClick={() => setOpenMenu(openMenu === 'perm' ? null : 'perm')}
            >
              <span>{permissionModeLabel(permissionMode)}</span>
            </button>
            <div className="menu-pop perm-pop">
              <div className="menu-label">权限模式{(providerSupportsPermissions(agentId, agent?.acpUnavailable) || (permissionMode === 'readonly' && providerEnforcesReadonly(agentId, agent?.acpUnavailable))) ? '' : ' · 当前代理不支持'}</div>
              {PERMISSION_MODES.map(pm => (
                <button
                  className={'menu-item' + (pm.id === permissionMode ? ' on' : '')}
                  data-perm={pm.id}
                  key={pm.id}
                  onClick={() => { setPermissionMode(pm.id); setOpenMenu(null) }}
                >
                  <div className="pm-main">
                    <div className="pm-t">{pm.label}</div>
                    <div className="pm-d">{pm.desc}</div>
                  </div>
                  {CHECK}
                </button>
              ))}
            </div>
          </div>
          {browserUseSupported && (browserUse !== 'off' || openMenu === 'browser' || !!browserConflict) && (
            <div className={'menu' + (openMenu === 'browser' ? ' open' : '')} id="browserMenu">
              <button
                className={'cb-btn cb-browser browser-' + browserUse}
                data-menu="browserMenu"
                title={`浏览器操作:${browserUseLabel(browserUse)} · 操作的是你已登录的浏览器,请谨慎开启`}
                onClick={() => setOpenMenu(openMenu === 'browser' ? null : 'browser')}
              >
                {BROWSER_IC}
                <span>{browserUseLabel(browserUse)}</span>
                {CHEV_DD}
              </button>
              <div className="menu-pop browser-pop">
                <div className="menu-label">浏览器操作</div>
                {BROWSER_USE_MODES.map(bm => (
                  <button
                    className={'menu-item' + (bm.id === browserUse ? ' on' : '')}
                    data-browser={bm.id}
                    key={bm.id}
                    onClick={() => { setBrowserUse(bm.id); setOpenMenu(null) }}
                  >
                    <div className="pm-main">
                      <div className="pm-t">{bm.label}</div>
                      <div className="pm-d">{bm.desc}</div>
                    </div>
                    {CHECK}
                  </button>
                ))}
              </div>
            </div>
          )}
          {cuShown && (computerUse!.mode !== 'off' || openMenu === 'computer' || cuRestart || cuHelperBad || !!computerUse!.busyBy || !!cuConflict) && (
            <div className={'menu' + (openMenu === 'computer' ? ' open' : '')} id="computerMenu">
              <button
                type="button"
                className={'cb-btn cb-computer computer-' + computerUse!.mode}
                data-menu="computerMenu"
                disabled={cuDisabled}
                onClick={() => { void onCuChip() }}
              >
                {COMPUTER_IC}
                <span>{cuLabel}</span>
                {CHEV_DD}
              </button>
              <div className="menu-pop computer-pop">
                {COMPUTER_USE_MODES.map(cm => (
                  <button
                    type="button"
                    className={'menu-item' + (cm.id === computerUse!.mode ? ' on' : '')}
                    data-computer={cm.id}
                    key={cm.id}
                    tabIndex={cuWidens(cm.id) ? -1 : undefined}
                    onMouseDown={cuPress.down(`cu-mode:${cm.id}`)}
                    onClick={(e) => {
                      if (!cuPress.check(`cu-mode:${cm.id}`, e) && cuWidens(cm.id)) return
                      void pickCuMode(cm.id)
                    }}
                  >
                    <div className="pm-main"><div className="pm-t">{cm.label}</div></div>
                    {CHECK}
                  </button>
                ))}
                {computerUse!.mode !== 'off' && (
                  <button type="button" className="menu-item cu-stop-item" onClick={() => { computerUse!.stop(); setOpenMenu(null) }}>
                    <div className="pm-main"><div className="pm-t">停止</div></div>
                  </button>
                )}
                {cuErr && <div className="menu-label cu-err">{CU_SET_MODE_ERR[cuErr]}</div>}
              </div>
            </div>
          )}
          {council && !readOnly && !archived && (councilOpen || councilLive) && (
            <button
              className={'cb-btn cb-council' + (councilOpen ? ' on' : '')}
              aria-pressed={councilOpen}
              disabled={councilLive}
              onClick={() => { setCouncilMounted(true); setCouncilOpen(o => !o) }}
            >
              <span>AI 共商</span>
            </button>
          )}
          <div className="spacer" />
          {/* 代理 + 模型 + 推理强度:一个选择器(P1)。按钮上只放代理图标 + 模型名 + 强度;
              点开左边选代理、右边选模型,强度固定在底部。左边点一下只是「看这家的模型」,点了模型才真的换。 */}
          <div className={'menu menu-right' + (openMenu === 'ver' ? ' open' : '')} id="verMenu">
            <button className="cb-btn cb-model" data-menu="verMenu" title={agent?.displayName}
              onClick={() => { setCustomModelMode(false); setBrowseId(agentId); setOpenMenu(openMenu === 'ver' ? null : 'ver') }}>
              <span className="mc-logo-sm" style={{ background: logo.bg, color: logo.color }}>{agentIcon(agent?.id ?? '', logo.glyph)}</span>
              <span id="agentLabel" className="vh">{agent?.displayName ?? ''}</span>
              <span id="verLabel">{model?.label ?? modelId}{effortNow && <span className="ver-effort"> · {EFFORT_LABEL[effortNow]}</span>}</span>
              {CHEV_DD}
            </button>
            <div className="menu-pop model-pop" id="verPop">
              <div className="mp-cols">
                <div className="mp-agents" role="listbox" aria-label="编码代理">
                  {installedProviders.map(p => {
                    const lg = logoFor(p.id)
                    return (
                      <button
                        className={'mp-agent' + (p.id === browse?.id ? ' on' : '') + (p.id === agentId ? ' cur' : '')}
                        data-agent={p.displayName}
                        key={p.id}
                        onClick={() => { setBrowseId(p.id); setCustomModelMode(false) }}
                      >
                        <span className="mc-logo-sm" style={{ background: lg.bg, color: lg.color }}>{agentIcon(p.id, lg.glyph)}</span>
                        <span className="mp-agent-n">{p.displayName}</span>
                      </button>
                    )
                  })}
                </div>
                <div className="mp-models">
                  {browseModels.map(m => (
                    <button
                      className={'menu-item' + (browse?.id === agentId && m.id === modelId ? ' on' : '')}
                      data-ver={m.id}
                      key={m.id}
                      onClick={() => chooseModel(m.id)}
                    >
                      {m.label}
                      {m.description && <span className="sub">{m.description}</span>}
                      {CHECK}
                    </button>
                  ))}
                  {customModelMode ? (
                    <div className="menu-item" style={{ padding: '4px 8px' }}>
                      <input
                        autoFocus
                        placeholder="输入模型 id"
                        value={customModelInput}
                        style={{ width: '100%', background: 'var(--surface)', border: '1px solid var(--accent)', borderRadius: 6, padding: '4px 8px', color: 'var(--fg)', fontSize: 12.5, outline: 'none' }}
                        onChange={e => setCustomModelInput(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); confirmCustomModel() } else if (e.key === 'Escape') { setCustomModelMode(false) } }}
                      />
                    </div>
                  ) : (
                    <button className="menu-item" data-ver="__custom__" onClick={openCustomModel}>自定义模型…</button>
                  )}
                  {onManageModels && (
                    <button className="menu-item menu-item-link" data-ver="__manage__" onClick={() => { setOpenMenu(null); onManageModels(browse?.id ?? agentId) }}>
                      管理模型…
                    </button>
                  )}
                </div>
              </div>
              {/* ★「快速」和推理强度是两回事,但都在回答「这个模型怎么跑」:快速 = codex 的优先通道
                  (更快,占的是另一份额度),强度 = 想多久。放一起、从底栏撤掉一个 chip。 */}
              {fastShown && (
                <div className="effort-sec">
                  <button type="button" className={'fast-row' + (!browsingOther && fastOn ? ' on' : '')} data-fast={!browsingOther && fastOn ? 'on' : 'off'}
                    aria-pressed={!browsingOther && fastOn}
                    title={browseModel?.fastTierDescription}
                    onClick={() => {
                      // 看的是别家:先换过去(带上它的第一个模型),再开快速 —— 一步到位,不用先选模型再回来
                      if (browsingOther) { chooseModel(browseModels[0]?.id ?? ''); onFastChange!(true); return }
                      onFastChange!(!fastOn)
                    }}>
                    <span className="fast-t">⚡ 快速</span>
                    <span className="fast-d">{browseModel?.fastTierDescription || '优先通道,回答更快'}</span>
                    <span className="fast-sw" aria-hidden="true" />
                  </button>
                </div>
              )}
              {browseEffortOpts && (
                <div className="effort-sec">
                  <div className="menu-label">推理强度</div>
                  <div className="effort-seg" role="radiogroup" aria-label="推理强度">
                    {([undefined, ...browseEffortOpts] as (Effort | undefined)[]).map(e => {
                      const on = !browsingOther && effortNow === e
                      return (
                        <button key={e ?? 'default'} type="button" role="radio" aria-checked={on}
                          className={on ? 'on' : undefined} data-effort={e ?? 'default'}
                          onClick={() => {
                            // 同上:看着别家时点档位 = 换到那一家 + 设这个档
                            if (browsingOther) chooseModel(browseModels[0]?.id ?? '')
                            onEffortChange!(e)
                          }}>{e ? EFFORT_LABEL[e] : '默认'}</button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
          {/* P4.1(2026-07-30):删除「⚡自动/⚙手动」工作流自动启动开关 —— 提案门已废除,该开关失去意义,
              且与权限档的「自动(工作区)」撞名造成混淆。启动统一进对话式工作流(见 confirmLaunchGate)。 */}
          <button className="cb-btn" title={expanded ? '收起输入框' : '放大输入框'} onClick={() => setExpanded(e => !e)}>
            {expanded ? COLLAPSE_ICON : EXPAND_ICON}
          </button>
          {/* ★停止键优先:正在跑时它是唯一能停下当前回复的地方;那时也开始不了共商 */}
          {running && !text.trim() ? (
            <button className="send stop" id="stopBtn" title="停止 (Esc)" onClick={handleStop}>{STOP_ICON}</button>
          ) : councilGo ? (
            <button className="send council-go" id="sendBtn" title="开始讨论 (回车)" disabled={!councilCanStart} onClick={send}>开始讨论</button>
          ) : (
            <button className={`send${queueing ? ' queueing' : ''}`} id="sendBtn" title={browserConflict ?? cuConflict ?? (runQueued ? lockedReason : busy ? '执行中 · 发送将进入队列' : '发送 (回车)')} disabled={effectiveDisabled || readOnly || uploading.length > 0 || ((browserBlocked || cuBlocked) && !interjecting)} onClick={send}>{SEND_ARROW}</button>
          )}
        </div>
        {/* 「完全访问」+「每次询问」的冲突横幅:紧跟在工具栏(浏览器 chip 所在行)下方。此时发送按钮和
            回车都已被拦住(browserBlocked),这条横幅就是「为什么发不出去」的解释 —— 所以它必须在场。
            ★仍然不自动降档:悄悄改用户的权限档/浏览器档比让他自己选更危险(见 shared/browserUse.ts
            的 browserPermissionConflict)。出路是用户自己点那两个 chip 里的任意一个。 */}
        {browserConflict && (
          <div className="composer-queue-hint browser-conflict-hint">⚠️ 已暂停发送:{browserConflict}</div>
        )}
        {cuConflict && (
          <div className="composer-queue-hint browser-conflict-hint">⚠️ 已暂停发送:{cuConflict}</div>
        )}
      </div>
    </div>
  )
}
