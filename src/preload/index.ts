import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { CH } from '../main/ipc/channels'
import type { AskAnswers, ChatEvent, ChangesEvent, ChatGateSnapshot, ChatInterjectResult, ChatQueueEvent, HandoffResult, HandoffTarget, SetupEvent, UpdateInfo, UpdateEvent } from '@shared/types'
import type { PluginSnapshot } from '@shared/plugins'
import type { CouncilConfig, CouncilSeat, CouncilState } from '@shared/council'
import type { HostInput, HostStatusView, RemoteHostView } from '@shared/remote/hostView'
import { CU_OVERLAY_ARG } from '@shared/cuOverlayArg'
import { SHOT_ARG, type ShotInit, type ShotResult, type PermCardState } from '@shared/shotArg'
import type { CuOverlayState } from '@shared/computerUse'

const api = {
  // Which OS this window is drawn on. A plain constant, not an IPC call: the renderer needs it during
  // the FIRST paint (window-control layout, native material buckets) and an await would flash the
  // wrong chrome. Note this is the CLIENT's platform — the machine showing the pixels.
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke(CH.configGetSettings),
  setSettings: (s: unknown) => ipcRenderer.invoke(CH.configSetSettings, s),
  listProjects: () => ipcRenderer.invoke(CH.configListProjects),
  addProject: (input: { repoUrl: string; branch: string; alias?: string }) => ipcRenderer.invoke(CH.configAddProject, input),
  deleteProject: (id: string) => ipcRenderer.invoke(CH.configDeleteProject, id),
  updateProjectBranch: (input: { id: string; branch: string }) => ipcRenderer.invoke(CH.configUpdateProjectBranch, input),
  updateProjectAlias: (input: { id: string; alias: string }) => ipcRenderer.invoke(CH.configUpdateProjectAlias, input),
  listWorkflows: () => ipcRenderer.invoke(CH.configListWorkflows),
  // stages: bare keys (built-in defaults) or full stage configs (custom stages), in order.
  addWorkflow: (input: { name: string; stages: unknown[] }) => ipcRenderer.invoke(CH.configAddWorkflow, input),
  deleteWorkflow: (id: string) => ipcRenderer.invoke(CH.configDeleteWorkflow, id),
  updateWorkflow: (id: string, plugins: unknown[]) => ipcRenderer.invoke(CH.configUpdateWorkflow, { id, plugins }),
  updateStagePrompts: (id: string, stagePrompts: Record<string, string>) => ipcRenderer.invoke(CH.configUpdateWorkflow, { id, stagePrompts }),
  updateWorkflowStages: (id: string, stages: unknown[]) => ipcRenderer.invoke(CH.configUpdateWorkflow, { id, stages }),
  listHookLibrary: (): Promise<import('@shared/plugin').LibraryHook[]> => ipcRenderer.invoke(CH.hookLibraryList),
  saveHookLibrary: (hook: import('@shared/plugin').LibraryHook): Promise<import('@shared/plugin').LibraryHook[]> => ipcRenderer.invoke(CH.hookLibrarySave, hook),
  deleteHookLibrary: (id: string): Promise<import('@shared/plugin').LibraryHook[]> => ipcRenderer.invoke(CH.hookLibraryDelete, id),
  setHookLibrary: (hooks: import('@shared/plugin').LibraryHook[]): Promise<import('@shared/plugin').LibraryHook[]> => ipcRenderer.invoke(CH.hookLibrarySetAll, hooks),
  listCustomStages: (): Promise<import('@shared/customStages').CustomStageDef[]> => ipcRenderer.invoke(CH.customStagesList),
  upsertCustomStage: (def: unknown): Promise<import('@shared/customStages').CustomStageDef[]> => ipcRenderer.invoke(CH.customStagesUpsert, def),
  deleteCustomStage: (id: string): Promise<import('@shared/customStages').CustomStageDef[]> => ipcRenderer.invoke(CH.customStagesDelete, id),
  onCustomStagesChanged: (cb: (list: import('@shared/customStages').CustomStageDef[]) => void) => {
    const listener = (_: unknown, list: import('@shared/customStages').CustomStageDef[]) => cb(list)
    ipcRenderer.on(CH.customStagesChanged, listener)
    return () => ipcRenderer.removeListener(CH.customStagesChanged, listener)
  },
  detectProviders: (opts?: { force?: boolean }) => ipcRenderer.invoke(CH.agentsDetect, opts),
  getAgentsConfig: () => ipcRenderer.invoke(CH.agentsGetConfig),
  setAgentBin: (id: string, bin: string) => ipcRenderer.invoke(CH.agentsSetBin, { id, bin }),
  addCustomAgent: (c: unknown) => ipcRenderer.invoke(CH.agentsAddCustom, c),
  removeCustomAgent: (id: string) => ipcRenderer.invoke(CH.agentsRemoveCustom, id),
  refreshModels: (providerId: string) => ipcRenderer.invoke(CH.agentsRefreshModels, providerId),
  setModels: (id: string, models: { id: string; label: string; description?: string }[]) => ipcRenderer.invoke(CH.agentsSetModels, { id, models }),
  setTimezone: (id: string, timezone: string): Promise<void> => ipcRenderer.invoke(CH.agentsSetTimezone, { id, timezone }),
  setAgentDirect: (id: string, direct: boolean): Promise<void> => ipcRenderer.invoke(CH.agentsSetDirect, { id, direct }),
  // scope 决定问哪条代理、以及这一刀落在哪一端:'agent' 走 host(agent 在那台机器上跑),
  // 'app' 留在本机(更新/字体/壁纸是这台设备自己发的请求)。见 channelRouting.ts。
  checkExitIp: (scope: 'agent' | 'app' = 'agent'): Promise<{ ip: string; region: string; via: 'proxy' | 'direct' }> =>
    ipcRenderer.invoke(scope === 'app' ? CH.netCheckAppExitIp : CH.netCheckExitIp),
  // 查各 CLI 是否有新版(只提示):传入已探测到的安装版本,返回可确定有/无新版的那些(未知包/查不到的略过)。
  checkCliUpdates: (installed: { id: string; version?: string; binPath?: string }[]): Promise<import('../main/agents/cliLatest').CliUpdateInfo[]> => ipcRenderer.invoke(CH.agentsCliUpdates, installed),
  scanContext: (workspacePath?: string) => ipcRenderer.invoke(CH.contextScan, workspacePath),
  scanGlobalContext: (): Promise<import('@shared/types').AgentContextMeta> => ipcRenderer.invoke(CH.contextScanGlobal),
  createWorkspace: (opts: unknown) => ipcRenderer.invoke(CH.workspaceCreate, opts),
  cancelSetup: (): Promise<void> => ipcRenderer.invoke(CH.workspaceCancelSetup),
  discardPartialWorkspace: (path: string): Promise<void> => ipcRenderer.invoke(CH.workspaceDiscardPartial, path),
  getWorkspace: (path: string) => ipcRenderer.invoke(CH.workspaceGet, path),
  // Batch-3/Task3: scan a folder for existing git repos (bounded, recursive) with their current
  // branch — for the "create workspace from existing folder" form to prepopulate.
  scanRepos: (path: string): Promise<import('@shared/types').DetectedRepo[]> => ipcRenderer.invoke(CH.workspaceScanRepos, path),
  setStageModel: (a: { path: string; stageKey: string; provider: string; model: string }) => ipcRenderer.invoke(CH.workspaceSetStageModel, a),
  editWorkspace: (a: { path: string; opts: unknown; runProjHooks?: boolean }) => ipcRenderer.invoke(CH.workspaceEdit, a),
  renameWorkspace: (a: { path: string; name: string }) => ipcRenderer.invoke(CH.workspaceRename, a),
  // The legacy orchestrator run channels (startRun/resumeRun/resolve/cancel/discard/lastRun/engineEvent)
  // have been removed entirely — run2 (see run2LaunchStart below) is the only workflow-run path now.
  onSetupEvent: (cb: (e: SetupEvent) => void) => {
    const listener = (_: unknown, e: SetupEvent) => cb(e)
    ipcRenderer.on(CH.workspaceSetup, listener)
    return () => ipcRenderer.removeListener(CH.workspaceSetup, listener)
  },
  // #13: answer a setup hook's confirm/input card.
  resolveSetupInteraction: (id: string, answer: { decision?: 'allow' | 'deny'; value?: string }) => ipcRenderer.invoke(CH.workspaceSetupResolve, { id, answer }),
  /**
   * 权限门总线。★**还挂着的门**的单一事实源(main/gate/gateRegistry.ts)。
   *  界面拿它重建卡片 —— 门的存活不再依赖任何一个界面还开着,这正是建区那条路以前缺的:
   *  模态框一藏(「后台运行」)或一关,那道门就永远没人能答,而 hook 那边不超时、不兜底。
   */
  gateList: (a?: { workspacePath?: string }): Promise<import('@shared/types').PendingGateView[]> => ipcRenderer.invoke(CH.gateList, a ?? {}),
  gateResolve: (a: { id: string; decision: 'allow' | 'deny' }): Promise<boolean> => ipcRenderer.invoke(CH.gateResolve, a),
  onGateEvent: (cb: (c: import('@shared/types').GateEventView) => void) => {
    const listener = (_: unknown, c: import('@shared/types').GateEventView) => cb(c)
    ipcRenderer.on(CH.gateEvent, listener)
    return () => ipcRenderer.removeListener(CH.gateEvent, listener)
  },
  sendChat: (payload: unknown, source?: string) => ipcRenderer.invoke(CH.chatSend, payload, source),
  chatQueueState: (a: { workspacePath: string }): Promise<ChatQueueEvent> => ipcRenderer.invoke(CH.chatQueueState, a),
  // 还挂着、等人回答的确认/提问门。聊天视图每次挂载都拉一次 —— 它自己的 state 是空的,门却还在主进程阻塞着。
  chatGateState: (a: { workspacePath: string }): Promise<ChatGateSnapshot> => ipcRenderer.invoke(CH.chatGateState, a),
  // true = 真撤回了(才回填文字);false = 它已经被调度 / 插话取走了。
  chatCancelQueued: (a: { workspacePath: string; id: string }): Promise<boolean> => ipcRenderer.invoke(CH.chatCancelQueued, a),
  chatInterject: (a: { workspacePath: string; sessionId: string; queuedId: string }): Promise<ChatInterjectResult> => ipcRenderer.invoke(CH.chatInterject, a),
  chatClearQueue: (a: { workspacePath: string }) => ipcRenderer.invoke(CH.chatClearQueue, a),
  chatRetryBlocked: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.chatRetryBlocked, a),
  sessionHandoffTargets: (a: { workspacePath: string; sessionId: string }): Promise<HandoffTarget[]> => ipcRenderer.invoke(CH.sessionHandoffTargets, a),
  sessionHandoff: (a: { workspacePath: string; sessionId: string; agent: string }): Promise<HandoffResult> => ipcRenderer.invoke(CH.sessionHandoff, a),
  chatStop: (a: { workspacePath: string; sessionId?: string }) => ipcRenderer.invoke(CH.chatStop, a),
  // reproposeWorkflow (old PlanCard workflow-switch → orch.startRun) removed — see channels.ts note.
  onChatQueueEvent: (cb: (e: ChatQueueEvent) => void) => {
    const listener = (_: unknown, e: ChatQueueEvent) => cb(e)
    ipcRenderer.on(CH.chatQueueEvent, listener)
    return () => ipcRenderer.removeListener(CH.chatQueueEvent, listener)
  },
  // `cap` = 大段工具输出不跟着历史下发(见 main/chat/toolOutputCap.ts),点开那一行时用下面的
  // chatToolOutput 单独取。不给 cap = 全量下发,行为逐字不变。
  chatHistory: (
    workspacePath: string,
    sessionId: string,
    cap?: { toolOutputLines?: number; toolOutputBytes?: number; toolOutputOmitOver?: number },
  ) => ipcRenderer.invoke(CH.chatHistory, { workspacePath, sessionId, ...cap }),
  /** 一条工具调用的完整输出。★不带上限 —— 用户专门点开要看的那一段必须是全的。 */
  chatSearchContent: (a: { workspacePaths: string[]; query: string }): Promise<import('../main/chat/contentSearch').ContentSearchHit[]> =>
    ipcRenderer.invoke(CH.chatSearchContent, a),
  chatToolOutput: (a: { workspacePath: string; sessionId: string; messageId: string; toolId: string }):
    Promise<{ output: string; outputLines?: number }> => ipcRenderer.invoke(CH.chatToolOutput, a),
  sessionList: (wsPath: string) => ipcRenderer.invoke(CH.sessionList, wsPath),
  sessionNew: (wsPath: string) => ipcRenderer.invoke(CH.sessionNew, wsPath),
  sessionSwitch: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.sessionSwitch, a),
  sessionClose: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.sessionClose, a),
  sessionRename: (a: { workspacePath: string; sessionId: string; title: string }) => ipcRenderer.invoke(CH.sessionRename, a),
  sessionSetPermission: (a: { workspacePath: string; sessionId: string; mode: import('@shared/permissions').PermissionMode }) => ipcRenderer.invoke(CH.sessionSetPermission, a),
  // 和 sessionSetPermission 并排,同一类的会话级设置(见 sessionStore.ts 的 setSessionBrowserUse)。
  sessionSetBrowserUse: (a: { workspacePath: string; sessionId: string; mode: import('@shared/browserUse').BrowserUseMode }) => ipcRenderer.invoke(CH.sessionSetBrowserUse, a),
  // codex 快速档:同上(见 sessionStore.ts 的 setSessionFast)。
  sessionSetFast: (a: { workspacePath: string; sessionId: string; fast: boolean }) => ipcRenderer.invoke(CH.sessionSetFast, a),
  sessionSetEffort: (a: { workspacePath: string; sessionId: string; effort: import('@shared/effort').Effort | null }) => ipcRenderer.invoke(CH.sessionSetEffort, a),
  chatSwitchSummary: (a: { workspacePath: string; sessionId: string; toAgent: string; model: string }) => ipcRenderer.invoke(CH.chatSwitchSummary, a),
  chatSummarizeRequirement: (a: { workspacePath: string; sessionId: string; agent: string; model: string }): Promise<string> => ipcRenderer.invoke(CH.chatSummarizeRequirement, a),
  // P1-5: persist a confirmed launch-gate's frozen record onto the session (see WorkspaceView's
  // confirmLaunchGate) so it survives reload/session-switch.
  chatAppendLaunchGate: (a: {
    workspacePath: string; sessionId: string; id: string; ts: string
    workflowName: string; projects: string[]; supplement: string; decidedAt: number; seed: string
  }) => ipcRenderer.invoke(CH.chatAppendLaunchGate, a),
  // P3-4: persist a resolved run2 event's frozen record onto the session (see WorkspaceView's
  // freezeRunCard) so it survives reload/session-switch. Mirrors chatAppendLaunchGate above.
  chatAppendRunCard: (a: {
    workspacePath: string; sessionId: string; ts: string
    runCard: import('@shared/types').ChatMessage['runCard']
  }) => ipcRenderer.invoke(CH.chatAppendRunCard, a),
  notifyTest: (): Promise<{ supported: boolean }> => ipcRenderer.invoke(CH.notifyTest),
  sessionSetModel: (a: { workspacePath: string; sessionId: string; agentId: string; modelId: string }) => ipcRenderer.invoke(CH.sessionSetModel, a),
  sessionContinueFrom: (a: { wsPath: string; source: import('@shared/types').SourceId; externalId: string; title: string; filePaths: string[] }) => ipcRenderer.invoke(CH.sessionContinueFrom, a),
  // 对话式工作流(2026-07-30):进入/推进/退出。enter 收启动门同款配置(LaunchStartConfig 结构),返回 WorkflowSessionState。
  workflowEnter: (cfg: { workspacePath: string; workflowId: string; projects: { name: string; provider: string; model: string; permissionMode?: import('@shared/permissions').PermissionMode }[]; supplement: string; seed: string; sessionId?: string; stages?: { key: string; enabled: boolean; provider?: string; model?: string; perProject?: boolean; permissionMode?: import('@shared/permissions').PermissionMode }[]; hooks?: { id: string; enabled: boolean }[] }) => ipcRenderer.invoke(CH.workflowEnter, cfg),
  workflowAdvance: (a: { workspacePath: string; sessionId: string; handoffText?: string; briefs?: Record<string, string>; skip?: string[] }) => ipcRenderer.invoke(CH.workflowAdvance, a),
  workflowExit: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.workflowExit, a),
  workflowPrepareBriefs: (a: { workspacePath: string; stageKey: string; projects: string[] }): Promise<{ docExists: boolean; docPath: string; sections: Record<string, string> }> => ipcRenderer.invoke(CH.workflowPrepareBriefs, a),
  workflowFinish: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.workflowFinish, a),
  agentSessionIds: (workspacePath: string, sessionId: string) => ipcRenderer.invoke(CH.sessionAgentIds, { workspacePath, sessionId }),
  // answers/response:AskUserQuestion 门上用户选的选项 / 自填答案(见 shared/types 的 AskQuestion)。
  chatResolve: (a: { id: string; decision: 'allow' | 'deny' | 'modify'; value?: string; choice?: number; answers?: AskAnswers; response?: string; selection?: { stages: string[]; stageProjects: Record<string, string[]> }; workspacePath: string }) => ipcRenderer.invoke(CH.chatResolve, a),
  openFiles: () => ipcRenderer.invoke(CH.dialogOpenFiles),
  // 拖进输入框的文件在本机上的真实路径。
  // ★Electron 32 起 `File.path` 已经**没有了**,这是唯一的取法(见 webUtils.getPathForFile)。
  //   拿不到路径不是错误 —— 从网页里拖出来的图片本来就只是内存里的一段字节,没有落过盘;
  //   调用方据此回落到「按字节存盘」那条路(和粘贴同一条)。所以这里失败返回 ''，不抛。
  filePath: (file: File): string => {
    try { return webUtils.getPathForFile(file) || '' } catch { return '' }
  },
  pickDirectory: (): Promise<string | null> => ipcRenderer.invoke(CH.dialogPickDirectory),
  pickFile: (): Promise<string | null> => ipcRenderer.invoke(CH.dialogPickFile),
  savePaste: (a: { workspacePath: string; name: string; dataBase64: string }) => ipcRenderer.invoke(CH.chatSavePaste, a),
  onChatEvent: (cb: (e: ChatEvent) => void) => {
    const listener = (_: unknown, e: ChatEvent) => cb(e)
    ipcRenderer.on(CH.chatEvent, listener)
    return () => ipcRenderer.removeListener(CH.chatEvent, listener)
  },
  // AI 共商:控制都按 councilId;发言流走 onChatEvent(带 council 标记),进度走 onCouncilState。
  councilStart: (a: { workspacePath: string; sessionId: string; config: CouncilConfig }): Promise<string> => ipcRenderer.invoke(CH.councilStart, a),
  councilPause: (a: { councilId: string }): Promise<void> => ipcRenderer.invoke(CH.councilPause, a),
  councilResume: (a: { councilId: string; newLeader?: CouncilSeat }): Promise<void> => ipcRenderer.invoke(CH.councilResume, a),
  councilStop: (a: { councilId: string; mode: 'finalize' | 'abort' }): Promise<void> => ipcRenderer.invoke(CH.councilStop, a),
  councilStopSeat: (a: { councilId: string; seatId: string }): Promise<void> => ipcRenderer.invoke(CH.councilStopSeat, a),
  councilInterject: (a: { councilId: string; text: string }): Promise<void> => ipcRenderer.invoke(CH.councilInterject, a),
  councilFollowup: (a: { councilId: string; question: string; target: 'all' | string }): Promise<void> => ipcRenderer.invoke(CH.councilFollowup, a),
  councilChoose: (a: { councilId: string; candidate: string }): Promise<void> => ipcRenderer.invoke(CH.councilChoose, a),
  councilList: (a: { workspacePath: string; sessionId: string }): Promise<CouncilState[]> => ipcRenderer.invoke(CH.councilList, a),
  councilLastConfig: (a: { workspacePath: string }): Promise<Omit<CouncilConfig, 'topic' | 'attachments'> | null> => ipcRenderer.invoke(CH.councilLastConfig, a),
  councilProjects: (a: { workspacePath: string }): Promise<{ name: string; cwd: string }[]> => ipcRenderer.invoke(CH.councilProjects, a),
  onCouncilState: (cb: (s: CouncilState) => void) => {
    const listener = (_: unknown, s: CouncilState) => cb(s)
    ipcRenderer.on(CH.councilState, listener)
    return () => ipcRenderer.removeListener(CH.councilState, listener)
  },
  // 跨设备未读:打开一条会话时说一声,主进程广播给所有客户端(含连着的手机)。
  markChatSeen: (a: { workspacePath: string; sessionId: string }): Promise<void> =>
    ipcRenderer.invoke(CH.chatMarkSeen, a),
  onChatSeen: (cb: (e: { workspacePath: string; sessionId: string }) => void) => {
    const listener = (_: unknown, e: { workspacePath: string; sessionId: string }) => cb(e)
    ipcRenderer.on(CH.chatSeen, listener)
    return () => ipcRenderer.removeListener(CH.chatSeen, listener)
  },
  gitChanges: (cwd: string) => ipcRenderer.invoke(CH.gitChanges, cwd),
  changesMulti: (cwds: string[]) => ipcRenderer.invoke(CH.changesMulti, cwds),
  gitDiff: (cwd: string, file: string) => ipcRenderer.invoke(CH.gitDiff, { cwd, file }),
  gitFile: (cwd: string, file: string) => ipcRenderer.invoke(CH.gitFile, { cwd, file }),
  imageFile: (bases: string[], href: string): Promise<{ dataUrl: string } | { error: string }> => ipcRenderer.invoke(CH.imageFile, { bases, href }),
  // 对话正文里的文件链接:点击时才解析(渲染时不探测,否则每条消息都要打一批 IPC 且会闪)。
  resolveFileRef: (bases: string[], href: string): Promise<
    { ok: true; cwd: string; file: string; abs: string } | { ok: false; reason: 'missing' | 'outside' | 'dir' | 'bad' }
  > => ipcRenderer.invoke(CH.resolveFileRef, { bases, href }),
  // 用系统默认程序打开(pdf/xlsx/… 与 .html 的「用浏览器打开」)。
  openFilePath: (bases: string[], href: string): Promise<{ ok: boolean; error?: string }> =>
    ipcRenderer.invoke(CH.openFilePath, { bases, href }),
  fsTree: (cwd: string) => ipcRenderer.invoke(CH.fsTree, cwd),
  gitBranch: (cwd: string) => ipcRenderer.invoke(CH.gitBranch, cwd),
  searchContent: (a: { root: string; query: string; files?: string[] }): Promise<import('@shared/types').ContentSearchResult> => ipcRenderer.invoke(CH.fileSearchContent, a),
  watchChanges: (cwd: string) => ipcRenderer.invoke(CH.watchChanges, cwd),
  watchStop: () => ipcRenderer.invoke(CH.watchStop),
  listWorkspaces: () => ipcRenderer.invoke(CH.workspacesList),
  homeStats: (): Promise<import('@shared/types').HomeStats> => ipcRenderer.invoke(CH.workspacesHomeStats),
  // 服务端目录浏览(第二期 D)。★跟机器走 —— 连着远程时列的是那台机器的目录。
  fsBrowse: (a: { path?: string; showHidden?: boolean; filesToo?: boolean }): Promise<import('../main/fs/browse').BrowseResult> => ipcRenderer.invoke(CH.fsBrowse, a),
  fsBrowseRoots: (): Promise<import('../main/fs/browse').BrowseEntry[]> => ipcRenderer.invoke(CH.fsBrowseRoots),
  // 带路径 = 已经用服务端选择器选好了(远程场景);不带 = 弹本机对话框(本机场景)。
  openWorkspaceDir: (path?: string) => ipcRenderer.invoke(CH.workspacesOpenDir, path),
  setWorkspacePinned: (path: string, pinned: boolean) => ipcRenderer.invoke(CH.workspacesSetPinned, { path, pinned }),
  setWorkspaceOrder: (order: string[]) => ipcRenderer.invoke(CH.workspacesSetOrder, { order }),
  petSetExpanded: (mode: 'collapsed' | 'bubble' | 'expanded'): Promise<'up' | 'down'> => ipcRenderer.invoke(CH.petSetExpanded, mode),
  // sessionId 可选:宠物气泡上的「去 app 处理」要落到发起这次确认的那个会话,只给工作区会跳到当前会话。
  petFocusWorkspace: (path: string, sessionId?: string) => ipcRenderer.invoke(CH.petFocusWorkspace, path, sessionId),
  petSetPosition: (x: number, y: number) => ipcRenderer.invoke(CH.petSetPosition, { x, y }),
  petSetScale: (scale: number): Promise<'up' | 'down'> => ipcRenderer.invoke(CH.petSetScale, scale),
  petResizeBegin: (): Promise<void> => ipcRenderer.invoke(CH.petResizeBegin),
  petGetBounds: () => ipcRenderer.invoke(CH.petGetBounds),
  petSetIgnoreMouse: (ignore: boolean) => ipcRenderer.invoke(CH.petSetIgnoreMouse, ignore),
  petContextMenu: (): Promise<void> => ipcRenderer.invoke(CH.petContextMenu),
  pickPetPack: (petId: string): Promise<{ name: string; images: Record<string, string> } | null> => ipcRenderer.invoke(CH.petPickPack, petId),
  pickPetImage: (petId: string, state?: string): Promise<{ path?: string; error?: string } | null> => ipcRenderer.invoke(CH.petPickImage, petId, state),
  codexPetImport: (dir: string): Promise<{ ok: true; pet: import('@shared/petCustom').CustomPet } | { ok: false; error: string }> => ipcRenderer.invoke(CH.codexPetImport, dir),
  codexPetList: (): Promise<{ id: string; displayName: string; dir: string }[]> => ipcRenderer.invoke(CH.codexPetList),
  codexPetPick: (): Promise<{ ok: true; pet: import('@shared/petCustom').CustomPet } | { ok: false; error: string } | null> => ipcRenderer.invoke(CH.codexPetPick),
  pickBgImage: (): Promise<{ url?: string; error?: string } | null> => ipcRenderer.invoke(CH.appearancePickBgImage),
  // Downloadable fonts. A DownloadedFont carries { id, family, css } — css is the rewritten @font-face
  // block the renderer injects to make the font usable.
  fontsListDownloaded: (): Promise<{ id: string; family: string; css: string }[]> => ipcRenderer.invoke(CH.fontsListDownloaded),
  fontsDownload: (id: string): Promise<{ font?: { id: string; family: string; css: string }; error?: string }> => ipcRenderer.invoke(CH.fontsDownload, id),
  fontsDelete: (id: string): Promise<{ ok: boolean }> => ipcRenderer.invoke(CH.fontsDelete, id),
  onFontDownloadProgress: (cb: (p: { id: string; done: number; total: number }) => void) => {
    const listener = (_: unknown, p: { id: string; done: number; total: number }) => cb(p)
    ipcRenderer.on(CH.fontsDownloadProgress, listener)
    return () => ipcRenderer.removeListener(CH.fontsDownloadProgress, listener)
  },
  // License-gated extra content (NSFW). validate a code, list the gated catalog, install a pet/background.
  nsfwValidate: (code: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(CH.nsfwValidate, code),
  nsfwCatalog: (): Promise<import('@shared/nsfw').NsfwCatalog | { error: string }> => ipcRenderer.invoke(CH.nsfwCatalog),
  nsfwPreview: (kind: 'pet' | 'bg', id: string): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.nsfwPreview, kind, id),
  nsfwGallery: (force?: boolean): Promise<import('@shared/nsfw').NsfwGallery | { error: string; rateLimited?: boolean }> => ipcRenderer.invoke(CH.nsfwGallery, force),
  onNsfwPreview: (cb: (e: import('@shared/nsfw').NsfwPreviewEvent) => void): (() => void) => {
    const h = (_: unknown, ev: import('@shared/nsfw').NsfwPreviewEvent) => cb(ev)
    ipcRenderer.on(CH.nsfwPreviewEvent, h)
    return () => ipcRenderer.removeListener(CH.nsfwPreviewEvent, h)
  },
  nsfwInstallPet: (petId: string, pet: import('@shared/nsfw').NsfwPet): Promise<{ name: string; images: Record<string, string> } | { error: string }> => ipcRenderer.invoke(CH.nsfwInstallPet, petId, pet),
  nsfwInstallBg: (bg: import('@shared/nsfw').NsfwBg): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.nsfwInstallBg, bg),
  nsfwBgExists: (url: string): Promise<{ exists: boolean }> => ipcRenderer.invoke(CH.nsfwBgExists, url),
  // Built-in wallpapers (no activation code). List the public catalog, preview a thumbnail, install a full image.
  wallpaperCatalog: (force?: boolean): Promise<import('@shared/wallpaper').WallpaperCatalog | { error: string }> => ipcRenderer.invoke(CH.wallpaperCatalog, force),
  wallpaperPreview: (item: import('@shared/wallpaper').WallpaperItem): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.wallpaperPreview, item),
  wallpaperInstall: (item: import('@shared/wallpaper').WallpaperItem): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.wallpaperInstall, item),
  // 在线壁纸(wallhaven / Bing)
  onlineWallpaperList: (q: import('@shared/onlineWallpaper').OnlineQuery): Promise<{ items: import('@shared/onlineWallpaper').OnlineWallpaper[] } | { error: string }> => ipcRenderer.invoke(CH.onlineWallpaperList, q),
  onlineWallpaperPreview: (item: import('@shared/onlineWallpaper').OnlineWallpaper): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.onlineWallpaperPreview, item),
  onlineWallpaperInstall: (item: import('@shared/onlineWallpaper').OnlineWallpaper): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.onlineWallpaperInstall, item),
  // 已缓存到本机的壁纸池
  wallpaperPoolList: (): Promise<(import('../main/wallpaper/wallpaperPool').PoolItem & { url: string })[]> => ipcRenderer.invoke(CH.wallpaperPoolList),
  wallpaperPoolRemove: (id: string): Promise<(import('../main/wallpaper/wallpaperPool').PoolItem & { url: string })[]> => ipcRenderer.invoke(CH.wallpaperPoolRemove, id),
  wallpaperPoolClear: (): Promise<never[]> => ipcRenderer.invoke(CH.wallpaperPoolClear),
  wallpaperFolderCount: (dir: string): Promise<{ count: number }> => ipcRenderer.invoke(CH.wallpaperFolderCount, dir),
  wallpaperFolderPick: (dir: string, index: number): Promise<{ url: string; id: string; name: string; count: number } | { error: string }> => ipcRenderer.invoke(CH.wallpaperFolderPick, dir, index),
  // Downloadable pet packs (no activation code). List the public catalog, preview a pack, install its frames.
  petPackCatalog: (): Promise<import('@shared/petPack').PetPackCatalog | { error: string }> => ipcRenderer.invoke(CH.petPackCatalog),
  petPackPreview: (item: { thumb: string }): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.petPackPreview, item),
  petPackInstall: (petId: string, item: import('@shared/petPack').PetPackItem): Promise<{ name: string; images: Record<string, string> } | { error: string }> => ipcRenderer.invoke(CH.petPackInstall, petId, item),
  growthPackInstall: (petId: string, item: import('@shared/petPack').GrowthPackItem) => ipcRenderer.invoke(CH.growthPackInstall, petId, item),
  codexMarketCatalog: (page: number): Promise<import('@shared/codexPetMarket').CodexMarketPage | { error: string }> => ipcRenderer.invoke(CH.codexMarketCatalog, page),
  codexMarketPreview: (url: string): Promise<{ url: string } | { error: string }> => ipcRenderer.invoke(CH.codexMarketPreview, url),
  codexMarketInstall: (item: import('@shared/codexPetMarket').CodexMarketPet): Promise<{ ok: true; pet: import('@shared/petCustom').CustomPet } | { ok: false; error: string }> => ipcRenderer.invoke(CH.codexMarketInstall, item),
  onSettingsChanged: (cb: (s: unknown) => void) => {
    const listener = (_: unknown, s: unknown) => cb(s)
    ipcRenderer.on(CH.settingsChanged, listener)
    return () => ipcRenderer.removeListener(CH.settingsChanged, listener)
  },
  // Bot bridge (钉钉/Telegram/飞书)
  botConnect: (platform: import('@shared/types').BotPlatform): Promise<Record<string, import('@shared/types').BotStatus>> => ipcRenderer.invoke(CH.botConnect, { platform }),
  botDisconnect: (platform: import('@shared/types').BotPlatform): Promise<Record<string, import('@shared/types').BotStatus>> => ipcRenderer.invoke(CH.botDisconnect, { platform }),
  botGetStatus: (): Promise<Record<string, import('@shared/types').BotStatus>> => ipcRenderer.invoke(CH.botGetStatus),
  botRegenPairing: (): Promise<string> => ipcRenderer.invoke(CH.botRegenPairing),
  botUnbind: (chatId: string): Promise<unknown> => ipcRenderer.invoke(CH.botUnbind, { chatId }),
  onBotStatus: (cb: (e: import('@shared/types').BotStatusEvent) => void) => {
    const listener = (_: unknown, e: import('@shared/types').BotStatusEvent) => cb(e)
    ipcRenderer.on(CH.botStatusEvent, listener)
    return () => ipcRenderer.removeListener(CH.botStatusEvent, listener)
  },
  onSessionsChanged: (cb: (p: unknown) => void) => {
    const listener = (_: unknown, p: unknown) => cb(p)
    ipcRenderer.on(CH.sessionsChanged, listener)
    return () => ipcRenderer.removeListener(CH.sessionsChanged, listener)
  },
  onMenuAction: (cb: (action: string) => void) => {
    const listener = (_: unknown, action: string) => cb(action)
    ipcRenderer.on(CH.menuAction, listener)
    return () => ipcRenderer.removeListener(CH.menuAction, listener)
  },
  onNavigateWorkspace: (cb: (p: { path: string; sessionId?: string }) => void) => {
    const listener = (_: unknown, p: { path: string; sessionId?: string }) => cb(p)
    ipcRenderer.on(CH.navigateWorkspace, listener)
    return () => ipcRenderer.removeListener(CH.navigateWorkspace, listener)
  },
  // Main renderer: report the workspace currently open in the main window (or null on home) to the pet.
  setActiveWorkspace: (path: string | null) => ipcRenderer.invoke(CH.setPetActiveWorkspace, path),
  // Pet window: subscribe to the main window's active workspace (null on home).
  onActiveWorkspace: (cb: (path: string | null) => void) => {
    const listener = (_: unknown, path: string | null) => cb(path)
    ipcRenderer.on(CH.petActiveWorkspace, listener)
    return () => ipcRenderer.removeListener(CH.petActiveWorkspace, listener)
  },
  // Pet window: heading from the pet to the cursor (null in the deadzone) for look-at-cursor.
  onPetLookAngle: (cb: (deg: number | null) => void) => {
    const listener = (_: unknown, deg: number | null) => cb(deg)
    ipcRenderer.on(CH.petLookAngle, listener)
    return () => ipcRenderer.removeListener(CH.petLookAngle, listener)
  },
  onChangesEvent: (cb: (e: ChangesEvent) => void) => {
    const listener = (_: unknown, e: ChangesEvent) => cb(e)
    ipcRenderer.on(CH.changesEvent, listener)
    return () => ipcRenderer.removeListener(CH.changesEvent, listener)
  },
  getUpdate: (): Promise<{ currentVersion: string; info: UpdateInfo | null; downloaded?: boolean }> => ipcRenderer.invoke(CH.updateGet),
  checkUpdate: (): Promise<void> => ipcRenderer.invoke(CH.updateCheck),
  startUpdate: (): Promise<void> => ipcRenderer.invoke(CH.updateStart),
  /** 下载完之后怎么装:now=空闲就装 / wait=等跑完自动装 / force=直接中断并装 / cancel=停止等待 */
  applyUpdate: (mode: 'now' | 'wait' | 'force' | 'cancel'): Promise<void> => ipcRenderer.invoke(CH.updateApply, mode),
  onUpdateEvent: (cb: (e: UpdateEvent) => void) => {
    const map: Array<[string, (p: any) => UpdateEvent]> = [
      [CH.updateAvailable, (p) => ({ type: 'available', info: p.info })],
      [CH.updateNone, () => ({ type: 'none' })],
      [CH.updateCheckFailed, (p) => ({ type: 'checkfailed', message: p?.message ?? '' })],
      [CH.updateProgress, (p) => ({ type: 'progress', stage: p.stage, pct: p.pct, log: p.log })],
      [CH.updateReady, (p) => ({ type: 'ready', busy: p.busy, waiting: p.waiting })],
      [CH.updateDone, () => ({ type: 'done' })],
      [CH.updateError, (p) => ({ type: 'error', message: p.message })],
    ]
    const unsubs = map.map(([ch, conv]) => {
      const listener = (_: unknown, p: any) => cb(conv(p))
      ipcRenderer.on(ch, listener)
      return () => ipcRenderer.removeListener(ch, listener)
    })
    return () => unsubs.forEach(u => u())
  },
  windowMinimize: () => ipcRenderer.invoke(CH.windowMinimize),
  windowToggleMaximize: () => ipcRenderer.invoke(CH.windowToggleMaximize),
  windowClose: () => ipcRenderer.invoke(CH.windowClose),
  windowIsMaximized: (): Promise<boolean> => ipcRenderer.invoke(CH.windowIsMaximized),
  onWindowMaximized: (cb: (maximized: boolean) => void) => {
    const listener = (_: unknown, maximized: boolean) => cb(maximized)
    ipcRenderer.on(CH.windowMaximizedChanged, listener)
    // Braces matter: removeListener returns the IpcRenderer, and a React effect cleanup must return void.
    return () => { ipcRenderer.removeListener(CH.windowMaximizedChanged, listener) }
  },
  /** `{computerUse:true}` only from computer use's 需重启 (LaunchServices relaunch + quit cleanup); no argument = plain relaunch */
  appRelaunch: (opts?: { computerUse?: boolean }) => ipcRenderer.invoke(CH.appRelaunch, opts),
  // 电脑操作(本机专属,CLIENT_ONLY)。事件只走本机直推(spec V2)。
  computerUse: {
    status: (): Promise<import('@shared/computerUse').CuStatus> => ipcRenderer.invoke(CH.cuStatus),
    state: () => ipcRenderer.invoke(CH.cuState),
    setMode: (a: { workspacePath: string; sessionId: string; mode: import('@shared/computerUse').ComputerUseMode }) => ipcRenderer.invoke(CH.cuSetMode, a),
    resolve: (a: { id: string; decision: 'allow' | 'deny' | 'stop' }) => ipcRenderer.invoke(CH.cuResolve, a),
    stop: (a?: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.cuStop, a),
    log: (a: { workspacePath: string; sessionId: string }) => ipcRenderer.invoke(CH.cuLog, a),
    thumb: (a: { workspacePath: string; sessionId: string; file: string }): Promise<string | null> => ipcRenderer.invoke(CH.cuThumb, a),
    requestPermission: (a: { kind: 'screen' | 'ax' }) => ipcRenderer.invoke(CH.cuRequestPermission, a),
    openSettings: (a: { kind: 'screen' | 'ax' }) => ipcRenderer.invoke(CH.cuOpenSettings, a),
    runningApps: (): Promise<{ bundleId: string; name: string }[]> => ipcRenderer.invoke(CH.cuRunningApps),
    onEvent: (cb: (e: unknown) => void) => {
      const listener = (_: unknown, e: unknown) => cb(e)
      ipcRenderer.on(CH.cuEvent, listener)
      return (): void => { ipcRenderer.removeListener(CH.cuEvent, listener) }
    },
  },
  appVibrancyBaseline: (): Promise<number> => ipcRenderer.invoke(CH.appVibrancyBaseline),
  getAppIconOptions: (): Promise<Array<{ id: import('@shared/types').DockIcon; label: string; filename: string; src: string }>> => ipcRenderer.invoke(CH.appIconOptions),
  termCreate: (opts: { termId: string; cwd?: string; cols: number; rows: number }) => ipcRenderer.invoke(CH.termCreate, opts),
  // ★★这三条以前是 `ipcRenderer.send`(单向)。单向消息**不经过主机路由器** —— 那正是
  //  「连着远程主机,敲进去的字却写进了本机 shell」的另一半原因。改成 invoke 之后它们和
  //  `term:create` 走同一条路,连哪台就写哪台。
  //  返回值没人要,但 promise 必须接住:对面版本对不上时会 reject,漏了就是一条
  //  unhandledRejection(而它每敲一个键就可能来一次)。
  termWrite: (termId: string, data: string) => { void ipcRenderer.invoke(CH.termWrite, { termId, data }).catch(() => {}) },
  termResize: (termId: string, cols: number, rows: number) => { void ipcRenderer.invoke(CH.termResize, { termId, cols, rows }).catch(() => {}) },
  termKill: (termId: string) => { void ipcRenderer.invoke(CH.termKill, { termId }).catch(() => {}) },
  termBusy: (termId: string): Promise<boolean | null> => ipcRenderer.invoke(CH.termBusy, { termId }),
  onTermData: (cb: (p: { termId: string; data: string }) => void) => {
    const l = (_: unknown, p: { termId: string; data: string }) => cb(p)
    ipcRenderer.on(CH.termData, l); return () => ipcRenderer.removeListener(CH.termData, l)
  },
  onTermCwd: (cb: (p: { termId: string; cwd: string }) => void) => {
    const l = (_: unknown, p: { termId: string; cwd: string }) => cb(p)
    ipcRenderer.on(CH.termCwd, l); return () => ipcRenderer.removeListener(CH.termCwd, l)
  },
  onTermExit: (cb: (p: { termId: string; exitCode: number; signal?: number }) => void) => {
    const l = (_: unknown, p: { termId: string; exitCode: number; signal?: number }) => cb(p)
    ipcRenderer.on(CH.termExit, l); return () => ipcRenderer.removeListener(CH.termExit, l)
  },
  listPlugins: (): Promise<PluginSnapshot> => ipcRenderer.invoke(CH.pluginsList),
  installPlugin: (dir: string) => ipcRenderer.invoke(CH.pluginsInstall, dir),
  uninstallPlugin: (id: string) => ipcRenderer.invoke(CH.pluginsUninstall, id),
  setPluginEnabled: (a: { id: string; enabled: boolean }) => ipcRenderer.invoke(CH.pluginsSetEnabled, a),
  refreshPlugins: (id?: string) => ipcRenderer.invoke(CH.pluginsRefresh, id),
  listPluginCatalog: (): Promise<import('@shared/plugins').CatalogEntry[]> => ipcRenderer.invoke(CH.pluginsCatalog),
  installExamplePlugin: (id: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(CH.pluginsInstallExample, id),
  getPluginCreds: (): Promise<Record<string, string>> => ipcRenderer.invoke(CH.pluginsGetCreds),
  setPluginCred: (provider: string, value: string): Promise<Record<string, string>> => ipcRenderer.invoke(CH.pluginsSetCred, { provider, value }),
  onPluginsChanged: (cb: (snap: PluginSnapshot) => void) => {
    const listener = (_: unknown, snap: PluginSnapshot) => cb(snap)
    ipcRenderer.on(CH.pluginsChanged, listener)
    return () => ipcRenderer.removeListener(CH.pluginsChanged, listener)
  },
  sessionImportScan: (): Promise<import('@shared/types').ScanResult> => ipcRenderer.invoke(CH.sessionImportScan),
  sessionImportLastScan: (): Promise<import('@shared/types').ScanCache | null> => ipcRenderer.invoke(CH.sessionImportLastScan),
  sessionImportRun: (sessions: import('@shared/types').DiscoveredSession[]): Promise<import('@shared/types').ImportResult> => ipcRenderer.invoke(CH.sessionImportRun, sessions),
  sessionImportContinue: (s: import('@shared/types').DiscoveredSession): Promise<import('@shared/types').ContinueResult> => ipcRenderer.invoke(CH.sessionImportContinue, s),
  sessionImportRead: (s: import('@shared/types').DiscoveredSession): Promise<import('@shared/types').ImportedMessage[]> => ipcRenderer.invoke(CH.sessionImportRead, s),
  sessionImportList: (): Promise<import('@shared/types').ImportedIndex> => ipcRenderer.invoke(CH.sessionImportList),
  sessionImportCoverage: (): Promise<import('@shared/types').SessionImportCoverage> => ipcRenderer.invoke(CH.sessionImportCoverage),
  archiveWorkspace: (path: string) => ipcRenderer.invoke(CH.workspaceArchive, path),
  restoreWorkspace: (path: string) => ipcRenderer.invoke(CH.workspaceRestore, path),
  deleteWorkspace: (path: string) => ipcRenderer.invoke(CH.workspaceDelete, path),
  removeWorkspaceFromList: (path: string) => ipcRenderer.invoke(CH.workspaceRemove, path),
  revealPath: (path: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(CH.revealPath, path),

  // ── 多主机(第二期 B)。★注意这里没有第二套传输:渲染层永远走 IPC 找主进程,
  //    「这一刀由本机接还是转发给远程」是主进程里路由器的判断,preload 一行都不用改。
  hostsList: (): Promise<RemoteHostView[]> => ipcRenderer.invoke(CH.hostsList),
  hostsUpsert: (h: HostInput): Promise<RemoteHostView[]> => ipcRenderer.invoke(CH.hostsUpsert, h),
  hostsRemove: (id: string): Promise<RemoteHostView[]> => ipcRenderer.invoke(CH.hostsRemove, id),
  hostsConnect: (id: string | null): Promise<HostStatusView> => ipcRenderer.invoke(CH.hostsConnect, id),
  hostsSshProbe: (target: string): Promise<import('../main/remote/sshProbe').SshProbe> => ipcRenderer.invoke(CH.hostsSshProbe, target),
  /** 系统代理现在是什么(''=系统里没配)。★问的是**这台电脑**的系统,不经远程路由。 */
  netSystemProxy: (): Promise<string> => ipcRenderer.invoke(CH.netSystemProxy),
  /** 打开(或提到最前 + 跳页)设置窗口。 */
  openSettingsWindow: (nav?: { pane?: string; focusProvider?: string }): Promise<void> => ipcRenderer.invoke(CH.settingsWindowOpen, nav ?? {}),
  onSettingsNavigate: (cb: (nav: { pane?: string; focusProvider?: string }) => void) => {
    const l = (_e: unknown, nav: { pane?: string; focusProvider?: string }) => cb(nav)
    ipcRenderer.on(CH.settingsWindowNavigate, l)
    return () => { ipcRenderer.removeListener(CH.settingsWindowNavigate, l) }
  },
  /** 设置窗口 → 主窗口:打开这个会话(「在 myFlowForge 继续」)。 */
  mainOpenSession: (a: { workspacePath: string; sessionId: string }): Promise<void> => ipcRenderer.invoke(CH.mainOpenSession, a),
  onMainOpenSession: (cb: (a: { workspacePath: string; sessionId: string }) => void) => {
    const l = (_e: unknown, a: { workspacePath: string; sessionId: string }) => cb(a)
    ipcRenderer.on(CH.mainOpenSession, l)
    return () => { ipcRenderer.removeListener(CH.mainOpenSession, l) }
  },
  mainOpenUnlock: (): Promise<void> => ipcRenderer.invoke(CH.mainOpenUnlock),
  /** 全局快捷键截好的图 → 当前会话的输入框。 */
  onMainAttachImage: (cb: (img: { name: string; dataBase64: string }) => void) => {
    // 回执:有输入框接住了。主进程收不到回执就改成复制到剪贴板
    const l = (_e: unknown, img: { name: string; dataBase64: string }) => { cb(img); ipcRenderer.send(CH.mainAttachImageAck) }
    ipcRenderer.on(CH.mainAttachImage, l)
    return () => { ipcRenderer.removeListener(CH.mainAttachImage, l) }
  },
  /** 这个 app 现在占了多少内存(Electron 进程 + 它拉起的 agent / 终端)。 */
  appMemory: (): Promise<import('../main/perf/memorySnapshot').MemorySnapshot> => ipcRenderer.invoke(CH.appMemory),
  appMemoryRelease: (): Promise<{ stopped: number }> => ipcRenderer.invoke(CH.appMemoryRelease),
  /** 额度用完的会话(侧栏标记)。 */
  chatLimitList: (): Promise<{ workspacePath: string; sessionId: string; resetsAt?: number }[]> => ipcRenderer.invoke(CH.chatLimitList),
  onChatLimitSessions: (cb: (list: { workspacePath: string; sessionId: string; resetsAt?: number }[]) => void) => {
    const l = (_e: unknown, list: { workspacePath: string; sessionId: string; resetsAt?: number }[]) => cb(list)
    ipcRenderer.on(CH.chatLimitSessions, l)
    return () => { ipcRenderer.removeListener(CH.chatLimitSessions, l) }
  },
  /** 在主窗口的终端里执行一条命令(贴进去 + 回车)。 */
  mainRunInTerminal: (cmd: string): Promise<void> => ipcRenderer.invoke(CH.mainRunInTerminal, cmd),
  onMainRunInTerminal: (cb: (cmd: string) => void) => {
    const l = (_e: unknown, cmd: string) => cb(cmd)
    ipcRenderer.on(CH.mainRunInTerminal, l)
    return () => { ipcRenderer.removeListener(CH.mainRunInTerminal, l) }
  },
  onMainOpenUnlock: (cb: () => void) => {
    const l = () => cb()
    ipcRenderer.on(CH.mainOpenUnlock, l)
    return () => { ipcRenderer.removeListener(CH.mainOpenUnlock, l) }
  },
  /** 主窗口当前的工作区 / 会话(记忆页要按它显示)。 */
  mainContextSet: (c: { wsPath?: string; sessionId?: string }): Promise<void> => ipcRenderer.invoke(CH.mainContextSet, c),
  mainContextGet: (): Promise<{ wsPath?: string; sessionId?: string }> => ipcRenderer.invoke(CH.mainContextGet),
  onMainContext: (cb: (c: { wsPath?: string; sessionId?: string }) => void) => {
    const l = (_e: unknown, c: { wsPath?: string; sessionId?: string }) => cb(c)
    ipcRenderer.on(CH.mainContextEvent, l)
    return () => { ipcRenderer.removeListener(CH.mainContextEvent, l) }
  },
  hostsDisconnect: (): Promise<HostStatusView> => ipcRenderer.invoke(CH.hostsDisconnect),
  hostsStatus: (): Promise<HostStatusView> => ipcRenderer.invoke(CH.hostsStatus),
  hostsExport: (includeTokens: boolean): Promise<string> => ipcRenderer.invoke(CH.hostsExport, includeTokens),
  hostsImport: (text: string): Promise<{ ok: true; added: number } | { ok: false; error: string }> => ipcRenderer.invoke(CH.hostsImport, text),
  // ── 手机端网关(第四期)。app 自己把网关端起来,手机连的就是**这份核心**,
  //    不再需要另起一个 daemon.js —— 那是第二个独立核心,两边互相看不见。
  mobileStatus: (): Promise<import('../main/host/appGateway').MobileStatus> => ipcRenderer.invoke(CH.mobileStatus),
  mobileApply: (cfg: import('@shared/types').Settings['mobileGateway']): Promise<import('../main/host/appGateway').MobileStatus> =>
    ipcRenderer.invoke(CH.mobileApply, cfg),
  mobileRegenToken: (): Promise<import('../main/host/appGateway').MobileStatus> => ipcRenderer.invoke(CH.mobileRegenToken),
  mobileKick: (cid: string): Promise<import('../main/host/appGateway').MobileStatus> => ipcRenderer.invoke(CH.mobileKick, cid),
  devicesList: (): Promise<import('../main/remote/deviceTokens').AuthorizedDevice[]> => ipcRenderer.invoke(CH.devicesList),
  devicesPairing: (): Promise<{ id: string; token: string }> => ipcRenderer.invoke(CH.devicesPairing),
  devicesRevoke: (id: string): Promise<import('../main/remote/deviceTokens').AuthorizedDevice[]> => ipcRenderer.invoke(CH.devicesRevoke, id),
  devicesRevokeAll: (): Promise<import('../main/remote/deviceTokens').AuthorizedDevice[]> => ipcRenderer.invoke(CH.devicesRevokeAll),
  onDevicesChanged: (cb: (list: import('../main/remote/deviceTokens').AuthorizedDevice[]) => void) => {
    const listener = (_: unknown, l: import('../main/remote/deviceTokens').AuthorizedDevice[]) => cb(l)
    ipcRenderer.on(CH.devicesChangedEvent, listener)
    return () => { ipcRenderer.removeListener(CH.devicesChangedEvent, listener) }
  },
  onMobileStatus: (cb: (s: import('../main/host/appGateway').MobileStatus) => void) => {
    const listener = (_: unknown, s: import('../main/host/appGateway').MobileStatus) => cb(s)
    ipcRenderer.on(CH.mobileStatusEvent, listener)
    return () => { ipcRenderer.removeListener(CH.mobileStatusEvent, listener) }
  },

  // ── 中转(第三期)。和上面那个不是二选一:局域网网关 =「同一个 wifi 里连得上」,
  //    中转 =「NAT 后面也连得上」。同时开着是正常的,同一个二维码两条路都能用。
  relayStatus: (): Promise<import('../main/host/relayController').RelayStatusView> => ipcRenderer.invoke(CH.relayStatus),
  // ★★参数里**不含 `urlHistory`**:历史由主进程在落盘那一处自己记(见 main/index.ts 的 relayApply)。
  //  渲染层能写历史的话,就有了第二个写入点 —— 而两个写入点迟早会不一致,
  //  表现成「我明明填过,怎么下拉里没有」。类型上做不到,比靠约定可靠。
  relayApply: (cfg: Omit<import('@shared/types').Settings['relay'], 'urlHistory'>): Promise<import('../main/host/relayController').RelayStatusView> =>
    ipcRenderer.invoke(CH.relayApply, cfg),
  relayRememberUrl: (url: string): Promise<import('../main/host/relayController').RelayStatusView> =>
    ipcRenderer.invoke(CH.relayRememberUrl, url),
  relayForgetUrl: (url: string): Promise<import('../main/host/relayController').RelayStatusView> =>
    ipcRenderer.invoke(CH.relayForgetUrl, url),
  /** 这台机器的长期身份公钥(base64)。★二维码里那个 `k`。 */
  relayIdentity: (): Promise<string> => ipcRenderer.invoke(CH.relayIdentity),
  /** 踢掉一台挂在中转上的设备(按 cid)。 */
  relayKick: (cid: string): Promise<import('../main/host/relayController').RelayStatusView> =>
    ipcRenderer.invoke(CH.relayKick, cid),
  onRelayStatus: (cb: (s: import('../main/host/relayController').RelayStatusView) => void) => {
    const listener = (_: unknown, s: import('../main/host/relayController').RelayStatusView) => cb(s)
    ipcRenderer.on(CH.relayStatusEvent, listener)
    return () => { ipcRenderer.removeListener(CH.relayStatusEvent, listener) }
  },

  // ── 推送。★这几个走的是**方法表**(不像 mobile:*/relay:* 那样只在本机注册),
  //    所以连着远程 host 时它们问的是**那台机器**的设备表 —— 那才是发推送的人。
  pushDevices: (): Promise<import('../main/push/pushStore').PushDevice[]> => ipcRenderer.invoke(CH.pushDevices),
  pushUnregister: (token: string): Promise<import('../main/push/pushStore').PushDevice[]> =>
    ipcRenderer.invoke(CH.pushUnregister, { token }),
  pushTest: (): Promise<import('../main/push/expoPush').SendResult> => ipcRenderer.invoke(CH.pushTest),
  onSettingsChangedBy: (cb: (p: { by: string }) => void) => {
    const listener = (_: unknown, p: { by: string }) => cb(p)
    ipcRenderer.on(CH.settingsChangedBy, listener)
    return () => { ipcRenderer.removeListener(CH.settingsChangedBy, listener) }
  },
  onHostStatus: (cb: (s: HostStatusView) => void) => {
    const listener = (_: unknown, s: HostStatusView) => cb(s)
    ipcRenderer.on(CH.hostsStatusEvent, listener)
    // 花括号包住:removeListener 会返回 ipcRenderer 本身,直接返回它的话
    // React 的 useEffect 会把它当成一个「不是清理函数」的返回值而报类型错。
    return () => { ipcRenderer.removeListener(CH.hostsStatusEvent, listener) }
  },
  openExternal: (url: string): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke(CH.openExternal, url),
  // —— MCP 面板(2026-09-05)——
  // ★授权地址用上面那个 `openExternal` 打开:它走 CLIENT_ONLY,永远在**有人看着的那块屏幕**上开,
  //   而 login 进程跑在主机上。连远程主机时这条分工才成立(否则浏览器开在那台没人看的机器上)。
  mcpOverview: (workspacePath?: string): Promise<import('@shared/mcp').McpProviderView[]> =>
    ipcRenderer.invoke(CH.mcpOverview, { workspacePath }),
  mcpLoginStart: (a: { providerId: string; workspacePath?: string; name: string }): Promise<import('@shared/mcp').McpLoginStarted> =>
    ipcRenderer.invoke(CH.mcpLoginStart, a),
  mcpLoginPaste: (a: { id: string; redirectUrl: string }): Promise<{ outcome: 'ok' | 'fail'; text: string }> =>
    ipcRenderer.invoke(CH.mcpLoginPaste, a),
  mcpLoginWait: (a: { id: string; ms?: number }): Promise<{ outcome: 'ok' | 'fail' | null; text: string }> =>
    ipcRenderer.invoke(CH.mcpLoginWait, a),
  mcpLoginCancel: (id: string): Promise<void> => ipcRenderer.invoke(CH.mcpLoginCancel, { id }),
  mcpLogout: (a: { providerId: string; workspacePath?: string; name: string }): Promise<{ stdout: string; code: number }> =>
    ipcRenderer.invoke(CH.mcpLogout, a),
  // —— 加载项(skill / rule / MCP 的全局清单 + 删除)——
  addonsScan: (): Promise<import('@shared/addons').AddonScan> => ipcRenderer.invoke(CH.addonsScan),
  addonsRemove: (id: string): Promise<{ ok: boolean; trashed: boolean; via: 'cli' | 'file' }> =>
    ipcRenderer.invoke(CH.addonsRemove, { id }),
  // —— 技能 / 插件市场(CLI 自己的 plugin 子命令,和这个 app 的插件无关)——
  cliPluginsList: (): Promise<import('@shared/cliPlugins').CliPluginView[]> => ipcRenderer.invoke(CH.cliPluginsList),
  cliPluginsInstall: (a: { providerId: string; id: string }): Promise<string> => ipcRenderer.invoke(CH.cliPluginsInstall, a),
  cliPluginsUninstall: (a: { providerId: string; id: string }): Promise<string> => ipcRenderer.invoke(CH.cliPluginsUninstall, a),

  detectOpeners: (refresh?: boolean): Promise<import('@shared/openers').DetectedOpener[]> => ipcRenderer.invoke(CH.openersDetect, refresh),
  openWith: (arg: { openerId: string; folder: string; file?: string }): Promise<{ ok: boolean; error?: string; removedId?: string }> => ipcRenderer.invoke(CH.openersOpen, arg),
  commandsList: (providerId: string, wsPath?: string): Promise<{ cmd: string; title: string; desc: string; template: string; kind: 'command' | 'skill' }[]> => ipcRenderer.invoke(CH.commandsList, providerId, wsPath),
  onWorkspacesChanged: (cb: () => void) => {
    const h = () => cb()
    ipcRenderer.on(CH.workspacesChanged, h)
    return () => ipcRenderer.removeListener(CH.workspacesChanged, h)
  },
  getShortcutStatus: (): Promise<{ failed: string[] }> => ipcRenderer.invoke(CH.shortcutsGetStatus),
  onShortcutStatus: (cb: (s: { failed: string[] }) => void) => {
    const listener = (_: unknown, s: { failed: string[] }) => cb(s)
    ipcRenderer.on(CH.shortcutsStatus, listener)
    return () => ipcRenderer.removeListener(CH.shortcutsStatus, listener)
  },
  exportProjects: (): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }> => ipcRenderer.invoke(CH.configExportProjects),
  appLogGet: (): Promise<import('@shared/types').AppLogEntry[]> => ipcRenderer.invoke(CH.appLogGet),
  appLogClear: (): Promise<import('@shared/types').AppLogEntry[]> => ipcRenderer.invoke(CH.appLogClear),
  appLogExport: (): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }> => ipcRenderer.invoke(CH.appLogExport),
  onAppLogEvent: (cb: (e: import('@shared/types').AppLogEntry) => void) => {
    const listener = (_: unknown, e: import('@shared/types').AppLogEntry) => cb(e)
    ipcRenderer.on(CH.appLogEvent, listener)
    return () => ipcRenderer.removeListener(CH.appLogEvent, listener)
  },
  onPerfStall: (cb: (p: { msg: string }) => void): (() => void) => {
    const h = (_e: unknown, p: { msg: string }) => cb(p)
    ipcRenderer.on(CH.perfStall, h)
    return () => ipcRenderer.removeListener(CH.perfStall, h)
  },
  memoryRead: (a: { level: 'system' | 'workspace' | 'session'; wsPath?: string; sessionId?: string }): Promise<string> => ipcRenderer.invoke(CH.memoryRead, a),
  memoryWrite: (a: { level: 'system' | 'workspace' | 'session'; wsPath?: string; sessionId?: string; content: string }): Promise<void> => ipcRenderer.invoke(CH.memoryWrite, a),
  memoryClear: (a: { level: 'system' | 'workspace' | 'session'; wsPath?: string; sessionId?: string }): Promise<void> => ipcRenderer.invoke(CH.memoryClear, a),
  tokenUsageAggregate: (): Promise<import('../main/ipc/tokenUsageHandlers').TokenUsageRow[]> => ipcRenderer.invoke(CH.tokenUsageAggregate),
  // 成长宠物:一次性拉取当前信号 + 订阅后续实时推送。
  growthSignalGet: (): Promise<import('../main/tokens/dailyTokenCounter').GrowthSignal | null> => ipcRenderer.invoke(CH.growthSignalGet),
  onGrowthSignal: (cb: (s: import('../main/tokens/dailyTokenCounter').GrowthSignal) => void) => {
    const listener = (_: unknown, s: import('../main/tokens/dailyTokenCounter').GrowthSignal) => cb(s)
    ipcRenderer.on(CH.growthSignal, listener)
    return () => ipcRenderer.removeListener(CH.growthSignal, listener)
  },
  // 成长宠物包安装:主进程弹目录选择器,校验并拷贝后返回一个 CustomPet(取消 → null)。
  growthPetImport: (): Promise<{ ok: true; pet: import('@shared/petCustom').CustomPet } | { ok: false; error: string } | null> => ipcRenderer.invoke(CH.growthPetImport),
  // Run2 (P3-A): additive API surface for the new headless run controller. Coexists with startRun/resolve/
  // onEngineEvent above — none of those are touched.
  run2: {
    start: (opts: { workspacePath: string; runId: string; stages: unknown[]; projects: unknown[] }) => ipcRenderer.invoke(CH.run2Start, opts),
    // Task 8: the launch gate's 运行基准 section — see run2Handlers.ts's ProjectBaseInfo/run2BaseInfo doc.
    baseInfo: (workspacePath: string): Promise<import('../main/ipc/run2Handlers').ProjectBaseInfo[]> => ipcRenderer.invoke(CH.run2BaseInfo, { workspacePath }),
    resolveGate: (a: { workspacePath: string; eventId: string; decision: unknown }) => ipcRenderer.invoke(CH.run2ResolveGate, a),
    resolveLane: (a: { workspacePath: string; eventId: string; decision: unknown }) => ipcRenderer.invoke(CH.run2ResolveLane, a),
    addFeedback: (a: { workspacePath: string; text: string }) => ipcRenderer.invoke(CH.run2AddFeedback, a),
    editFeedback: (a: { workspacePath: string; id: string; text: string }) => ipcRenderer.invoke(CH.run2EditFeedback, a),
    removeFeedback: (a: { workspacePath: string; id: string }) => ipcRenderer.invoke(CH.run2RemoveFeedback, a),
    abort: (a: { workspacePath: string }) => ipcRenderer.invoke(CH.run2Abort, a),
    pause: (a: { workspacePath: string }) => ipcRenderer.invoke(CH.run2Pause, a),
    resume: (a: { workspacePath: string }) => ipcRenderer.invoke(CH.run2Resume, a),
    jumpBack: (a: { workspacePath: string; targetKey: string }) => ipcRenderer.invoke(CH.run2JumpBack, a),
    getState: (workspacePath: string) => ipcRenderer.invoke(CH.run2GetState, { workspacePath }),
    // P4-A launcher: list a workspace's named workflows + projects, and start one by id (server-side
    // resolves ws.workflows[].stages into a RunPlan — the renderer only picks workflowId/projectNames).
    launchInfo: (workspacePath: string) => ipcRenderer.invoke(CH.run2LaunchInfo, { workspacePath }),
    startWorkflow: (opts: { workspacePath: string; workflowId: string; projectNames: string[]; task?: string; runId: string }) =>
      ipcRenderer.invoke(CH.run2StartWorkflow, opts),
    // P1-4: in-chat launch gate's 确认 button — carries the gate's own per-project provider/model
    // selection + supplement/seed (see LaunchStartConfig in src/main/run/launch.ts), unlike
    // startWorkflow above which only forwards a workflowId + projectNames.
    launchStart: (cfg: { workspacePath: string; workflowId: string; projects: { name: string; provider: string; model: string }[]; supplement: string; seed: string; sessionId?: string }) =>
      ipcRenderer.invoke(CH.run2LaunchStart, cfg),
    // P5-UI Task 2: on-demand file content read for the RunPanel file viewer (read-only).
    readFile: (a: { path: string; cwd?: string }) => ipcRenderer.invoke(CH.run2ReadFile, a),
    // P-C2/T3 (disk-resume): checked on workspace open — is there an interrupted run left over from
    // before an app restart? Returns a ResumableSummary or null (see Run2Manager.resumable's doc).
    resumable: (workspacePath: string) => ipcRenderer.invoke(CH.run2Resumable, { workspacePath }),
    // P-C2/T3: 继续 — rebuild + resume the interrupted run from disk.
    resumeFromDisk: (workspacePath: string, sessionId?: string) => ipcRenderer.invoke(CH.run2ResumeFromDisk, { workspacePath, sessionId }),
    // P-C2/T3: 丢弃 — clear the saved state so it stops being offered.
    discardResumable: (workspacePath: string) => ipcRenderer.invoke(CH.run2DiscardResumable, { workspacePath }),
    // Spec §12.7 (run-history): list past runs for a workspace (newest first), and load one run's
    // full saved state for read-only replay.
    listRuns: (workspacePath: string) => ipcRenderer.invoke(CH.run2ListRuns, { workspacePath }),
    loadRun: (workspacePath: string, runId: string) => ipcRenderer.invoke(CH.run2LoadRun, { workspacePath, runId }),
    // Run-state UX fix: delete one run-history entry (refused by the main-process handler for the
    // workspace's currently-live run).
    deleteRun: (workspacePath: string, runId: string) => ipcRenderer.invoke(CH.run2DeleteRun, { workspacePath, runId }),
    onEvent: (cb: (p: { workspacePath: string; event: unknown }) => void) => {
      const listener = (_: unknown, p: { workspacePath: string; event: unknown }) => cb(p)
      ipcRenderer.on(CH.run2Event, listener)
      return () => ipcRenderer.removeListener(CH.run2Event, listener)
    },
    onUpdate: (cb: (p: { workspacePath: string; state: unknown }) => void) => {
      const listener = (_: unknown, p: { workspacePath: string; state: unknown }) => cb(p)
      ipcRenderer.on(CH.run2Update, listener)
      return () => ipcRenderer.removeListener(CH.run2Update, listener)
    },
    onLog: (cb: (p: { workspacePath: string; log: unknown }) => void) => {
      const listener = (_e: unknown, p: { workspacePath: string; log: unknown }) => cb(p)
      ipcRenderer.on(CH.run2Log, listener)
      return () => ipcRenderer.removeListener(CH.run2Log, listener)
    },
    // Task 1 (queue): a workspace's pending-queue length changed (enqueue/dequeue).
    onQueue: (cb: (p: { workspacePath: string; length: number }) => void) => {
      const listener = (_e: unknown, p: { workspacePath: string; length: number }) => cb(p)
      ipcRenderer.on(CH.run2Queue, listener)
      return () => ipcRenderer.removeListener(CH.run2Queue, listener)
    },
  },
}
// 截图浮层和权限拖拽卡片(src/main/windows/screenshot.ts)用同一份 preload + SHOT_ARG,只拿到这几个调用。
const forgeShotApi = {
  onInit: (cb: (init: ShotInit) => void) => {
    const l = (_e: unknown, init: ShotInit) => cb(init)
    ipcRenderer.on(CH.shotInit, l)
    return (): void => { ipcRenderer.removeListener(CH.shotInit, l) }
  },
  ready: () => ipcRenderer.invoke(CH.shotReady),
  done: (r: ShotResult) => ipcRenderer.invoke(CH.shotDone, r),
  onPermState: (cb: (s: PermCardState) => void) => {
    const l = (_e: unknown, s: PermCardState) => cb(s)
    ipcRenderer.on(CH.permCardState, l)
    return (): void => { ipcRenderer.removeListener(CH.permCardState, l) }
  },
  /** 必须在 dragstart 里同步调:主进程拿 webContents.startDrag 把 .app 拖出去 */
  permDrag: () => ipcRenderer.send(CH.permCardDrag),
  permRelaunch: () => ipcRenderer.invoke(CH.permCardRelaunch),
  permClose: () => ipcRenderer.invoke(CH.permCardClose),
}
// The computer-use overlay (src/main/windows/cuOverlay.ts) loads this same preload with CU_OVERLAY_ARG. It gets these
// five calls and nothing else: no `window.forge`, so a page in that window can't reach any other channel.
const cuOverlayApi = {
  onState: (cb: (s: CuOverlayState) => void) => {
    const listener = (_: unknown, s: CuOverlayState) => cb(s)
    ipcRenderer.on(CH.cuOverlayState, listener)
    return (): void => { ipcRenderer.removeListener(CH.cuOverlayState, listener) }
  },
  resolve: (id: string, decision: 'allow' | 'deny' | 'stop') => ipcRenderer.invoke(CH.cuResolve, { id, decision }),
  // no key: stop every session
  stop: () => ipcRenderer.invoke(CH.cuStop),
  openMain: () => ipcRenderer.invoke(CH.cuOpenMain),
  // rc3: dragging the pill; main reads the cursor itself, so only the phase goes over
  drag: (phase: 'start' | 'move' | 'end') => ipcRenderer.invoke(CH.cuOverlayDrag, phase),
}
if (process.argv.includes(CU_OVERLAY_ARG)) contextBridge.exposeInMainWorld('cuOverlay', cuOverlayApi)
else if (process.argv.includes(SHOT_ARG)) contextBridge.exposeInMainWorld('forgeShot', forgeShotApi)
else contextBridge.exposeInMainWorld('forge', api)
export type ForgeApi = typeof api
export type CuOverlayBridge = typeof cuOverlayApi
export type ForgeShotBridge = typeof forgeShotApi
