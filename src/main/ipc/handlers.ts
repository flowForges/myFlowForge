import { effectiveProxy } from '../net/systemProxy'
import { CH } from './channels'
import { gateNoteBody } from './gateNote'
import { type InvokeCtx, type InvokeEventLike, type MethodTable } from './invokeCtx'
import { capToolOutput, capToolOutputs, readCap } from '../chat/toolOutputCap'
import { createTerminalService, type TerminalService } from '../terminal/terminalService'
import type { HostCapabilities } from '../host/capabilities'
import { readSettings, writeSettings, readProjects, writeProjects, readWorkflows, writeWorkflows, readHookLibrary, writeHookLibrary, readCustomStages, upsertCustomStage, deleteCustomStage, upsertProject, setProjectDefaultBranch, setProjectAlias, registerWorkspace, unregisterWorkspace, readWorkspace, writeWorkspace, readAgentsConfig, writeAgentsConfig, readWorkspaceRegistry, setStageModel, isFullAccessAcked, ackFullAccess } from '../config/store'
import { providerSupportsPermissions, providerEnforcesReadonly, providerUsesCommandShim, permissionAppliesMidRun, permissionModeLabel, stricterPermissionMode, DEFAULT_PERMISSION_MODE } from '@shared/permissions'
import { acpKnownUnavailable, withAcpAvailability } from '../agents/acp/acpAvailability'
import { isAcpUnavailable } from '../agents/acp/acpChat'
import { isEffort } from '@shared/effort'
import { browserPermissionConflict, providerSupportsBrowserUse, DEFAULT_BROWSER_USE, BROWSER_TOOL_PREFIX } from '@shared/browserUse'
import { cuPreflight, cuBeginTurn, withoutCuEnv } from '../computerUse/chatTurn'
import { mainEntryPath } from '../agents/mainEntry'
import { computerUseHandlers } from '../computerUse/ipc'
import { userMessageOf } from '../chat/userMessage'
import { expandTilde } from '../config/paths'
import { buildWorkflow } from '../config/buildWorkflow'
import { cachedDetectProviders, invalidateDetectCache, patchDetectCache } from '../agents/detectCache'
import { rebuildProviderRegistry } from '../agents/registry'
import { refreshProviderModels, setProviderModels, setProviderTimezone } from '../agents/refreshModels'
import { checkExitIp } from '../net/exitIp'
import { checkCliUpdates } from '../agents/cliLatest'
import { buildAgentEnv } from '../agents/env'
import { providerTimezone } from '../agents/providerConfig'
import { statSync, mkdirSync, writeFileSync, existsSync, readFileSync, createWriteStream, accessSync, constants as fsConstants } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { editWorkspace } from '../workspace/workspaceService'
import { runWorkspaceSetup, SetupCancelledError } from '../workspace/workspaceSetup'
import { scanRepos } from '../workspace/scanRepos'
import { resolveSetupInteraction } from '../workspace/setupInteractions'
import { isArchivedWorkspace } from '../workspace/archivedGuard'
import { McpService } from '../agents/mcpService'
import { PluginMarket } from '../agents/pluginMarket'
import { NO_PLUGIN_CAPS } from '@shared/cliPlugins'
import { resolveRemovable, scanAddons } from '../agents/addons'
import { NO_MCP } from '../agents/mcpCli'
import { spawnAgent } from '../agents/procGroup'
import { addWorkflowFromTemplate, buildStageCatalog, upsertWorkflow, removeWorkflow, type WorkflowEdit } from '../workspace/editWorkflows'
import { summarizeRequirement } from '../chat/requirementSummary'
import { needsConversationDoc, buildConversationDoc, CONVERSATION_DOC_REL } from '../run/conversationDoc'
import { memoryRead, memoryWrite, memoryClear, type MemoryArg } from './memoryHandlers'
import { aggregateTokenUsage } from './tokenUsageHandlers'
import { currentGrowthSignal } from '../tokens/growthSignalRef'
import { workflowNameTaken } from '../../shared/workflowName'
import { listWorkspaces } from '../workspace/workspaceList'
import { readHomeStats } from '../workspace/homeStats'
import { sendTurn, history, addTurnAnswer } from '../chat/chatService'
import { dropOwnStart, markOwnStart, recordOwnEnd } from '../sessionLink/binding'
import { beginOwnTurn } from '../sessionLink/ownTurns'
import { catchUpSession, preSend } from '../sessionLink/handoff'
import { defaultHandoffDeps, handOff, handoffTargets, type AppHandoffDeps } from '../sessionLink/appHandoff'
import { codexThreadReaped } from '../agents/providers/codexAppServer'
import { ChatQueue } from '../chat/chatQueue'
import { appendMessage, readMessages, readSession as readChatSession } from '../chat/chatStore'
import { searchSessionContent } from '../chat/contentSearch'
import { CouncilRegistry } from '../council/registry'
import { CouncilEngine } from '../council/engine'
import { runSeat, seatResumeKey } from '../council/seatRunner'
import { collectMaterials, listCouncilProjects } from '../council/materials'
import { saveCouncil, saveLastConfig, loadLastConfig } from '../council/store'
import { validateCouncilConfig, type CouncilConfig, type CouncilSeat } from '@shared/council'
import { modelVisibleHistory } from '../chat/contextRebuild'
import { withLastMessageAt } from '../chat/sessionsView'
import { mergeLive } from '../chat/liveTurns'
import { readSessions, newSession, switchSession, closeSession, renameSession, setSessionMode, setSessionPermission, setSessionModel, setSessionBrowserUse, setSessionFast, setSessionEffort, continueFrom, getSession, setSessionWorkflow, autoNameIfDefault } from '../chat/sessionStore'
import { buildLaunchPlan, buildLaunchProjects, hasRequirement, type LaunchStartConfig } from '../run/launch'
import { buildWorkflowSession, tailLaunchConfig, stageDocRelPath, extractProjectBriefs } from '../run/workflowEnter'
import { advanceWorkflow, type WorkflowSessionState } from '../../shared/workflowSession'
import { workflowDisplayName, pickClient, pickHost, pickHostPatch, pickClientPatch } from '../config/schema'
import { agentSessionsForId } from '../chat/agentSessions'
import { botBridge, genPairing } from '../bot/botBridge'
import { pushService } from '../push/pushService'
import type { BotBridgeConfig, BotPlatform } from '../bot/botTypes'
import { distillModelFor } from '../chat/memory/distillModel'
import type { CreateWorkspaceOpts, ChatSendPayload, ChatEvent, Attachment, AskAnswers, AskQuestion, ChangesEvent, ChatGateSnapshot, ChatInterjectResult, ChatMessage, SessionsFile } from '@shared/types'
import type { AgentProvider, AgentSession, ChatBackgroundHooks, ConfirmDecision, ConfirmReq } from '../agents/types'
import { confirmAllowed } from '../agents/types'
import type { Settings, CustomAgent } from '../config/schema'
import { watch as chokidarWatch } from 'chokidar'
import { readChanges, readChangesMulti, readBranch } from '../git/changes'
import { perfSpan } from '../perf/perfSpans'
import { execFile, spawn } from 'node:child_process'
import { detectOpeners, resolveOpener, withoutOpener, openersCacheFile, OPENERS_CACHE_VERSION } from '../openers/detect'
import { readMacAppIcon } from '../openers/appIcon'
import { buildOpenCommand } from '../openers/buildOpenCommand'
import { launchOpener } from '../openers/launch'
import { writeJsonAtomic } from '../util/atomicWrite'
import { providerCommands } from '../commands/providerCommands'
import type { DetectedOpener } from '../../shared/openers'
import { readDiff, readFile } from '../git/diff'
import { readTree } from '../fs/fileTree'
import { searchContent } from '../fs/contentSearch'
import { WorktreeWatcher } from '../watcher/worktreeWatcher'
import { RunStore } from '../run/runStore'
import { Run2Manager } from '../run/manager'
import { registerRun2 } from './run2Handlers'
import { archiveWorkspaceLifecycle, restoreWorkspaceLifecycle } from '../workspace/archiveOps'
import { deleteWorkspace, removeWorkspaceFromList, discardPartialCreation } from '../workspace/deleteOps'
import { makeRunDelegate, cancelWorkspaceDelegates, listActiveDelegates } from '../chat/delegate'
import { readPetPack, readPetImage } from '../pet/petPack'
import { writePetImageFromDataUrl } from '../pet/petImageStore'
import { importCodexPetPack, discoverCodexPets } from '../pet/codexPetImport'
import { importGrowthPetPack } from '../pet/growthPetImport'
import { storeBackgroundFromPath, backgroundImageUrl, bgRelFromUrl, gcBackgrounds, resolveBackgroundAbs } from '../appearance/backgroundStore'
import { makeDiskPreviewCache, previewKeepRels } from '../appearance/previewCache'
import { listDownloadedFonts, downloadCatalogFont, deleteDownloadedFont } from '../appearance/fontStore'
import { catalogEntry } from '../../shared/fontCatalog'
import { nsfwValidate, nsfwCatalog, nsfwPreview, nsfwGallery, nsfwInstallPet, nsfwInstallBg } from '../nsfw/nsfwService'
import { wallpaperCatalog, wallpaperPreview, wallpaperInstall } from '../wallpaper/wallpaperService'
import { onlineWallpaperList, onlineWallpaperPreview, onlineWallpaperInstall } from '../wallpaper/onlineWallpaperService'
import { poolAdd, poolList, poolRemove, poolClear, poolKeepRels, folderImages, storeFolderImage } from '../wallpaper/wallpaperPool'
import { onlineId, type OnlineQuery, type OnlineWallpaper } from '@shared/onlineWallpaper'
import type { WallpaperItem } from '../../shared/wallpaper'
import { petPackCatalog, petPackPreview, petPackInstall, growthPackInstall } from '../petPack/petPackService'
import { codexMarketCatalog, codexMarketPreview, codexMarketInstall } from '../codexPetMarket/service'
import type { CodexMarketPet } from '@shared/codexPetMarket'
import type { PetPackItem, GrowthPackItem } from '../../shared/petPack'
import type { NsfwPet, NsfwBg } from '../../shared/nsfw'
import { createUpdateChecker } from '../update/updateChecker'
import { fetchLatestRelease } from '../update/githubSource'
import { pickInstaller } from '../update/installer'
import { createUpdateFlow, type ApplyMode } from '../update/updateFlow'
import type { UpdateBusyItem } from '@shared/types'
import { makeProxyFetch, makeContentFetch } from '../update/proxyFetch'
import { SELF_UPDATE_ENABLED } from '../config/buildFlavor'
import { stat as fsStat, rename as fsRename, unlink as fsUnlink, writeFile as fsWriteFile } from 'node:fs/promises'
import { startBridge } from '../mcp/forgeBridge'
import { authSocketAddress } from '../mcp/bridgeAddress'
import { startAuthBroker } from '../agents/authBroker'
import { gateRegistry } from '../gate/gateRegistry'
import { writeShimDir, shimmedPath, shimEnv } from '../agents/commandShim'
import { removeWorkspaceSkill } from '../skills/installSkill'
import { scanWorkspaceContext } from '../agents/contextMeta'
import { scanGlobalContext } from '../agents/globalContext'
import { getAppLog, clearAppLog, formatAppLog, logError, logInfo } from '../log/appLog'
import { resolveAppIconOptions } from '../appIcon'
import { installPlugin, uninstallPlugin, setPluginEnabled, readPlugins } from '../plugins/pluginStore'
import { listCatalog, installOfficial } from '../plugins/officialCatalog'
import { getPluginScheduler } from '../plugins/pluginSchedulerRef'
import { scanAll, readSession } from '../sessionImport/sources/index'
import { sessionImportCoverage } from '../sessionImport/coverage'
import { groupByCwd } from '../sessionImport/group'
import { readIndex, upsertSessions } from '../sessionImport/importStore'
import { importWorkspace } from '../sessionImport/importWorkspace'
import { continueExternal, markContinuable } from '../sessionImport/takeover'
import { probeGitRepo } from '../sessionImport/gitProbe'
import { collectGitCandidates } from '../sessionImport/importResult'
import { readScanCache, writeScanCache } from '../sessionImport/scanCache'
import type { DiscoveredSession } from '@shared/types'
import { resolveFileRef } from '../fs/fileRef'
import { readImageRef, imageOptsFor, imageBasesFor } from '../fs/imageRef'
import { listDir, defaultRoots } from '../fs/browse'
import { askAnswerNote } from '@shared/chat/askAnswerNote'

/**
 * 附件落盘时避开重名:`image.png` 已存在就依次试 `image-2.png`、`image-3.png`……返回真正能用的名字。
 *
 * 只在**最后一个**点处拆基名与扩展名:`log.tar.gz` → `log.tar-2.gz`(把整块当基名会得到
 * `log.tar.gz-2`,扩展名语义就丢了)。点开头的隐藏文件(`.env`)没有扩展名,整名当基名 → `.env-2`。
 */
export function uniqueAttachmentName(dir: string, name: string): string {
  if (!existsSync(join(dir, name))) return name
  const dot = name.lastIndexOf('.')
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  // 上限只是防病态循环(目录里真有上万个同名文件时别在这儿转到天荒地老),正常永远走不到。
  for (let n = 2; n < 10_000; n++) {
    const cand = `${base}-${n}${ext}`
    if (!existsSync(join(dir, cand))) return cand
  }
  return `${base}-${Date.now()}${ext}`
}

// 最近一次 registerIpc 建的共商注册表;app 退出时由 shutdownCouncils() 统一暂停落盘。
let activeCouncils: CouncilRegistry | null = null

/** app 退出:取消所有正在进行的共商发言,以「已暂停」落盘(重开后可继续)。 */
export function shutdownCouncils(): void {
  activeCouncils?.shutdown()
}

export function registerIpc(broadcast: (channel: string, payload: unknown) => void, providers: Record<string, AgentProvider>, caps: HostCapabilities, onSettings?: (s: Settings) => void, terminal?: TerminalService): MethodTable {
  const table: MethodTable = {}
  /**
   * 原地替代 `ipcMain.handle`。既有 handler 写的是 `(_e, arg) => …`,这里把 InvokeCtx 包成一个
   * 只有 `sender.send` 的假 event 喂回去 —— 于是 159 个 handler 的签名一行不用改。
   *
   * 重复注册同一个 channel 直接抛:`ipcMain.handle` 遇到重复也是抛,保持一致,
   * 而且这正是搬运期最容易犯的错(复制一段忘了改 channel 常量)。
   */
  const on = (ch: string, fn: (e: InvokeEventLike, ...args: any[]) => unknown) => {
    if (table[ch]) throw new Error(`duplicate ipc channel: ${ch}`)
    table[ch] = (ctx: InvokeCtx, ...args: unknown[]) => fn({ sender: { send: ctx.emit }, client: ctx.client }, ...args)
  }
  // Startup heal: the legacy in-memory orchestrator is gone; on a fresh launch nothing is running — any
  // session still stuck in mode:'workflow' (from a completed run before the reset fix, or an app crash
  // mid-run) is stale. Reset them to chat so their sidebar dot doesn't imply a live agent.
  for (const w of readWorkspaceRegistry()) {
    for (const s of readSessions(w.path).sessions) {
      if (s.mode === 'workflow') setSessionMode(w.path, s.id, 'chat')
    }
  }

  const mcpEntry = mainEntryPath(__dirname, 'forgeMcp.js')
  // AbortController for the in-flight workspace creation (one at a time), so 取消 can kill its git pulls.
  let setupAbort: AbortController | null = null

  // Run2 (P3-A): additive headless run controller, wired alongside (not replacing) the Orchestrator above.
  const run2Manager = new Run2Manager({
    providers,
    // Robustness: process.env has no proxy — networks where the CLI can't reach the API directly
    // (proxied corp networks etc.) would silently fail every run2 agent. buildAgentEnv(termProxy)
    // matches the narrator/detect/refreshModels usages elsewhere in this file (e.g. line ~105).
    env: buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }),
    makeStore: (w, r) => new RunStore(w, r),
    // §7.4 ③硬阻塞: same forge MCP entry the legacy Orchestrator + chat/delegate.ts already use —
    // lets each run open its own live forge bridge (RunController.setupBridge) so a stage agent can
    // call forge_ask on a hard blocker instead of only reporting via the ```forge-result``` fence.
    mcpEntry,
    emit: {
      event: (w, e) => broadcast(CH.run2Event, { workspacePath: w, event: e }),
      update: (w, s) => broadcast(CH.run2Update, { workspacePath: w, state: s }),
      log: (w, l) => broadcast(CH.run2Log, { workspacePath: w, log: l }),
      // Task 1 (queue): lets the renderer show "N runs queued" for a busy workspace.
      queue: (w, info) => broadcast(CH.run2Queue, { workspacePath: w, length: info.length }),
    },
    onError: (w, err) => console.error(`[run2] ${w}:`, err),
    // When a run finishes, drain any chat turns the user queued while it ran. Deferred closure — chatQueue
    // is declared below (line ~570) but this only fires at run-completion time, long after it's inited.
    onRunDone: (w) => chatQueue.runDone(w),
  })
  const run2 = registerRun2({
    manager: run2Manager, onInvoke: (ch, h) => on(ch, h as never),
    readWorkspace, readWorkflows: () => readWorkflows().workflows, readCustomStages: () => readCustomStages().stages,
  })

  const UPDATE_REPO = 'flowForges/myFlowForge'
  const updateChecker = createUpdateChecker({
    repo: UPDATE_REPO,
    currentVersion: () => caps.version(),
    // proxy-THEN-direct: the update check must survive a down/misrouted/socks proxy (settings.agentProxy).
    // makeProxyFetch had no direct fallback, so any proxy hiccup → throw → 永久「检查失败」even when GitHub
    // is directly reachable. makeContentFetch tries the proxy then falls back to a direct fetch.
    // Test package (MFF_TEST_BUILD=1) never self-updates: always "no new version", so nothing is downloaded
    fetchLatest: (r) => SELF_UPDATE_ENABLED ? fetchLatestRelease(r, { fetch: makeContentFetch(effectiveProxy(readSettings().agentProxy)) as (url: string, init?: unknown) => Promise<{ ok: boolean; json: () => Promise<any> }>, platform: process.platform, arch: process.arch }) : Promise.resolve(null),
    emit: broadcast,
    setTimeout: (fn, ms) => { setTimeout(fn, ms) },
    setInterval: (fn, ms) => { setInterval(fn, ms) },
  })
  if (SELF_UPDATE_ENABLED) updateChecker.start()

  // 更新前「退出会打断什么」。chatQueue / run2Manager / chatGateOwner 在下面才声明,但这里只在用户点了
  // 升级之后才被调用(那时 registerIpc 早已跑完),闭包引用不会碰到 TDZ。
  const listBusy = (): UpdateBusyItem[] => {
    const busy: UpdateBusyItem[] = []
    const wsName = (ws: string) => basename(ws) || ws
    const runningKeys = new Set<string>()
    for (const r of chatQueue.listRunning()) {
      runningKeys.add(`${r.workspacePath}\0${r.sessionId}`)
      const title = getSession(r.workspacePath, r.sessionId)?.title || r.text.slice(0, 24)
      busy.push({ kind: 'chat', workspacePath: r.workspacePath, label: `${wsName(r.workspacePath)} · ${title}` })
    }
    // ★这一轮结束了但进程还留着跑后台任务:可能已经跑了几个小时,升级重启会把它们一起杀掉。
    for (const b of chatQueue.listBackground()) {
      if (runningKeys.has(`${b.workspacePath}\0${b.sessionId}`)) continue
      busy.push({ kind: 'chat', workspacePath: b.workspacePath, label: `${wsName(b.workspacePath)} · ${getSession(b.workspacePath, b.sessionId)?.title ?? ''} · 后台任务 ×${b.count}` })
    }
    for (const ws of run2Manager.listActive()) busy.push({ kind: 'workflow', workspacePath: ws, label: `${wsName(ws)} · 工作流` })
    for (const d of listActiveDelegates()) busy.push({ kind: 'delegate', workspacePath: d.workspacePath, label: `${wsName(d.workspacePath)} · 后台子代理 ×${d.count}` })
    // 后台子代理升起的门没有聊天轮次托着,单独算;有轮次托着的门已经算在那条会话里了。
    for (const g of chatGateOwner.values()) {
      if (runningKeys.has(`${g.ws}\0${g.sessionId}`)) continue
      busy.push({ kind: 'gate', workspacePath: g.ws, label: `${wsName(g.ws)} · 等你回答:${g.title}` })
    }
    return busy
  }
  const updateFlow = createUpdateFlow({
    listBusy,
    planEnv: (assetName) => ({
      platform: process.platform, isPackaged: caps.isPackaged(), execPath: process.execPath, assetName,
      canWrite: (p) => { try { accessSync(p, fsConstants.W_OK); return true } catch { return false } },
    }),
    pid: process.pid,
    tmpDir: caps.tempDir(),
    join,
    writeScript: (p, content) => fsWriteFile(p, content, { mode: 0o755 }),
    spawnDetached: (cmd, args) => { spawn(cmd, [...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref() },
    quit: () => caps.quitApp(),
    openPath: caps.openPath,
    reveal: caps.revealInFileManager,
    emitReady: (busy, waiting) => broadcast(CH.updateReady, { busy, waiting }),
    emitProgress: (p) => broadcast(CH.updateProgress, p),
    emitDone: () => broadcast(CH.updateDone, {}),
    emitError: (message) => broadcast(CH.updateError, { message }),
    setInterval: (fn, ms) => setInterval(fn, ms),
    clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
    setTimeout: (fn, ms) => { setTimeout(fn, ms) },
  })

  on(CH.updateGet, () => ({ currentVersion: caps.version(), info: updateChecker.current(), downloaded: updateFlow.pending() }))
  on(CH.updateApply, (_e, mode: ApplyMode) => updateFlow.apply(mode))
  on(CH.updateCheck, () => { void updateChecker.check(true) })
  on(CH.updateStart, async () => {
    const info = updateChecker.current()
    if (!info) return
    const installer = pickInstaller({
      fetch: (url, init) => makeContentFetch(effectiveProxy(readSettings().agentProxy))(url, init as any) as any,
      join,
      tmpDir: caps.tempDir(),
      // Stream to a .part file (no 340MB in-memory buffer) + resume from a partial download.
      partSize: async (p) => { try { return (await fsStat(p)).size } catch { return 0 } },
      openWriter: (p, append) => {
        const s = createWriteStream(p, { flags: append ? 'a' : 'w' })
        return {
          write: (chunk) => new Promise<void>((res, rej) => s.write(chunk, (err) => err ? rej(err) : res())),
          close: () => new Promise<void>((res) => s.end(() => res())),
        }
      },
      finalize: (from, to) => fsRename(from, to),
      discard: (p) => fsUnlink(p).catch(() => {}),
    })
    try {
      const dest = await installer.run(info, (p) => broadcast(CH.updateProgress, p))
      updateFlow.downloaded(dest, info)
    } catch (e) {
      broadcast(CH.updateError, { message: e instanceof Error ? e.message : String(e) })
    }
  })

  // #13: the user answered a setup hook's confirm/input card (SetupProgress) — unblock the hook.
  // ★权限门(confirm)现在挂在**总线**上,输入门(input)还在 setupInteractions 里。先问总线:
  //  答得上就是一道门,答不上再按输入门处理。两边 id 不会撞(总线的是 `g-…`,输入门的是 `sh-…`)。
  on(CH.workspaceSetupResolve, (_e, a: { id: string; answer: { decision?: 'allow' | 'deny'; value?: string } }) => {
    if (a.answer?.decision && gateRegistry.resolve(a.id, a.answer.decision)) return
    resolveSetupInteraction(a.id, a.answer)
  })

  /**
   * ★★门总线的三条出口。**任何**界面都能用它把「还挂着的门」重建出来并回答 ——
   *  这正是建区那条路以前缺的东西:它的门只活在一个模态框的 React state 里,
   *  那个模态框一藏(「后台运行」)或一关,门就永远没人能答,而 hook 那边不超时、不兜底。
   */
  on(CH.gateList, (_e, a?: { workspacePath?: string }) => gateRegistry.list(a?.workspacePath ? { workspacePath: a.workspacePath } : undefined))
  on(CH.gateResolve, (_e, a: { id: string; decision: ConfirmDecision }) => gateRegistry.resolve(a.id, a.decision))
  // 总线 → 渲染层。★一条频道喂所有界面;谁要画、画成什么样,是界面自己的事。
  gateRegistry.subscribe((c) => broadcast(CH.gateEvent, c))
  on(CH.configGetSettings, () => readSettings())
  /**
   * ★★收到的是**补丁**,不是整份设置。只写在场的那几个键。
   *
   *  2026-09-20 的事故:Windows 上那台 app 在设置里动了一个开关,界面把**它自己那份完整快照**
   *  发了过来,于是这台 Mac 的 `agentProxy` 被写成了 Windows 的代理端口(本机根本没人听那个端口),
   *  codex/claude 全部 ConnectionRefused;同一次还把中转地址抹成了空。
   *  根因不是哪个字段算错了,而是**「我没动过的字段」也在写入范围里**。
   *  现在:界面只发动过的键(`useSettings.update`),这里只写在场的键 —— 两头都收口。
   */
  on(CH.configSetSettings, (_e, patch: Partial<Settings>) => {
    writeSettings({ ...readSettings(), ...pickHostPatch(patch), ...pickClientPatch(patch) })
    const s = readSettings()
    broadcast(CH.settingsChanged, s)
    onSettings?.(s)
    return s
  })

  // ── 设置的两个半边(第二期 C)。路由器用它们组合出上面那对:
  //    跟设备的永远本机答,跟机器的跟着当前 host 走。
  on(CH.configGetHostSettings, () => pickHost(readSettings()))
  // Q7:后写的赢 + 广播 + 说清是谁改的。只有「不是本机改的」才发 —— 自己改自己的不用告诉自己。
  const noteSettingsWriter = (e: { client?: { id: string; label: string } } | undefined) => {
    if (e?.client && e.client.id !== 'local') broadcast(CH.settingsChangedBy, { by: e.client.label })
  }
  on(CH.configSetHostSettings, (_e, patch: Partial<Settings>) => {
    // 只写这一半,而且只写**在场的键**。★不能整份写回去 —— 远程客户端手里那份「跟设备」的字段
    // 是**它自己**的(它的主题、它的壁纸),整份写会把这台机器的客户端设置覆盖成远程那台设备的;
    // 而带着全部 host 键写回来,会把这台机器上它根本没动过的设置一起盖掉(见 configSetSettings)。
    const prev = readSettings()
    const half = pickHostPatch(patch)
    writeSettings({ ...prev, ...half })
    const s = readSettings()
    // ★留证据。查 2026-09-20 那个「代理凭空变了」花掉大半个小时,就是因为**没有任何一行日志**
    //  记得住「谁在什么时候改了这台机器的哪个设置」。只记键名和是谁:值里有令牌和密钥。
    if (_e?.client && _e.client.id !== 'local') {
      const changed = (Object.keys(half) as (keyof Settings)[])
        .filter((k) => JSON.stringify(prev[k]) !== JSON.stringify(s[k]))
      if (changed.length) logInfo('config', `「${_e.client.label}」改了这台机器的设置: ${changed.join(', ')}`)
    }
    broadcast(CH.settingsChanged, s)
    noteSettingsWriter(_e)
    onSettings?.(s)
    return pickHost(s)
  })
  on(CH.configGetClientSettings, () => pickClient(readSettings()))
  on(CH.configSetClientSettings, (_e, patch: Partial<Settings>) => {
    const next = { ...readSettings(), ...pickClientPatch(patch) }
    writeSettings(next)
    const s = readSettings()
    broadcast(CH.settingsChanged, s)
    onSettings?.(s)
    return pickClient(s)
  })
  on(CH.appIconOptions, () => resolveAppIconOptions({
    resourcesPath: process.resourcesPath,
    appPath: caps.appPath() ?? '',
    isPackaged: caps.isPackaged(),
  }))
  on(CH.configListProjects, () => readProjects().projects)
  on(CH.configAddProject, (_e, input: { repoUrl: string; branch: string; alias?: string }) => upsertProject(input))
  on(CH.configDeleteProject, (_e, id: string) => {
    writeProjects({ projects: readProjects().projects.filter(p => p.id !== id) })
    return readProjects().projects
  })
  on(CH.configUpdateProjectBranch, (_e, input: { id: string; branch: string }) => setProjectDefaultBranch(input.id, input.branch))
  on(CH.configUpdateProjectAlias, (_e, input: { id: string; alias: string }) => setProjectAlias(input.id, input.alias))
  on(CH.configListWorkflows, () => readWorkflows().workflows)
  on(CH.configAddWorkflow, (_e, input: { name: string; stages: import('../config/buildWorkflow').StageSeed[] }) => {
    const list = readWorkflows().workflows
    // Enforce unique display names (the UI blocks this too; this is the safety net). Duplicate =
    // no-op returning the current list, so a bypassed UI can't silently create a confusing twin.
    if (workflowNameTaken(input.name, list.map(w => w.name))) return list
    const wf = buildWorkflow(input.name, input.stages, list.map(w => w.id))
    writeWorkflows({ workflows: [...list, wf] })
    return readWorkflows().workflows
  })
  on(CH.configDeleteWorkflow, (_e, id: string) => {
    writeWorkflows({ workflows: readWorkflows().workflows.filter(w => w.id !== id) })
    return readWorkflows().workflows
  })
  on(CH.configUpdateWorkflow, (_e, input: { id: string; plugins?: import('../config/schema').Plugin[]; stagePrompts?: Record<string, string>; stages?: import('../config/schema').Workflow['stages'] }) => {
    const list = readWorkflows().workflows
    writeWorkflows({ workflows: list.map(w => w.id === input.id ? {
      ...w,
      ...(input.plugins !== undefined ? { plugins: input.plugins } : {}),
      ...(input.stagePrompts !== undefined ? { stagePrompts: input.stagePrompts } : {}),
      // Full stage-list edit (#3): add/rename/delete/reorder stages + per-stage flags. writeWorkflows
      // runs it through WorkflowSchema, so at least one stage is enforced and shapes are validated.
      ...(input.stages !== undefined ? { stages: input.stages } : {}),
    } : w) })
    return readWorkflows().workflows
  })
  // --- Reusable hook library (slot-agnostic; snapshot-copied into workspaces at create time) ---
  on(CH.hookLibraryList, () => readHookLibrary().hooks)
  on(CH.hookLibrarySave, (_e, hook: import('../config/schema').LibraryHook) => {
    const list = readHookLibrary().hooks
    const next = list.some(h => h.id === hook.id) ? list.map(h => h.id === hook.id ? hook : h) : [...list, hook]
    writeHookLibrary({ hooks: next })
    return readHookLibrary().hooks
  })
  on(CH.hookLibraryDelete, (_e, id: string) => {
    writeHookLibrary({ hooks: readHookLibrary().hooks.filter(h => h.id !== id) })
    return readHookLibrary().hooks
  })
  on(CH.hookLibrarySetAll, (_e, hooks: import('../config/schema').LibraryHook[]) => {
    writeHookLibrary({ hooks })
    return readHookLibrary().hooks
  })
  // --- Global custom-stage library (定义一次,被多个工作流模版按 libId 引用,编辑一次处处生效) ---
  on(CH.customStagesList, () => readCustomStages().stages)
  on(CH.customStagesUpsert, (_e, def: Partial<import('../config/schema').CustomStage> & { name: string }) => {
    const list = upsertCustomStage(def)
    broadcast(CH.customStagesChanged, list)
    return list
  })
  on(CH.customStagesDelete, (_e, id: string) => {
    const list = deleteCustomStage(id)
    broadcast(CH.customStagesChanged, list)
    return list
  })
  // Cached: concurrent callers share one probe, results live 60s. `force` (重新检测) re-probes AND
  // honors the result (trustPersisted:false) so it can clear a genuinely-gone CLI; a normal detect keeps
  // last-known-good agents sticky so a slow cold-start probe never makes them vanish.
  // ★acpUnavailable 不进 detect 缓存,每次现取:它是本次运行里聊天握手的结果,随时可能变(见 acpAvailability.ts)。
  on(CH.agentsDetect, (_e, opts?: { force?: boolean }) =>
    cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { force: opts?.force === true, trustPersisted: opts?.force !== true })
      .then((list) => withAcpAvailability(list, providers)))
  // "有新版" 提示(只提示):安装版本由 detect 探测,这里查各 CLI 的 npm latest 并比对。走 termProxy(undici
  // 不认 HTTP_PROXY 环境变量),失败/未知包静默略过 —— 提示是锦上添花,绝不能拖垮或报错阻塞设置页。
  on(CH.agentsCliUpdates, (_e, installed: { id: string; version?: string }[]) =>
    checkCliUpdates(installed ?? [], makeProxyFetch(effectiveProxy(readSettings().agentProxy)), Date.now()))
  // Registry just changed (bin override / custom agent add-remove) — bypass the cache but stay sticky
  // (trustPersisted) so a transient probe failure during the rebuild doesn't wipe known-good agents.
  const redetect = () => cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { force: true, trustPersisted: true })
  on(CH.agentsGetConfig, () => readAgentsConfig())
  on(CH.agentsSetBin, (_e, a: { id: string; bin: string }) => {
    const cfg = readAgentsConfig()
    const existing = cfg.providers.find(p => p.id === a.id)
    const providersCfg = [
      ...cfg.providers.filter(p => p.id !== a.id),
      { id: a.id, binOverride: a.bin.trim(), env: existing?.env ?? {}, modelsCache: existing?.modelsCache ?? [], modelsFetchedAt: existing?.modelsFetchedAt ?? 0, customModels: existing?.customModels ?? [] },
    ]
    writeAgentsConfig({ ...cfg, providers: providersCfg })
    rebuildProviderRegistry(providers)   // mutate in place so orchestrator/handlers see new bins
    return redetect()
  })
  on(CH.agentsAddCustom, (_e, c: CustomAgent) => {
    const cfg = readAgentsConfig()
    writeAgentsConfig({ ...cfg, custom: [...cfg.custom.filter(x => x.id !== c.id), c] })
    rebuildProviderRegistry(providers)
    return redetect()
  })
  on(CH.agentsRemoveCustom, (_e, id: string) => {
    const cfg = readAgentsConfig()
    writeAgentsConfig({ ...cfg, custom: cfg.custom.filter(x => x.id !== id) })
    rebuildProviderRegistry(providers)
    return redetect()
  })
  on(CH.agentsRefreshModels, async (_e, providerId: string) => {
    const r = await refreshProviderModels(providerId, providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }))
    // 只更新这一家:整份作废会让下一次检测把所有 CLI 重新跑一遍(「刷一家像全局刷新」的原因)
    if (!r.error) patchDetectCache(providerId, { models: r.models })
    return r
  })
  on(CH.agentsSetModels, (_e, a: { id: string; models: { id: string; label: string; description?: string }[] }) => {
    const r = setProviderModels(a.id, a.models)
    // 改了列表:只更新这一家;清空(恢复默认)要回落到内置目录,那得真检测一次
    if (r.length) patchDetectCache(a.id, { models: r }); else invalidateDetectCache()
    return r
  })
  on(CH.agentsSetTimezone, (_e, a: { id: string; timezone: string }) => {
    setProviderTimezone(a.id, a.timezone)
    invalidateDetectCache()   // detect surfaces provCfg.timezone → refresh so the UI reflects the change
  })
  // agent 的出口:在**跑 agent 的那台机器**上问(这条走 host)。
  on(CH.netCheckExitIp, () => checkExitIp(effectiveProxy(readSettings().agentProxy)))
  // app 自身的出口:在**你面前这台设备**上问(这条在 CLIENT_ONLY 里)。原先设置面板那两个按钮
  // 共用上面一条,于是「应用自身的网络」块报的其实是 agentProxy 的出口 —— 看着像验过了,其实没验。
  on(CH.netCheckAppExitIp, () => checkExitIp(effectiveProxy(readSettings().appProxy)))
  on(CH.contextScan, (_e, workspacePath?: string) => {
    if (workspacePath && existsSync(workspacePath)) return scanWorkspaceContext(workspacePath, true)
    return { skills: [], rules: [], mcps: [{ name: 'forge', path: 'mcp://forge', reason: 'Forge workflow tools', state: 'ok' }] }
  })
  on(CH.contextScanGlobal, () => scanGlobalContext())
  on(CH.commandsList, (_e, providerId: string, wsPath?: string) => providerCommands(providerId, wsPath))
  on(CH.workspaceCreate, async (_e, opts: CreateWorkspaceOpts) => {
    const knownProjects = readProjects().projects
    const proxy = effectiveProxy(readSettings().agentProxy)
    // One creation at a time — hold its AbortController so CH.workspaceCancelSetup can kill the in-flight
    // git clone/fetch. Cleared in finally so a later create isn't cancelled by a stale controller.
    setupAbort = new AbortController()
    // Always route through the observable setup path so the create shows live pull progress. With no
    // step plugins runWorkspaceSetup just provisions + emits provision events — same result as the old
    // synchronous createWorkspace, but the UI is no longer silent during the (slow) git pulls.
    try {
      return await runWorkspaceSetup({
        opts, knownProjects, proxy, providers, signal: setupAbort.signal,
        emit: (e) => broadcast(CH.workspaceSetup, e),
      })
    } catch (e) {
      // On cancel OR failure, drop the sidebar record (registered early in runWorkspaceSetup) but KEEP
      // the on-disk .forge/workspace.json + partial worktrees, so re-picking the folder can restore the
      // config and continue. Re-throw so the renderer surfaces cancelled vs. error.
      unregisterWorkspace(expandTilde(opts.path))
      if (e instanceof SetupCancelledError) { const err = new Error('SETUP_CANCELLED'); err.name = 'SetupCancelledError'; throw err }
      throw e
    } finally {
      setupAbort = null
    }
  })
  on(CH.workspaceCancelSetup, () => { setupAbort?.abort() })
  on(CH.workspaceDiscardPartial, (_e, path: string) => discardPartialCreation(expandTilde(path)))
  on(CH.workspaceGet, (_e, path: string) => readWorkspace(path))
  on(CH.workspaceScanRepos, (_e, path: string) => scanRepos(path))
  // P4.1(2026-07-30):wsSetAutoDecide 已删除(autoDecide 随提案门一并废除)。
  on(CH.workspaceSetStageModel, (_e, a: { path: string; stageKey: string; provider: string; model: string }) => {
    setStageModel(a.path, a.stageKey, a.provider, a.model)
  })
  // Quick alias rename — just the display name (registry + workspace.json), no re-provisioning.
  on(CH.workspaceRename, (_e, a: { path: string; name: string }) => {
    const name = a.name.trim()
    if (!name) return
    const path = expandTilde(a.path)
    registerWorkspace(name, path)
    const ws = readWorkspace(path)
    if (ws) writeWorkspace({ ...ws, name })
    broadcast(CH.workspacesChanged, {})
  })

  // —— 加载项(2026-09-05 重做)——
  // 用户原话:「加载项里好像有 skill,所以 skill 是不是多余?」「能不能根据当前支持的 provider 扫描出来
  // 全局的 skill mcp rule?然后进行筛选」「我们加个操作,能不能删除?」——所以设置里的「Skill」页删了,
  // 这一条成了唯一入口,并且带上了删除。
  const addonScan = async () => {
    const list = await cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { trustPersisted: true })
    return scanAddons(homedir(), new Set(list.filter(p => p.installed).map(p => p.id)))
  }
  on(CH.addonsScan, () => addonScan())
  on(CH.addonsRemove, async (_e, a: { id: string }) => {
    // ★★每次删之前**重新扫一遍**,再按 id 去里面找。客户端传来的路径一个字都不信 ——
    //   见 agents/addons.ts 顶上的注释(这个 app 是能被手机和另一台电脑连上的)。
    const item = resolveRemovable(await addonScan(), a.id)
    if (!item) throw new Error('这一条现在删不了 —— 可能刚被别处改过,或者它属于插件包。刷新一下再看。')
    if (item.removeVia === 'cli') {
      await mcp.remove(item.provider, homedir(), item.name)
      return { ok: true, trashed: false, via: 'cli' as const }
    }
    const r = await caps.trashItem(item.path)
    if (r.error) throw new Error(r.error)
    return { ok: true, trashed: r.trashed, via: 'file' as const }
  })

  // —— MCP 面板(2026-09-05)——
  // 用户原话:「provider 是否支持 /mcp 这个命令,咱们得支持,因为我发现我想 mcp 授权,授权不了」。
  // 做法见 agents/mcpCli.ts:不模拟那一屏,而是调各 CLI 自己的 `mcp` 子命令。
  // ★授权**必须在 pty 里**跑(实测:管道 stdin 会被 CLI 当场拒),所以这里懒加载 node-pty ——
  //   和终端面板同一个模块、同一套失败说明。
  // MCP 面板和插件市场用的是同一套「怎么起这个 CLI」(找可执行文件、给什么环境、怎么跑一条命令)。
  const cliDeps = {
    binFor: async (id: string) => {
      const list = await cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { trustPersisted: true })
      const p = list.find(x => x.id === id)
      return p?.installed ? (p.binPath || p.bin || null) : null
    },
    envFor: (id: string) => buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy), timezone: providerTimezone(id) }),
    run: async (bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => {
      // ★不抛:list/help 失败是常态(没配、版本老、网络差),上层要拿到 stdout 自己判断。
      const r = await spawnAgent(bin, args, { cwd, env, reject: false, timeout: 60_000, all: true })
      return { stdout: String(r.all ?? r.stdout ?? ''), code: typeof r.exitCode === 'number' ? r.exitCode : 1 }
    },
    spawnPty: (bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) => {
      let nodePty: typeof import('node-pty')
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        nodePty = require('node-pty') as typeof import('node-pty')
      } catch (e) {
        throw new Error(`这台主机上的终端组件(node-pty)没装好,没法完成 MCP 授权:${e instanceof Error ? e.message : String(e)}`)
      }
      return nodePty.spawn(bin, args, { name: 'xterm-256color', cwd, env: env as Record<string, string>, cols: 120, rows: 30 })
    },
  }
  const mcp = new McpService(cliDeps)

  // —— 技能 / 插件市场(2026-09-05)——
  // 用户原话:「我们能不能接入技能市场?codex 的 app 里,有技能和插件,它的这些我们能不能支持点击安装?」
  // 探究结论见 agents/pluginMarket.ts:claude 和 codex 都有 `plugin` 子命令,连 --json 的形状都一样,
  // 只是**动词不同**(install/add、uninstall/remove)—— 所以动词也是探出来的。
  const market = new PluginMarket(cliDeps)
  on(CH.cliPluginsList, async () => {
    const list = await cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { trustPersisted: true })
    return Promise.all(list.filter(p => p.installed).map(async (p) => {
      try {
        const caps = await market.capsFor(p.id)
        return { providerId: p.id, displayName: p.displayName, caps, plugins: caps.plugin ? await market.list(p.id) : [], error: null }
      } catch (e) {
        return { providerId: p.id, displayName: p.displayName, caps: NO_PLUGIN_CAPS, plugins: [], error: e instanceof Error ? e.message : String(e) }
      }
    }))
  })
  on(CH.cliPluginsInstall, (_e, a: { providerId: string; id: string }) => market.install(a.providerId, a.id))
  on(CH.cliPluginsUninstall, (_e, a: { providerId: string; id: string }) => market.uninstall(a.providerId, a.id))
  /**
   * 一次问全:每个装了的 provider 认不认得 mcp、它下面有哪些服务器。
   * ★逐个 provider 各自容错:claude 的健康检查要走网络,一台超时不该把整块面板变成一句报错。
   * ★**在工作区目录里跑** —— 项目级(.mcp.json)的服务器只在那儿看得见。
   */
  on(CH.mcpOverview, async (_e, a: { workspacePath?: string }) => {
    const cwd = a?.workspacePath && existsSync(a.workspacePath) ? a.workspacePath : homedir()
    const list = await cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { trustPersisted: true })
    const installed = list.filter(p => p.installed)
    return Promise.all(installed.map(async (p) => {
      try {
        const caps = await mcp.capsFor(p.id)
        if (!caps.mcp) return { providerId: p.id, displayName: p.displayName, caps, servers: [], error: null }
        const servers = await mcp.list(p.id, cwd)
        return { providerId: p.id, displayName: p.displayName, caps, servers, error: null }
      } catch (e) {
        return { providerId: p.id, displayName: p.displayName, caps: NO_MCP, servers: [], error: e instanceof Error ? e.message : String(e) }
      }
    }))
  })
  on(CH.mcpLoginStart, (_e, a: { providerId: string; workspacePath?: string; name: string }) =>
    mcp.loginStart(a.providerId, a.workspacePath && existsSync(a.workspacePath) ? a.workspacePath : homedir(), a.name))
  on(CH.mcpLoginPaste, (_e, a: { id: string; redirectUrl: string }) => mcp.paste(a.id, a.redirectUrl))
  on(CH.mcpLoginWait, (_e, a: { id: string; ms?: number }) => mcp.waitResult(a.id, a.ms))
  on(CH.mcpLoginCancel, (_e, a: { id: string }) => { mcp.cancel(a.id) })
  on(CH.mcpLogout, (_e, a: { providerId: string; workspacePath?: string; name: string }) =>
    mcp.logout(a.providerId, a.workspacePath && existsSync(a.workspacePath) ? a.workspacePath : homedir(), a.name))

  // —— 手机端工作流编辑器(2026-09-04)——
  // 三条都很窄:列出能加哪些阶段、写回一条工作流、删一条。**故意不复用 workspaces:edit** ——
  // 那条会跑整套 editWorkspace(克隆项目、跑 hooks、重建 worktree),而这里要改的只是
  // workspace.json 里的一段配置。合并规则(为什么不是直接覆盖)见 workspace/editWorkflows.ts。
  on(CH.workflowStageCatalog, () => buildStageCatalog(readWorkflows().workflows, readCustomStages().stages))
  on(CH.workspaceSaveWorkflow, (_e, a: { workspacePath: string; workflow: WorkflowEdit }) => {
    if (isArchivedWorkspace(a.workspacePath)) throw new Error('工作区已归档，恢复后才能继续。')
    const ws = readWorkspace(a.workspacePath)
    if (!ws) throw new Error(`工作区不存在: ${a.workspacePath}`)
    const workflows = upsertWorkflow(ws, a.workflow, readWorkflows().workflows, readCustomStages().stages)
    writeWorkspace({ ...ws, workflows })
    broadcast(CH.workspacesChanged, {})
    // 新建那条的 id 是服务端生成的,回传给手机端好让它存完就选中它。
    const before = new Set(ws.workflows.map(w => w.id))
    return { id: workflows.find(w => !before.has(w.id))?.id ?? a.workflow.id }
  })
  /**
   * 从全局模板往这个工作区加一条工作流。
   *
   * ★★补的是一条**两端都有的**缺口:工作区一旦建好,之后新加的模板就再也进不去了
   *  (以前只有 `CreateWorkspace` 向导那一条路)。手机端的「模板库」用它,电脑端将来也能用同一条。
   * ★物化而不是引用 —— 理由见 `workspace/editWorkflows.ts` 里 `addWorkflowFromTemplate` 的注释。
   */
  on(CH.workspaceAddWorkflowFromTemplate, (_e, a: { workspacePath: string; templateId: string }) => {
    if (isArchivedWorkspace(a.workspacePath)) throw new Error('工作区已归档，恢复后才能继续。')
    const ws = readWorkspace(a.workspacePath)
    if (!ws) throw new Error(`工作区不存在: ${a.workspacePath}`)
    const workflows = addWorkflowFromTemplate(ws, a.templateId, readWorkflows().workflows, readCustomStages().stages)
    writeWorkspace({ ...ws, workflows })
    broadcast(CH.workspacesChanged, {})
    // 新加那条的 id 由服务端定(模板 id 被占时会换),回传给调用方好让它存完就选中。
    const before = new Set(ws.workflows.map(w => w.id))
    return { id: workflows.find(w => !before.has(w.id))!.id }
  })
  on(CH.workspaceDeleteWorkflow, (_e, a: { workspacePath: string; workflowId: string }) => {
    if (isArchivedWorkspace(a.workspacePath)) throw new Error('工作区已归档，恢复后才能继续。')
    const ws = readWorkspace(a.workspacePath)
    if (!ws) throw new Error(`工作区不存在: ${a.workspacePath}`)
    writeWorkspace({ ...ws, workflows: removeWorkflow(ws, a.workflowId) })
    broadcast(CH.workspacesChanged, {})
  })
  on(CH.workspaceEdit, async (_e, a: { path: string; opts: CreateWorkspaceOpts; runProjHooks?: boolean }) => {
    if (isArchivedWorkspace(a.path)) throw new Error('工作区已归档，恢复后才能继续。')
    const result = await editWorkspace({
      path: a.path, opts: a.opts, knownProjects: readProjects().projects, proxy: effectiveProxy(readSettings().agentProxy),
      emit: (ev) => broadcast(CH.workspaceSetup, ev),
      runProjHooks: a.runProjHooks, providers,
    })
    broadcast(CH.workspacesChanged, {})
    return result
  })
  const chatEmit = (e: ChatEvent) => {
    broadcast(CH.chatEvent, e)
    // 一轮结束后重播一次会话列表。lastMessageAt 是按消息文件 mtime 现算的,而写消息本身不会产生任何
    // sessions 事件 —— 不补这一下,侧栏那一行的时间会一直停在上次拉取列表时的值(一个刚跑完的会话仍显示
    // 几天前),直到用户碰巧做了个新建/切换/改名。done 和 error 都是终态,两者互斥。
    if (e.type === 'done' || e.type === 'error') {
      try { broadcastSessions(e.workspacePath, readSessions(e.workspacePath)) } catch { /* 会话文件读不到就算了,不能拖累事件广播 */ }
    }
  }
  // ConfirmDecision(而不是光 'allow'|'deny'):带选项的门(claude AskUserQuestion)要把用户选了什么一起送回
  // provider —— 只回 allow 等于什么都没答,模型会收到「没等到回复」。
  const chatConfirms = new Map<string, (decision: ConfirmDecision) => void>()
  /**
   * 最近被答掉的门:id → 谁答的、答了什么、在哪个会话。
   *
   * ★这是「先回先算」在多客户端下唯一会骗人的地方(设计文档 7.2 第 1 条)。
   * 手机点了「允许」,电脑上的卡片消失前有几百毫秒 —— 电脑前的人完全可能在这期间点了「拒绝」。
   * 现在的代码拿不到 resolver 就直接 return,**他会以为自己拦住了那条 `rm -rf`,其实已经放行了**。
   * 记下来,好在第二个答案落空时**当面告诉他**。
   */
  const recentlyResolved = new Map<string, { by: string; decision: string; ws: string; sessionId: string; ts: number }>()
  const rememberResolved = (id: string, by: string, decision: string, ws: string, sessionId: string) => {
    recentlyResolved.set(id, { by, decision, ws, sessionId, ts: Date.now() })
    // 只留最近 50 条 —— 迟到的答案都是几百毫秒级的,留久了没意义,还白占内存。
    if (recentlyResolved.size > 50) {
      const oldest = [...recentlyResolved.entries()].sort((a, b) => a[1].ts - b[1].ts)[0]
      if (oldest) recentlyResolved.delete(oldest[0])
    }
  }
  const DECISION_CN: Record<string, string> = { allow: '允许', deny: '拒绝', modify: '修改' }
  let chatConfirmSeq = 0
  // Chat-side ASK (question + optional options, returns a string) — the delegate bridge routes a
  // sub-agent's forge_ask here so it surfaces as a select/input ReqCard and the answer flows back.
  const chatAsks = new Map<string, (r: { decision: 'allow' | 'deny'; value?: string; choice?: number }) => void>()
  let chatAskSeq = 0
  // Owner (ws + session) + type of every OUTSTANDING chat gate, so a turn that ends WITHOUT the user
  // answering (CLI/turn timeout, error, 停止) can drain its orphaned gates — resolve the blocked promise
  // AND broadcast the matching *-resolved event. Without this the pet's 需确认/需输入 indicator (driven
  // purely by confirm-request→confirm-resolved in useChatActivity) stays stuck forever, because no
  // confirm-resolved is ever emitted for an abandoned gate. (proposeRun already drains this way; chat
  // confirm/ask never did.)
  // 除了 ws/session/type,还要留下【重建卡片所需的全部内容】(标题、目标、选项、提出时间)——
  // 见 CH.chatGateState:聊天视图重新挂载后要靠这份快照把卡片画回来,只记住"有一个门"是不够的。
  // ts 也必须留:卡片在时间线里按 ts 排序,重建时用原始时间才会落回它原来的位置。
  type GateMeta = {
    ws: string
    sessionId: string
    type: 'confirm' | 'ask'
    ts: string
    title: string
    where?: string
    options?: { t: string; d: string }[]
    // AskUserQuestion 的问题/选项:重建卡片时必须一起还原,否则重挂后又退回成那张没选项的空确认卡。
    questions?: AskQuestion[]
    agentName?: string
    /** 升这道门的工具名(claude 的 can_use_tool.tool_name)。浏览器门要据此留住,见 browserGateHeld。 */
    toolName?: string
    /**
     * 这道门「被自动放行了」时怎么记 —— 由 chatService 提供,把盾牌记到**那一次调用的工具卡**上
     * (见 ConfirmReq.onAutoAllow)。★纯运行时回调,不进 CH.chatGateState 的快照(那边是逐字段挑的)。
     * 门【已经挂在屏幕上】的时候用户才切到「完全访问」,走的是 allowPendingConfirms 那条路 ——
     * 它原来一律发一条系统消息,而消息正文是**原样的 shell 命令**,又落回「bash 的内容出现在
     * LLM 输出的地方」。有了它就挂卡上。
     */
    onAutoAllow?: () => void
    /** 后台子代理升的门:不属于任何一轮,哪一轮结束都不该把它拒掉,只跟着停止 / 进程退出 / 关会话走。 */
    background?: boolean
  }
  const chatGateOwner = new Map<string, GateMeta>()
  const drainChatGates = (wsPath: string, opts: { sessionId?: string; type?: 'confirm' | 'ask'; scope?: 'turn' | 'background' } = {}) => {
    for (const [id, meta] of [...chatGateOwner]) {
      if (meta.ws !== wsPath) continue
      if (opts.sessionId && meta.sessionId !== opts.sessionId) continue
      if (opts.type && meta.type !== opts.type) continue
      if (opts.scope && (opts.scope === 'background') !== !!meta.background) continue
      chatGateOwner.delete(id)
      if (meta.type === 'confirm') {
        const r = chatConfirms.get(id)
        if (!r) continue
        chatConfirms.delete(id)
        r('deny')
        broadcast(CH.chatEvent, { workspacePath: meta.ws, sessionId: meta.sessionId, type: 'confirm-resolved', id })
      } else {
        const r = chatAsks.get(id)
        if (!r) continue
        chatAsks.delete(id)
        r({ decision: 'deny' })
        broadcast(CH.chatEvent, { workspacePath: meta.ws, sessionId: meta.sessionId, type: 'ask-resolved', id })
      }
    }
  }
  const chatAsk = (wsPath: string, sessionId: string, question: string, options?: { t: string; d: string }[], agentName?: string): Promise<string | null> =>
    new Promise((resolve) => {
      const id = `ca-${++chatAskSeq}`
      chatGateOwner.set(id, { ws: wsPath, sessionId, type: 'ask', ts: new Date().toISOString(), title: question, options, agentName })
      chatAsks.set(id, (r) => {
        if (r.decision === 'deny') { resolve(null); return }
        // A typed custom answer (value) always wins over a picked option — the user chose to write their
        // own instead of taking a preset. Falls back to the chosen option's label when no text was typed.
        if (r.value && r.value.trim()) { resolve(r.value.trim()); return }
        if (options && options.length) resolve(options[r.choice ?? 0]?.t ?? null)
        else resolve(r.decision === 'allow' ? (r.value ?? '') : null)
      })
      broadcast(CH.chatEvent, { workspacePath: wsPath, sessionId, type: 'ask-request', id, title: question, options, agentName })
    })

  // ── 权限档在【运行中】切换的即时兑现 ────────────────────────────────────────────────────────
  // permissionMode 只在进程启动那一刻被翻译成 CLI 沙箱参数(agents/permissionArgs.ts),进程起来后沙箱就
  // 钉死了 —— 所以运行中切换默认只能等【下一轮】。唯一还能半途兑现的通道是 CLI 主动升起的确认门:门是
  // 我们答的,我们答 allow,CLI 就照做。于是权限档在门上要被【重新读一次】,而不是沿用起跑时的那个值。
  //
  // ★ 但带 questions 的门必须排除:那不是权限请求,是模型在【问人】(AskUserQuestion 借 can_use_tool 通道
  //   伪装成权限请求发出来)。自动 allow 会带着空 answers 回去,CLI 转头告诉模型「用户没有回答」——
  //   正是 3c899d3 修掉的那个 bug。
  const autoAllowable = (g: { questions?: AskQuestion[] }) => !g.questions?.length
  /**
   * ★★浏览器动作 + 会话的浏览器档是「每次询问」:权限档再宽也不替用户点。
   *  发车处(runTurn)已经拒掉「完全访问」+「每次询问」—— 但那只管**发车那一刻**。一轮跑到一半,
   *  用户嫌门多把会话切到「完全访问」(这正是真实场景),原来会把正在等的浏览器门一并放行,之后的
   *  浏览器门也全部自动放行:agent 在他登录着的浏览器里点什么都不再出声,「每次询问」当场失效。
   *  只留浏览器门;同一时刻的 Bash/Edit 照「完全访问」放行 —— 那是用户切档想要的效果。
   */
  const browserGateHeld = (g: { toolName?: string }, wsPath: string, sessionId: string) =>
    !!g.toolName?.startsWith(BROWSER_TOOL_PREFIX)
    && (getSession(wsPath, sessionId)?.browserUse ?? DEFAULT_BROWSER_USE) === 'ask'
  const gateWhere = gateNoteBody

  const emitNote = (wsPath: string, sessionId: string, noteText: string) => {
    const id = `sys-${Date.now()}`
    broadcast(CH.chatEvent, { workspacePath: wsPath, sessionId, type: 'assistant-start', id, model: '系统' })
    const note: ChatMessage = { id, who: 'ai', text: noteText, model: '系统', ts: new Date().toISOString().slice(11, 19) }
    appendMessage(wsPath, sessionId, note)
    // ★note:true —— 这是一行审计/提示,不是回复。通知、推送据此不响(会话可能还在跑)。
    broadcast(CH.chatEvent, { workspacePath: wsPath, sessionId, type: 'done', message: note, note: true })
  }

  // 用户在门【已经挂在屏幕上】的时候才切到「完全访问」(被问烦了才去切,这才是真实场景)——把该会话所有
  // 挂起的确认门就地放行,卡片当场消失。只碰 confirm 门:ask 门是子代理在问人,与权限档无关。
  const allowPendingConfirms = (wsPath: string, sessionId: string, by = '本机') => {
    for (const [id, meta] of [...chatGateOwner]) {
      if (meta.ws !== wsPath || meta.sessionId !== sessionId || meta.type !== 'confirm') continue
      if (!autoAllowable(meta) || browserGateHeld(meta, wsPath, sessionId)) continue
      const r = chatConfirms.get(id)
      if (!r) continue
      chatGateOwner.delete(id)
      chatConfirms.delete(id)
      r('allow')
      broadcast(CH.chatEvent, { workspacePath: wsPath, sessionId, type: 'confirm-resolved', id })
      rememberResolved(id, by, 'allow', wsPath, sessionId)
      // ★★能挂卡就挂卡:盾牌落在**那一次调用自己的工具卡**上,对话流里一个字都不加。
      //   原来这里一律发消息,而消息正文是【原样的 shell 命令】—— 顶着「系统 · 回答」的样子夹在
      //   工具卡和真正的回答中间,正是用户说的「bash 的内容出现在了 LLM 输出的地方」。
      // ★但「别的设备切的」必须说一声:这台机器上挂着的门会**当场凭空消失**,不说清楚,电脑前的人
      //   只会觉得界面出了鬼。这条只说【是谁切的】,不再把命令原文抄进正文(卡上就有)。
      // ★拿不到工具卡(老的 v1 审批方法之类给不出 id)才回落成原来那条带命令的审计消息 ——
      //   「不能悄悄放行」这条约束一步都不让。
      if (meta.onAutoAllow) {
        meta.onAutoAllow()
        if (by !== '本机') emitNote(wsPath, sessionId, `🛡 「${by}」切到了「完全访问」，这台机器上挂着的确认已自动放行。`)
      } else {
        emitNote(wsPath, sessionId, by === '本机'
          ? `🛡 已切到「完全访问」，自动放行：${gateWhere(meta)}`
          : `🛡 「${by}」切到了「完全访问」，自动放行：${gateWhere(meta)}`)
      }
    }
  }
  // 权限档的唯一写入口(IPC 与机器人桥共用):落盘 + 广播 + 若切到 full 就排空挂起的门 + 该说的说清楚。
  const applyPermission = (wsPath: string, sessionId: string, mode: import('@shared/permissions').PermissionMode, by = '本机') => {
    const prev = getSession(wsPath, sessionId)?.permissionMode ?? DEFAULT_PERMISSION_MODE
    const file = setSessionPermission(wsPath, sessionId, mode)
    broadcastSessions(wsPath, file)
    if (mode === 'full') allowPendingConfirms(wsPath, sessionId, by)
    // ★这个会话还有活进程(后台任务 / CLI 自己起的一轮)时,切档要真的切到它身上:不然界面写只读,它还按完全访问跑。
    for (const [id, p] of Object.entries(providers)) {
      const native = p.setChatPermission ? readChatSession(wsPath, sessionId, id) : undefined
      if (native) void p.setChatPermission!(wsPath, native, mode).then((note) => { if (note) emitNote(wsPath, sessionId, note) }).catch(() => { /* 进程刚好没了 */ })
    }
    // 运行中改档,但这个 provider 的沙箱是启动参数、进程起来就钉死了(见 agents/permissionArgs.ts)——
    // 不说一声,用户只会以为「我切了但没反应 = 这功能坏了」。
    // 不提示的两种情况:① claude 切到完全访问,门重读后当场就兑现了;② cursor 这类压根不吃权限档的
    // provider —— 对它们说「下一条消息生效」是骗人的,它永远不生效(picker 上已经标了"不支持")。
    const running = chatQueue.runningProvider(wsPath, sessionId)
    const runningAcpDown = !!running && acpKnownUnavailable(providers[running]?.bin)
    if (running && !providers[running]?.setChatPermission && providerSupportsPermissions(running, runningAcpDown) && !permissionAppliesMidRun(running, mode, runningAcpDown, chatQueue.runningPermissionMode(wsPath, sessionId), readSettings().codexTransport === 'app-server')) {
      const who = providers[running]?.displayName ?? running
      emitNote(wsPath, sessionId,
        `🛡 已切到「${permissionModeLabel(mode)}」· ${who} 不支持运行中改档，当前这一轮仍按「${permissionModeLabel(prev)}」跑完，下一条消息才生效。`)
    }
    return file
  }

  // Per-(workspace, session) count of in-flight fire-and-forget delegate batches. The chat turn ends
  // the moment forge_delegate returns 「已派发」, but the sub-agents keep running — this lets the
  // composer show a running/stop state across that boundary instead of looking idle. Broadcast on every
  // change so the renderer (useChat) can OR it into its running indicator.
  const delegateBusy = new Map<string, number>()
  const bumpDelegateBusy = (wsPath: string, sessionId: string, delta: number) => {
    const k = `${wsPath}::${sessionId}`
    const n = Math.max(0, (delegateBusy.get(k) ?? 0) + delta)
    if (n) delegateBusy.set(k, n); else delegateBusy.delete(k)
    broadcast(CH.chatEvent, { workspacePath: wsPath, sessionId, type: 'delegate-busy', active: n > 0 })
  }

  // Lightweight delegation (path A): the chat agent dispatches sub-agents into projects without the
  // workflow gate. Runs are ephemeral (no run slot). The legacy orchestrator + its chat-triggered
  // proposeRun gate are gone — the only workflow-run entry point is now the run2 「工作流运行」launcher.
  const runDelegate = makeRunDelegate({ providers, proxy: () => effectiveProxy(readSettings().agentProxy), mcpEntry, readWorkspace })
  const sealedWorkspaces = new Set<string>()
  /**
   * 额度用完的会话。★只在内存里:重启后标记没了、排好的自动继续也没了 —— 下次发消息时 CLI 会再说一次。
   * 「自动继续」= 到重置时间(+1 分钟余量)替用户发一句「继续」,走和手动发送同一条队列。默认关。
   */
  const limitTracker = (() => {
    const hits = new Map<string, { workspacePath: string; sessionId: string; resetsAt?: number; timer?: ReturnType<typeof setTimeout> }>()
    const key = (ws: string, sid: string) => `${ws}\n${sid}`
    const announce = () => broadcast(CH.chatLimitSessions, [...hits.values()].map(({ workspacePath, sessionId, resetsAt }) => ({ workspacePath, sessionId, resetsAt })))
    return {
      hit(p: ChatSendPayload, resetsAt?: number) {
        const k = key(p.workspacePath, p.sessionId)
        const prev = hits.get(k); if (prev?.timer) clearTimeout(prev.timer)
        const rec: { workspacePath: string; sessionId: string; resetsAt?: number; timer?: ReturnType<typeof setTimeout> } = { workspacePath: p.workspacePath, sessionId: p.sessionId, resetsAt }
        if (resetsAt && readSettings().autoContinueOnLimit) {
          const wait = Math.max(5_000, resetsAt - Date.now() + 60_000)
          // ★setTimeout 上限约 24.8 天;再远的就不排了。
          if (wait < 2 ** 31 - 1) {
            rec.timer = setTimeout(() => {
              hits.delete(k); announce()
              if (!readSettings().autoContinueOnLimit) return
              try { chatQueue.enqueue({ ...p, text: '继续', attachments: [] }, '自动继续') } catch (e) { logError('chat', '自动继续失败', String(e)) }
            }, wait)
            rec.timer.unref?.()
          }
        }
        hits.set(k, rec); announce()
      },
      clear(ws: string, sid: string) {
        const k = key(ws, sid); const prev = hits.get(k)
        if (!prev) return
        if (prev.timer) clearTimeout(prev.timer)
        hits.delete(k); announce()
      },
      list: () => [...hits.values()].map(({ workspacePath, sessionId, resetsAt }) => ({ workspacePath, sessionId, resetsAt })),
    }
  })()
  on(CH.chatLimitList, () => limitTracker.list())
  const runTurn = async (payload: ChatSendPayload) => {
    // ★排队的消息带的是发送那一刻的档:排队期间用户切严了,不能拿旧档把它放回去(活进程上刚切好的只读会被这条消息撤销)。
    //  取更严的而不是直接用落盘的:工作流阶段有自己的档,可能比会话的更严。没带档的载荷(机器人 / 宠物)只在切到只读时才补上。
    //  下面的发车检查(浏览器冲突、完全访问授权)仍按载荷原样判,这里只决定进程实际跑在哪一档。
    const storedMode = getSession(payload.workspacePath, payload.sessionId)?.permissionMode
    const effectiveMode = storedMode ? stricterPermissionMode(payload.permissionMode ?? DEFAULT_PERMISSION_MODE, storedMode) : payload.permissionMode
    const turnPayload = effectiveMode === (payload.permissionMode ?? DEFAULT_PERMISSION_MODE) || effectiveMode === payload.permissionMode ? payload : { ...payload, permissionMode: effectiveMode }
    removeWorkspaceSkill(payload.workspacePath)   // pure chat (P5 T1): forge-workflow skill has no reader anymore
    // 会话互通(先于一切发车检查,也先于 beginOwnTurn —— 否则我方永远算「在写」):官方 App 里新增的轮次先补进来,
    // 会话正在 App(或另一个 Forge 会话)里进行就不发:消息回到队首,吸附区出阻断条等「重试」。
    const handoff = await preSend(payload.workspacePath, payload.sessionId, payload.agent).catch(() => ({ appended: [] as ChatMessage[], busy: undefined }))
    if (handoff.appended.length) chatEmit({ workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'external', messages: handoff.appended })
    if (handoff.busy) {
      chatEmit({ workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'busy_elsewhere', app: handoff.busy })
      return { busyElsewhere: handoff.busy }
    }
    // ★★设计 §4.3「Forge 拒绝『完全访问』+『每次询问』」必须守在**发车的地方**,不能只靠 Composer:
    //  工作流阶段起手一轮、机器人桥、宠物窗这三条路都带着会话的 browserUse,却一条都不经过 Composer ——
    //  一个配成 'full' 的阶段 + 会话上的「每次询问」,就会带着 `--chrome` 和 bypassPermissions
    //  (§2.4 实测:0 道门)跑出去,用户连键盘都没碰。三条路(加上输入框)全都经 chatQueue 走到这里。
    // ★★两个档都要查:payload 里的档决定 spawn 参数(阶段起手那条路),**落盘的**档决定 toolConfirm
    //  是不是把每道门都自动放行(见下面 toolConfirm:mode === 'full' 直接 allow)。机器人桥和宠物的载荷
    //  不带 permissionMode,spawn 按 acceptEdits 起、门也会升 —— 但会话落盘是 full(桥的 /perm 就能
    //  切过去)时,每道门照样被自动放行,「每次询问」一样是假的。只看 payload 会漏掉这两条。
    // ★★为什么是**拒绝整轮**而不是悄悄降成 `--no-chrome`:设计原话是「Forge 拒绝这个组合 … 不做自动
    //  降级」,Composer 那边也是挡住发送。悄悄降级的话,chip 上还写着「每次询问」,这一轮却没有浏览器
    //  能力 —— 同一个开关从哪儿发就时好时坏,而真正的矛盾留在会话上,下一条机器人消息又撞上来。拒绝 +
    //  把原因说清,让用户二选一改掉,才是一次性解决。
    // ★不动用户的任何落盘设置(不改权限档、不改浏览器档):那是另一种「悄悄替用户做决定」。
    // ★★先查这一轮真跑的 provider 支不支持浏览器:payload.browserUse 是**会话级**的存量设置,不管
    //  这一轮切到哪个 agent 都原样带着(桥/宠物/阶段起手尤其如此)。`providerSupportsBrowserUse` 只有
    //  claude 这一家(见 browserUse.ts 的 BROWSER_USE_PROVIDERS)——切到 codex 等 provider 时,CLI 根
    //  本不会起 `--chrome`,也就没有「每次询问形同虚设」这回事,冲突判断对它不适用。原来不分 provider
    //  一律判一次,会把 codex/full/ask 也当成冲突挡掉——Composer 又只在 claude 下露出浏览器档 chip
    //  (Composer.tsx ~704),用户连「请把浏览器改成 xxx」这句话指的那个开关都看不见,整轮被锁死。
    if (providerSupportsBrowserUse(payload.agent)) {
      const browser = payload.browserUse ?? DEFAULT_BROWSER_USE
      const stored = getSession(payload.workspacePath, payload.sessionId)?.permissionMode
      const conflict = browserPermissionConflict(browser, payload.permissionMode ?? DEFAULT_PERMISSION_MODE)
        ?? browserPermissionConflict(browser, stored ?? DEFAULT_PERMISSION_MODE)
      if (conflict) {
        // ★先把用户那句原文落盘,再记系统提示 —— 否则从手机/机器人发来的那句话就凭空消失了,
        //  电脑上只看得到「没有发出」,不知道没发出的是什么(userMessage.ts)。
        const um = userMessageOf(payload)
        appendMessage(payload.workspacePath, payload.sessionId, um)
        broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'user', message: um })
        emitNote(payload.workspacePath, payload.sessionId, `⛔ 这一轮没有发出:${conflict}`)
        return
      }
    }
    // ★★电脑操作:同一条「拒绝整轮 + 说清原因、不改任何设置」的路(spec §5.3)。只查本机轮次 —— 别的轮次本来就
    //  拿不到工具,照常跑。档取载荷与落盘里**更严**的那个:codex 必须两边都已是「完全访问」才放行。
    const cu = caps.computerUse?.()
    const cuKey = { workspacePath: payload.workspacePath, sessionId: payload.sessionId }
    const cuPre = await cuPreflight(cu, cuKey, {
      origin: payload.origin,
      agent: payload.agent,
      perm: stricterPermissionMode(payload.permissionMode ?? DEFAULT_PERMISSION_MODE, getSession(payload.workspacePath, payload.sessionId)?.permissionMode ?? DEFAULT_PERMISSION_MODE),
    })
    if (cuPre.conflict) {
      const um = userMessageOf(payload)
      appendMessage(payload.workspacePath, payload.sessionId, um)
      broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'user', message: um })
      emitNote(payload.workspacePath, payload.sessionId, `⛔ 这一轮没有发出:${cuPre.conflict}`)
      return
    }
    const provider = providers[payload.agent] ?? providers['claude'] ?? Object.values(providers)[0]
    const confirm = (req: { title: string; where?: string; questions?: AskQuestion[]; toolName?: string; onAutoAllow?: () => void; background?: boolean }) => new Promise<ConfirmDecision>((resolve) => {
      const id = `cc-${++chatConfirmSeq}`
      chatConfirms.set(id, resolve)
      chatGateOwner.set(id, { ws: payload.workspacePath, sessionId: payload.sessionId, type: 'confirm', ts: new Date().toISOString(), title: req.title, where: req.where, questions: req.questions, toolName: req.toolName, onAutoAllow: req.onAutoAllow, background: req.background })
      broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'confirm-request', id, title: req.title, where: req.where, questions: req.questions })
    })
    // CLI 的逐操作确认门专用出口:升门【之前】先读一次会话当前的权限档,已经是「完全访问」就直接放行,
    // 卡片根本不弹(用户切到 full 的意思就是「别再问我」)。留一行审计痕迹,不做无声放行。
    //
    // ★ 只给 provider 的逐操作门用,不能给下面那个「无沙箱 provider 预授权门」用:那个门已经自己按
    //   payload.permissionMode !== 'full' 守过了,再叠一层等于替用户默默写下 fullAccessAck ——
    //   那是另一件事的授权,不是同一件。
    const toolConfirm = (req: { title: string; where?: string; questions?: AskQuestion[]; toolName?: string; toolUseId?: string; readOnly?: boolean; onAutoAllow?: () => void; background?: boolean; agentId?: string }): Promise<ConfirmDecision> => {
      const mode = getSession(payload.workspacePath, payload.sessionId)?.permissionMode
      // ★★「自动(工作区)」档下,**确定是只读**的请求不升门。
      //  这个档的原话是「自动修改工作区内的文件」—— 而读比改弱,为一次纯读去问一遍,
      //  等于让人替一个他已经授权过的动作按一次确认。用户原话:「不要卡在那了」。
      //  ★`readOnly` 只有 provider 自己判得出来时才为 true(codex 靠官方给的 commandActions),
      //   我们**绝不猜命令字符串**;拿不准就是 false,照常升门。见 codexApproval.ts 的 codexReadOnly。
      //  ★放行同样要留痕:走的是下面同一条 onAutoAllow / 审计消息,不存在悄悄放行。
      if (autoAllowable(req) && !browserGateHeld(req, payload.workspacePath, payload.sessionId) && (mode === 'full' || (mode === 'auto' && req.readOnly))) {
        // ★★优先记在**那次调用自己的工具卡**上(`ToolActivity.autoAllowed`),不往对话流里插消息。
        //   原来每放行一次就发一条 `who:'ai'` 的消息,顶着「系统」头像 +「回答」标签,长得和模型的
        //   回答一模一样,还夹在工具卡和真正的回答中间。用户原话:「bash 的结果应该在 bash 的那个
        //   折叠里,不应该出现在 LLM 输出的内容界面啊」。它是那次调用的属性,不是一句回答。
        // ★拿不到工具卡(别的 provider 不给 tool_use_id)才回落成发消息 —— **不能悄悄放行**,
        //   「留一行审计痕迹」这条约束一步都不让。
        if (req.onAutoAllow) req.onAutoAllow()
        else emitNote(payload.workspacePath, payload.sessionId,
          mode === 'full'
            ? `🛡 已按当前权限档「完全访问」自动放行：${gateWhere(req)}`
            : `🛡 只读操作，已按当前权限档「自动(工作区)」放行：${gateWhere(req)}`)
        return Promise.resolve('allow')
      }
      return confirm(req)
    }
    // Pre-run consent gate: providers with no sandbox dimension (cursor/opencode; gemini/qwen/copilot only once
    // their ACP handshake is known to have failed this app session — otherwise ACP gates each operation)
    // ignore the permission档 and run with blanket full access (--force/--allow-all-tools/--yolo). Make
    // that explicit — ask ONCE per (workspace, provider), remember an allow. 'full' mode = the user
    // already chose full access, so skip. Interactive/sandboxed providers (claude/codex/qoder) don't hit this.
    // Classify by payload.agent — the selected provider id, always present — NOT provider.id, which
    // requires the provider object to be resolved (undefined when providers is empty). Label falls back
    // to the id if the provider object isn't available.
    const gateProviderId = payload.agent
    const gateLabel = provider?.displayName ?? payload.agent
    const ensureFullAccess = async (): Promise<boolean> => {
      if (payload.permissionMode === 'full' || isFullAccessAcked(payload.workspacePath, gateProviderId)) return true
      const decision = await confirm({
        title: `${gateLabel} 无法逐操作确认，本次将以「完全访问」运行（可修改任意文件、可联网）。是否授权？（本工作区将记住）`,
      })
      if (decision !== 'allow') {
        emitNote(payload.workspacePath, payload.sessionId, `已取消：未授权 ${gateLabel} 以完全访问运行。`)
        return false
      }
      ackFullAccess(payload.workspacePath, gateProviderId)
      // Keep the renderer's in-memory settings snapshot in sync — otherwise its next config:set-settings
      // (any UI settings save) writes back a stale fullAccessAck and wipes this ack. Mirrors the
      // pinnedWorkspaces/workspaceOrder writers in this file.
      broadcast(CH.settingsChanged, readSettings())
      return true
    }
    // ★只读档且这个 provider 的只读是硬限制(见 READONLY_ENFORCED_PROVIDERS)时不是「以完全访问运行」,不问。
    const gateAcpDown = acpKnownUnavailable(provider?.bin)
    const readonlyEnforced = payload.permissionMode === 'readonly' && providerEnforcesReadonly(gateProviderId, gateAcpDown)
    if (!providerSupportsPermissions(gateProviderId, gateAcpDown) && !readonlyEnforced && !(await ensureFullAccess())) return
    const store = new RunStore(payload.workspacePath, 'chat-bridge')
    // forge_delegate is fire-and-forget: its MCP call returns 「已派发」at once, so without this the turn
    // would resolve while the sub-agents keep running in the background — and the NEXT message would start
    // a CONCURRENT turn (a 2nd batch running alongside the 1st, their progress blocks scattered). Collect a
    // completion promise per batch dispatched THIS turn and await them before the turn resolves, so
    // ChatQueue keeps this workspace busy and a message typed mid-run queues until the batch finishes.
    const delegateBatches: Promise<void>[] = []
    const bridge = await startBridge(store.runDir, {
      store, runId: 'chat', workspaceName: payload.workspacePath,
      agentName: () => 'chat', agentStage: () => 'chat',
      ask: async () => null, setContext: () => {},
      // 神经切断:聊天不再是工作流入口("聊着聊着突然启动工作流"是用户的#1投诉)。主代理调
      // forge_propose_plan 时,不再调 proposeRun 开真门/真跑,只回一句引导去「工作流运行」启动器,
      // 并对 MCP 调用方回 approved:false(不阻塞、不误导主代理以为方案在等待批准)。
      proposePlan: () => {
        emitNote(payload.workspacePath, payload.sessionId, '工作流请到「工作流运行」模式用启动器发起（聊天不再自动开工作流）。')
        return Promise.resolve({ approved: false })
      },
      delegate: (a: { task: string; projects?: string[]; write?: boolean; brief?: string }) => {
        // Per-call: the batch's runId (from onBatchStart) so onComplete can mark the SAME progress block done.
        let batchRunId: string | null = null
        // Hold the turn open until THIS batch's onComplete fires (see delegateBatches above), so the queue
        // serializes a mid-run message behind it instead of racing a concurrent turn. onComplete is
        // guaranteed on every exit path of delegate's background IIFE, so this promise always settles.
        let settleBatch: () => void = () => {}
        delegateBatches.push(new Promise<void>((res) => { settleBatch = res }))
        // Mark this session as having in-flight background delegates (cleared in onComplete) so the
        // composer shows a running/stop state while the fire-and-forget sub-agents keep working.
        bumpDelegateBusy(payload.workspacePath, payload.sessionId, +1)
        return runDelegate({
          workspacePath: payload.workspacePath, task: a.task, projects: a.projects, write: a.write, brief: a.brief,
          provider: payload.agent, model: payload.model, permissionMode: payload.permissionMode, sessionId: payload.sessionId,
          // Register each delegate sub-agent's session for cancellation, so the chat 停止 button kills it.
          onSession: (s) => chatQueue.registerActive(payload.workspacePath, payload.sessionId, () => s.cancel()),
          // 对话区实时进度块(fire-and-forget 后主代理这轮已结束,用户不开 IDs 面板也看得见后台子代理在跑)。
          // live-only:只广播、不 appendMessage(它是瞬态 widget,会话重载后消失;持久的汇总消息随后单独到达)。
          onBatchStart: (runId, agents) => {
            batchRunId = runId
            broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'delegate-start', id: `delegate-batch:${runId}`, batch: { runId, agents: agents.map(a => ({ ...a, status: 'run' as const })), done: false, task: a.task, brief: a.brief } })
          },
          onAgentState: (runId, agentId, status, output, activity) => {
            broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'delegate-progress', id: `delegate-batch:${runId}`, agentId, status, output, activity })
          },
          // 派发前权限门(runDelegate 仅在 codex + 写类 + 盾牌未到「完全」时才调用):codex 需完全权限才能让子代理
          // 的 forge_handoff/forge_ask 正常工作。弹一次卡片让用户【本次授权】(不改持久盾牌);选「仅当前权限」则用当前
          // 盾牌权限跑,产出靠 agent_message 兜底文本回传。返回 'full'/'default' 给 runDelegate 决定这次的 sandbox。
          askPermission: async ({ projects }) => {
            const where = projects.length ? `（项目：${projects.join('、')}）` : ''
            const q = `本次委派会修改文件并需回传结果${where}。codex 需要「完全」权限才能正常回传/交互，当前盾牌不是。是否【本次】授权完全权限？（仅本次运行，不改你输入框下方的权限盾牌）`
            const options = [
              { t: '授权本次', d: '本次运行给完全权限，forge 交接/提问正常工作' },
              { t: '仅当前权限', d: '沿用当前盾牌权限（工作区写），结果以文本回传' },
            ]
            const ans = await chatAsk(payload.workspacePath, payload.sessionId, q, options, '权限确认')
            return ans === '授权本次' ? 'full' : 'default'
          },
          // Bubble a delegate sub-agent's forge_ask to the user as a chat select/input card (same ReqCard
          // the workflow gate uses); the answer resolves the sub-agent's blocked forge_ask.
          // 交互中转(方案A · 连贯呈现 + 确定回传):委派子代理的 forge_ask 在主代理对话流里以交互卡片呈现
          // (ReqCard 已标注来源「【项目】子代理」),用户答后【确定性】回传子代理继续。额外在对话流前后各留一条
          // 锚点:提问时一条「需要你确认(见卡片)」、答后一条「已把回复转回子代理」——让这次委派交互连贯留痕、记入
          // 会话历史,主代理后续任何一轮都能在上下文看到(不再脱离主代理、静默发生)。
          ask: async (question, options, agentName) => {
            const who = agentName ?? '子代理'
            emitNote(payload.workspacePath, payload.sessionId, `🔗 委派子代理【${who}】需要你确认（见下方卡片）`)
            const answer = await chatAsk(payload.workspacePath, payload.sessionId, question, options, agentName)
            emitNote(payload.workspacePath, payload.sessionId, `↳ 已把你的回复（${answer ?? '已取消'}）转回委派子代理【${who}】继续`)
            return answer
          },
          // NOTE: per-tool-call progress is deliberately NOT surfaced into the chat. Emitting a note
          // per sub-agent Read/Bash (× N sub-agents) floods and permanently pollutes the conversation
          // history. Live sub-agent progress belongs in the inspector / IDs panel (which already shows
          // each delegate sub-agent as 运行中). The chat keeps only: the main agent's 「已派发」reply,
          // any forge_ask confirmation card, and the final onComplete summary. (onProgress left unset.)
          // fire-and-forget 的产出回流点:后台委派全部完成后,把子代理汇总作为一条新 AI 消息呈现回会话。主代理
          // 这一轮通常早已结束(它拿到「已派发」确认就回复了),这里独立于轮次直接 append+广播(同 emitNote 机制)。
          onComplete: (r) => {
            // Mark the live progress block finished (flips any lingering 'run' rows to done + collapses).
            if (batchRunId) broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'delegate-done', id: `delegate-batch:${batchRunId}` })
            const did = `dg-done-${Date.now()}`
            broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'assistant-start', id: did, model: '委派子代理汇总' })
            const dmsg: ChatMessage = { id: did, who: 'ai', text: r.text || '(子代理无产出)', model: '委派子代理汇总', provider: payload.agent, ts: new Date().toISOString().slice(11, 19) }
            appendMessage(payload.workspacePath, payload.sessionId, dmsg)
            broadcast(CH.chatEvent, { workspacePath: payload.workspacePath, sessionId: payload.sessionId, type: 'done', message: dmsg })
            // Background delegates for this batch are done → clear the composer's running/stop state.
            bumpDelegateBusy(payload.workspacePath, payload.sessionId, -1)
            settleBatch()   // release the turn's wait so the next queued message can run
          },
        })
      },
    }).catch(() => null)
    // Pure chat (P5 Task 1): the chat agent gets NO forge overrides — no FORGE_SOCKET/FORGE_TOOLS/
    // FORGE_WORKFLOWS — so it has no forge MCP tools (forge_propose_plan/forge_delegate) for ANY
    // provider, and forgeChatDirective(env) (gated on env.FORGE_TOOLS containing forge_propose_plan)
    // returns '' automatically. Workflows only launch via the explicit run2 "工作流运行" launcher now.
    const env = buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy), timezone: providerTimezone(payload.agent) })
    /**
     * ★★PATH shim + 授权中枢 —— 把授权收回 Forge 里的**通用**那一层。
     *
     *  claude 有 can_use_tool、codex(app-server)有 requestApproval、gemini/qwen 有 hook,
     *  但 **qoder / cursor / opencode / copilot 三样都没有**,只支持「全放行」。用户原话:
     *  「qoder等都得支持上啊,这个很重要,要授权,你不弹,用户不知道,provider 也不知道有没有执行完」。
     *  这一层不需要 CLI 配合任何东西,只需要它会去 PATH 上找命令。
     *
     * ★★只给**不逐操作弹门**的 provider 装:claude 已经每步都问了,再套一层就是同一件事问两遍。
     * ★中枢用的是**同一道门**(toolConfirm),所以完全访问自动放行、🛡 标记、运行中改档全部免费继承。
     * ★作用域只有这一轮:目录建在 runDir 下、只出现在我们给的这份 env 里,进程一退就清掉。
     *  用户自己开终端跑 claude 完全不受影响 —— 这是和「往 ~/.claude/settings.json 插 hook」最大的区别。
     */
    let authBroker: Awaited<ReturnType<typeof startAuthBroker>> | null = null
    let turnConfirm: ((req: ConfirmReq) => Promise<ConfirmDecision>) | null = null
    if (providerUsesCommandShim(payload.agent) && process.platform !== 'win32') {
      try {
        // ★★socket 路径不能自己拼:darwin 的 sun_path 只有 104 字节,而且 bind() 是**截断**不是报错 ——
        //  工作区深一点就会拿到一个谁也连不上的 socket。bridgeAddress 早就把这条规矩解决过一遍
        //  (超长就落到 tmpdir),这里直接复用,不再造第二套。
        const sockPath = authSocketAddress(store.runDir, payload.sessionId).socketPath
        authBroker = await startAuthBroker(sockPath, {
          // ★优先走这一轮包装过的门(sendTurn 开跑后才有):它能把「已自动放行」挂到正在跑的工具卡上。
          confirm: async (r) => confirmAllowed(await (turnConfirm ?? toolConfirm)({ title: r.title, where: r.where })),
        })
        const shimDir = writeShimDir({
          runDir: store.runDir, socketPath: sockPath, sessionId: payload.sessionId,
          nodePath: process.execPath, shimJs: mainEntryPath(__dirname, 'agentShim.js'),
        })
        const prevZdotdir = env.ZDOTDIR
        env.PATH = shimmedPath(shimDir, env.PATH)
        // ★★光改 PATH 不够:登录 shell(`zsh -lc`,codex 实测在用)会被 path_helper 重排,
        //  把我们的目录挤到第 13 位。ZDOTDIR 让我们的 rc 在那之后再顶回第一位。见 commandShim.ts。
        Object.assign(env, shimEnv(store.runDir, shimDir, prevZdotdir))
      } catch (e) {
        // ★装不上就**不装**,照常跑 —— 这一层是加固,不该成为「聊天起不来」的新理由。
        logError('auth-broker', '装不上 PATH shim,本轮不拦截', String((e as Error)?.message ?? e))
        authBroker = null
      }
    }
    sealedWorkspaces.delete(payload.workspacePath)   // 又有人在这里发消息了(比如移除后重新添加)
    const discardTurn = () => sealedWorkspaces.has(payload.workspacePath) || !getSession(payload.workspacePath, payload.sessionId)
    // 插话能力跟着这一轮的句柄走:provider 支持(claude 常驻进程)才有,没有就不显示插话。
    // codex app-server 的句柄带 watchInterjectable:拿到 turnId 才亮、这一轮收尾就熄(见 AgentSession)。
    const onSessionStart = (session: AgentSession) => {
      const fn = session.interject ? (t: string, a?: Attachment[], v?: string) => session.interject!(t, a, v) : undefined
      chatQueue.registerActive(payload.workspacePath, payload.sessionId, () => session.cancel(), session.watchInterjectable ? undefined : fn)
      if (fn) session.watchInterjectable?.((ready) => chatQueue.setInterject(payload.workspacePath, payload.sessionId, ready ? fn : null))
    }
    // ★这一轮结束后进程还留着跑后台任务:任务数给输入框那个停止,CLI 自己起的下一轮走同一条泳道、开一条新回复。
    const background: ChatBackgroundHooks = {
      onRunning: (n, stop) => chatQueue.setBackground(payload.workspacePath, payload.sessionId, n, stop),
      onConfirm: (req) => toolConfirm({ ...req, background: true }),
      onExit: () => {
        drainChatGates(payload.workspacePath, { sessionId: payload.sessionId, type: 'confirm', scope: 'background' })
        // claude 的写者是这个(可能留驻很久的)进程:它退出了才算我方安静下来(result 之后 CLI 还会再写)。
        if (payload.agent === 'claude') void recordOwnEnd(payload.workspacePath, payload.sessionId, payload.agent)
      },
      openTurn: (attach, isCurrent) => {
        // 会话已经删了:回复没地方放,后台活也没人要了。
        if (!getSession(payload.workspacePath, payload.sessionId)) { chatQueue.stopBackground(payload.workspacePath, payload.sessionId); return }
        // ★CLI 自己那一轮卡在门上时(主代理或它的前台子代理),用户排着的消息就发不出去:用户已经往下说了,这道门直接拒。
        const adoptedConfirm = (req: Parameters<typeof toolConfirm>[0]) =>
          chatQueue.hasQueued(payload.workspacePath, payload.sessionId) ? Promise.resolve<ConfirmDecision>('deny') : toolConfirm(req)
        chatQueue.adoptTurn(payload.workspacePath, payload.sessionId, payload.agent, async () => {
          if (!isCurrent()) return   // 排队期间已经被用户消息接走了:什么都不开,不占泳道
          // ★电脑操作的五个 FORGE_* 不带过去:被收养的这一轮不在任何本机轮次里,本来也调不动(no_turn)
          const endOwn = beginOwnTurn(payload.workspacePath, payload.sessionId, payload.agent)
          await sendTurn({ ...payload, text: '', attachments: [] }, { provider, env: withoutCuEnv(env), emit: chatEmit, confirm: adoptedConfirm, onSessionStart, background, adopt: attach, discard: discardTurn })
            .finally(() => { endOwn(); drainChatGates(payload.workspacePath, { sessionId: payload.sessionId, type: 'confirm', scope: 'turn' }) })
        })
      },
    }
    // 轮次登记 + 只给本机轮次注入 FORGE_*(V12)。endTurn 在 finally 的第一行。
    const endCuTurn = cuBeginTurn(cu, cuKey, {
      origin: payload.origin, agent: payload.agent, armed: cuPre.armed, env, mcpEntry,
      note: (t) => emitNote(payload.workspacePath, payload.sessionId, t),
    })
    // 会话互通:这一轮在途期间我们就是这个外部会话的写者(一轮结束后留驻的进程不算,见 sessionLink/ownTurns)。
    // codex:先记下外部记录此刻的末尾 —— 从这里到收尾写进来的全是我们的(R3,binding.ts markOwnStart)。
    // 紧挨着 try:记下之后每条路都要经过下面 finally 的 recordOwnEnd / dropOwnStart。
    if (payload.agent === 'codex') await markOwnStart(payload.workspacePath, payload.sessionId, payload.agent).catch(() => {})
    const endOwnTurn = beginOwnTurn(payload.workspacePath, payload.sessionId, payload.agent)
    // codex 在这一轮里报「已有写者」:同一条「没发出」的路(sendTurn 已撤回用户消息、发了 busy_elsewhere)。
    let busyElsewhere: string | undefined
    try {
      const msg = await sendTurn(turnPayload, {
        provider,
        env,
        emit: chatEmit,
        confirm: toolConfirm,
        onSessionStart,
        background,
        discard: () => sealedWorkspaces.has(payload.workspacePath),
        // ★★ACP 握手没成、要回落到 run()(没门、全放行)的那一刻,补上面那道「完全访问」授权 —— 首轮
        //  ACP 状态未知时按「有门」放过了预授权门,不补的话老版本 CLI 会不经同意就以完全访问跑。
        beforeFallback: ensureFullAccess,
        onBusyElsewhere: (app) => { busyElsewhere = app },
        exposeConfirm: (c) => { turnConfirm = c },
      })
      if (busyElsewhere) return { busyElsewhere }
      // 额度用完:记下这个会话(侧栏画标记),开了「额度恢复后自动继续」就按重置时间排一轮「继续」。
      if (msg.limit) limitTracker.hit(payload, msg.limit.resetsAt)
      else limitTracker.clear(payload.workspacePath, payload.sessionId)
      // Chat NEVER triggers a workflow (this was the user's #1 complaint — "聊着聊着突然启动工作流").
      // forge_propose_plan's bridge callback above is neutered (redirect note + approved:false); the
      // legacy proposeRun gate has been removed entirely — the only workflow entry point now is the run2
      // launcher ("工作流运行" mode).
      return msg
    }
    finally {
      endCuTurn()
      endOwnTurn()
      // codex exec 进程退出 / app-server turn 完成、qoder 进程退出,都在 sendTurn 收尾之前:此刻外部记录就是我方留下的样子。
      // ★等它记完(只是读一段本地文件):排在后面的那条马上就要做发送前的占用检查,没记下 ownEnd 它会把我们自己
      //  刚停下的那轮(停止时末尾不是结束标记)当成「App 正在用」。
      // claude 不在这里记:写者是那个进程,退出(onExit)才算安静。停止时进程是异步退出的 —— 若排着的下一条在它退出前
      // 就做了检查,可能短暂看到 busy(15 s 内);退出后 recordOwnEnd 和补齐同一把锁,之后的检查都看得到新的 ownEnd。
      if (payload.agent !== 'claude') {
        if (busyElsewhere) dropOwnStart(payload.workspacePath, payload.sessionId, payload.agent)
        else await recordOwnEnd(payload.workspacePath, payload.sessionId, payload.agent).catch(() => {})
      }
      await authBroker?.close().catch(() => { /* 已经没了 */ })
      // The turn is over. If it ended while a CLI permission gate (confirm) was still open — CLI/turn
      // timeout, error, or the user moved on — drain THIS turn's confirm gates so the pet's 需确认
      // indicator (and the main-window card) don't stay stuck forever awaiting a confirm-resolved that
      // would never come. Scoped to confirm + this session so background delegate asks (which outlive
      // the turn) are untouched. 后台子代理升的门同样比这一轮活得久,也不动(scope)。
      drainChatGates(payload.workspacePath, { sessionId: payload.sessionId, type: 'confirm', scope: 'turn' })
      await bridge?.close().catch(() => {})
      // Fire-and-forget delegates outlive the main turn on their OWN bridge (the close above is the chat
      // bridge, unrelated). Keep the turn — and thus ChatQueue.busy for this workspace — alive until every
      // batch dispatched this turn completes, so a message sent mid-run QUEUES behind it instead of
      // starting a concurrent turn. In finally so it also holds when the turn ended by error/cancel after
      // dispatching. allSettled + delegate's guaranteed onComplete means this resolves, never hangs.
      if (delegateBatches.length) await Promise.allSettled(delegateBatches)
    }
  }
  const chatQueue = new ChatQueue(runTurn, broadcast)
  // 归档 / 删除 / 移除:在途的一轮和后台进程都要停,而它们是异步退出的,收尾那一下不能再往里写。
  // 会话删除 / 关闭、工作区归档 / 删除 / 移除:档回到关、令牌作废、门按拒绝收掉(service.forget)。
  //  动作记录只在**删除**时一起删(removeLog);归档 / 移除还能恢复,记录留着。
  const forgetComputerUse = (wsPath: string, sessionId: string | undefined, removeLog: boolean) => {
    const cu = caps.computerUse?.()
    if (!cu) return
    const keys = sessionId
      ? [{ workspacePath: wsPath, sessionId }]
      : cu.service.sessions().filter((s) => s.workspacePath === wsPath).map((s) => ({ workspacePath: wsPath, sessionId: s.sessionId }))
    for (const key of keys) cu.service.forget(key)
    if (!removeLog) return
    const ids = new Set([...keys.map((k) => k.sessionId), ...(sessionId ? [] : readSessions(wsPath).sessions.map((s) => s.id))])
    for (const id of ids) void cu.log.remove({ workspacePath: wsPath, sessionId: id }).catch(() => { /* 记录本来就没有 */ })
  }
  const stopWorkspaceChats = (path: string, opts: { removeCuLog?: boolean } = {}) => {
    sealedWorkspaces.add(path)
    chatQueue.clear(path); chatQueue.stop(path)
    drainChatGates(path)
    forgetComputerUse(path, undefined, opts.removeCuLog === true)
  }
  on(CH.chatSend, (_e, payload: ChatSendPayload, source?: string) => {
    if (isArchivedWorkspace(payload.workspacePath)) throw new Error('工作区已归档，恢复后才能继续。')
    // ★共商进行中(running / finalizing)这个会话不收普通对话:界面会把输入转成插话,这里兜住老客户端和竞态,
    //  免得普通回合和共商在同一个会话里交错。暂停的不占(R9)
    if (councils.hasLive(payload.workspacePath, payload.sessionId)) throw new Error('busy')
    /**
     * 这一轮是从哪台设备发的。
     *
     * ★★**由这里填,不读 payload 里客户端自报的那个**:自报等于任何一个连上来的客户端
     *  都能把自己写成别人,而这条标记的全部价值就是「可信地说清是谁发的」。
     * ★本机窗口(`id === 'local'`)**不填** —— 没有标记就是「在这台机器上敲的」。
     *  常见情况下一个字节都不多存,界面上也一个像素都不多画。
     */
    const via = _e?.client && _e.client.id !== 'local' ? _e.client.label : undefined
    // 快速档是会话级的:载荷没带(手机 / 远程客户端不认识这个开关)就按落盘的会话补上。
    const fast = payload.fast ?? getSession(payload.workspacePath, payload.sessionId)?.fast
    // ★★发起方由这里盖章,覆盖客户端自报的值:电脑操作只对 'local' 的轮次开放(spec §5.2)。
    //  远程连接判在宠物之前 —— 远程客户端自称「宠物」也还是远程。
    const fromRemote = !!(_e?.client && _e.client.id !== 'local')
    const origin: ChatSendPayload['origin'] = fromRemote ? 'remote' : source === '宠物' ? 'pet' : 'local'
    chatQueue.enqueue({ ...payload, via, fast, origin }, source ?? '你')
    // CLI 自己那一轮正卡在主代理的门上:拒掉,那一轮收尾了这条消息才轮得到。后台子代理的门不动。
    if (chatQueue.runningAdopted(payload.workspacePath, payload.sessionId)) drainChatGates(payload.workspacePath, { sessionId: payload.sessionId, type: 'confirm', scope: 'turn' })
  })
  on(CH.chatQueueState, (_e, a: { workspacePath: string }) => chatQueue.snapshot(a.workspacePath))
  // 电脑操作十一条(全部 CLIENT_ONLY,handler 里再查一道本机,见 computerUse/ipc.ts)
  for (const [ch, fn] of Object.entries(computerUseHandlers({
    cu: () => caps.computerUse?.(),
    markRequested: (kind) => {
      const cur = readSettings()
      const cus = cur.computerUse
      writeSettings({ ...cur, computerUse: { ...cus, requested: { ...cus?.requested, [kind]: true } } } as Settings)
      const next = readSettings(); broadcast(CH.settingsChanged, next); onSettings?.(next)
    },
  }))) on(ch, fn)
  // 还挂着的确认/提问门快照。聊天视图每次挂载都拉一次,把主进程仍在阻塞等待的门重建成卡片。
  // 不做任何清理:这里只是【读】,门的生命周期仍由回答 / drainChatGates 负责。
  on(CH.chatGateState, (_e, a: { workspacePath: string }): ChatGateSnapshot => {
    // chatGateOwner 就是「还挂着的门」的单一事实源:每条解析路径(chatResolve / resolveChatGateById /
    // drainChatGates)都把 owner 和 resolver 一起删,而 drain 还会在没有 resolver 时也删 owner ——
    // 所以 owner 恒是更严格的那一边,不需要再拿 chatConfirms/chatAsks 复核一遍。
    // (原先写了这么一道复核,变异测试证明它永远为真、删掉全绿 = 不可达的防御分支,已去掉。)
    const snap: ChatGateSnapshot = { confirms: [], asks: [] }
    for (const [id, m] of chatGateOwner) {
      if (m.ws !== a.workspacePath) continue
      if (m.type === 'confirm') snap.confirms.push({ id, sessionId: m.sessionId, title: m.title, where: m.where, questions: m.questions, ts: m.ts })
      else snap.asks.push({ id, sessionId: m.sessionId, title: m.title, options: m.options, agentName: m.agentName, ts: m.ts })
    }
    return snap
  })
  // 跨设备未读:某个客户端打开了一条会话 → 告诉所有别的客户端「这条被看过了」。
  // ★纯转发,不留状态:这条 channel 存在的全部理由就是「手机上读了,电脑上那颗圆点也该灭」。
  //  空 workspacePath / sessionId 直接丢掉 —— 切主机那一瞬客户端的 viewing 就是两个空串,
  //  广播出去每台设备都会拿空 key 去 clearUnread,虽然无害但是一条纯噪音。
  on(CH.chatMarkSeen, (_e, a: { workspacePath: string; sessionId: string }) => {
    if (!a?.workspacePath || !a?.sessionId) return
    broadcast(CH.chatSeen, { workspacePath: a.workspacePath, sessionId: a.sessionId })
  })
  on(CH.chatCancelQueued, (_e, a: { workspacePath: string; id: string }) => chatQueue.cancel(a.workspacePath, a.id))
  // ★只接本机窗口(同电脑操作那几条的判定:client.id === 'local',没有 client 也拒)。
  on(CH.chatInterject, async (_e, a: { workspacePath: string; sessionId: string; queuedId: string }): Promise<ChatInterjectResult> => {
    if (_e?.client?.id !== 'local') return { ok: false, code: 'not_local' }
    if (!a || typeof a.workspacePath !== 'string' || typeof a.sessionId !== 'string' || typeof a.queuedId !== 'string') return { ok: false, code: 'gone' }
    return chatQueue.interject(a.workspacePath, a.sessionId, a.queuedId)
  })
  on(CH.chatClearQueue, (_e, a: { workspacePath: string }) => chatQueue.clear(a.workspacePath))
  // 会话互通阻断条上的「重试」:被拦下的那条重新发(发车前照样再查一次占用)。
  on(CH.chatRetryBlocked, (_e, a: { workspacePath: string; sessionId: string }) => {
    if (!a || typeof a.workspacePath !== 'string' || typeof a.sessionId !== 'string') return
    chatQueue.retry(a.workspacePath, a.sessionId)
  })
  // 「停止」只停当前【会话】的轮次 + 它派发的后台 delegate 子代理 + 它挂起的门(confirm/ask),不动同工作区里
  // 并发跑着的另一个会话(fire-and-forget 的子代理已脱离 chatQueue 的 activeCancel,必须靠 delegate 自己的跨轮
  // 取消表才杀得掉,否则会留成孤儿)。省略 sessionId(如宠物的工作区级停止)仍是「取消这个工作区的全部」。
  on(CH.chatStop, (_e, a: { workspacePath: string; sessionId?: string }) => {
    // Normalize once so all three stop ops treat "no session" identically — an empty-string sessionId
    // (should never reach here, real ids are non-empty) would otherwise be "defined" to stop()/delegates
    // but falsy to drainChatGates, diverging their scope.
    const sid = a.sessionId || undefined
    chatQueue.stop(a.workspacePath, sid); cancelWorkspaceDelegates(a.workspacePath, sid)
    drainChatGates(a.workspacePath, sid ? { sessionId: sid } : {})
  })

  // ---- AI 共商(§7.2 #2/#8/#9)----
  // ★不走 ChatQueue:引擎自己调度席位;发言流复用 chatEmit,进度另走 council:state。
  const councils = new CouncilRegistry((id, ws, sid, cfg, restored) => new CouncilEngine(id, ws, sid, cfg, {
    // ★时区按席位的 provider 现取(和聊天轮次一样),所以 env 在每次发言时重建;seatDeps.env 只是兜底
    runSeat: (cid, seat, prompt, deps, cb, attachments) =>
      runSeat(cid, seat, prompt, { ...deps, env: buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy), timezone: providerTimezone(seat.provider) }) }, cb, attachments),
    seatDeps: { providers, env: buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }) },
    seatResumed: (seatId) => readChatSession(ws, sid, seatResumeKey(id, seatId)) !== undefined,
    append: appendMessage,
    readMessages,
    emitChat: chatEmit,
    emitState: (st) => broadcast(CH.councilState, st),
    materialsText: (c) => collectMaterials(c.materials),
    writeFile: (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) },
    persist: (p) => saveCouncil(p.state.workspacePath, p),
    now: Date.now,
  }, restored))
  activeCouncils = councils
  // 每个工作区第一次 list / start 时才把落盘的共商装回内存(进行中的转为已暂停)
  const restoredCouncilWs = new Set<string>()
  const ensureCouncilsRestored = (ws: string) => {
    if (restoredCouncilWs.has(ws)) return
    restoredCouncilWs.add(ws)
    councils.restore(ws)
  }
  const councilOf = (id: string) => {
    const e = councils.get(id)
    if (!e) throw new Error('council-not-found')
    return e
  }
  /** 席位 / 领导者的 CLI 本机装了(和 agents:detect 同一份检测缓存);是不是共商可用的 CLI 由 validateCouncilConfig 管。 */
  const assertCouncilSeatsInstalled = async (seats: CouncilSeat[]) => {
    const list = await cachedDetectProviders(providers, buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }), { trustPersisted: true })
    const installed = new Set(list.filter(p => p.installed).map(p => p.id))
    if (seats.some(s => !installed.has(s.provider))) throw new Error('provider-not-installed')
  }
  on(CH.councilStart, async (_e, a: { workspacePath: string; sessionId: string; config: CouncilConfig }) => {
    if (isArchivedWorkspace(a.workspacePath)) throw new Error('工作区已归档，恢复后才能继续。')
    const invalid = validateCouncilConfig(a.config)
    if (invalid) throw new Error(invalid)
    await assertCouncilSeatsInstalled([...a.config.seats, a.config.leader])
    const projectCwd = a.config.materials?.projectCwd
    if (projectCwd !== undefined && !listCouncilProjects(a.workspacePath).some(p => p.cwd === projectCwd)) throw new Error('project-invalid')
    // ★开始前先把材料取一遍:区间写错 / 引用不存在 / 仓库还没有提交(git diff HEAD 失败)都在这里同步拒绝,
    //  而不是让共商一开场就暂停。引擎开跑后会再取一次(材料不落盘),那次失败由引擎暂停兜底
    try {
      await collectMaterials(a.config.materials)
    } catch (e) {
      logError('council', 'council materials could not be collected', e instanceof Error ? e.message : String(e))
      throw new Error('materials-invalid')
    }
    // ★普通对话的回合还在跑 / 排队:共商不能和它同时用这个会话(§7.2 #9)
    if (chatQueue.sessionBusy(a.workspacePath, a.sessionId)) throw new Error('busy')
    // R13:工作流在跑 / 排队时也不开(和界面上的 runQueued 同口径:工作区级;排队的 run 只在有 run 在跑时存在)
    if (run2Manager.isActive(a.workspacePath)) throw new Error('busy')
    ensureCouncilsRestored(a.workspacePath)
    // registry.start 不等共商结束,只回 id;同会话已有进行中的会抛 'busy'
    const id = councils.start(a.workspacePath, a.sessionId, a.config)
    saveLastConfig(a.workspacePath, a.config)
    return id
  })
  on(CH.councilPause, (_e, a: { councilId: string }) => { councilOf(a.councilId).pause() })
  on(CH.councilResume, async (_e, a: { councilId: string; newLeader?: CouncilSeat }) => {
    const engine = councilOf(a.councilId)
    const { workspacePath, sessionId, config } = engine.state
    if (a.newLeader) {
      const invalid = validateCouncilConfig({ ...config, leader: a.newLeader })
      if (invalid) throw new Error(invalid)
      await assertCouncilSeatsInstalled([a.newLeader])
    }
    // ★同一会话同一时间只能有一场在跑(R9);继续 = 重新占用会话,和开始一样也要等普通对话空下来
    if (councils.hasLive(workspacePath, sessionId, a.councilId) || chatQueue.sessionBusy(workspacePath, sessionId)) throw new Error('busy')
    // 不等:resume 会一直跑到下一次暂停 / 结束
    void engine.resume(a.newLeader)
  })
  on(CH.councilStop, (_e, a: { councilId: string; mode: 'finalize' | 'abort' }) => {
    const engine = councilOf(a.councilId)
    const { workspacePath, sessionId, status } = engine.state
    // ★暂停中点「结束并出结果」= 领导者重新开跑,和继续一样要占会话(R9);abort 不跑任何东西,不拦
    if (a.mode === 'finalize' && status === 'paused'
      && (councils.hasLive(workspacePath, sessionId, a.councilId) || chatQueue.sessionBusy(workspacePath, sessionId))) throw new Error('busy')
    engine.stop(a.mode)
  })
  // ★单独一条而不是给 council:stop 加参数:老 daemon 收到不认识的方法会报错,给 council:stop 带 seatId 却会被当成「结束整场」
  on(CH.councilStopSeat, (_e, a: { councilId: string; seatId: string }) => {
    const engine = councilOf(a.councilId)
    const { seats, leader } = engine.state.config
    if (![...seats, leader].some(s => s.id === a.seatId)) throw new Error('target-invalid')
    // 席位恰好已经说完 / 这场已经结束是正常竞态,不报错
    engine.stopSeat(a.seatId)
  })
  on(CH.councilInterject, (_e, a: { councilId: string; text: string }) => {
    // via 同 chat:send:由这里按连接填,不信客户端自报;本机不填
    const via = _e?.client && _e.client.id !== 'local' ? _e.client.label : undefined
    councilOf(a.councilId).interject(a.text, via)
  })
  on(CH.councilFollowup, (_e, a: { councilId: string; question: string; target: 'all' | string }) => {
    const engine = councilOf(a.councilId)
    // ★前置检查同步拒绝(未结束 / 正在答上一问 / 目标无效),界面据此弹提示
    const err = engine.followupError(a.target)
    if (err) throw new Error(err)
    // 不等:各席位依次回答可能要好几分钟,结果走 chat:event
    engine.followup(a.question, a.target).catch((err) =>
      logError('council', `council ${a.councilId} followup failed`, err instanceof Error ? (err.stack ?? err.message) : String(err)))
  })
  on(CH.councilChoose, (_e, a: { councilId: string; candidate: string }) => { councilOf(a.councilId).choose(a.candidate) })
  on(CH.councilList, (_e, a: { workspacePath: string; sessionId: string }) => {
    ensureCouncilsRestored(a.workspacePath)
    return councils.listForSession(a.workspacePath, a.sessionId)
  })
  on(CH.councilLastConfig, (_e, a: { workspacePath: string }) => loadLastConfig(a.workspacePath))
  on(CH.councilProjects, (_e, a: { workspacePath: string }) => listCouncilProjects(a.workspacePath))
  // 给每个会话附加派生的 lastMessageAt(消息文件 mtime),供侧栏会话列表显示「最后对话时间」而非首次开始时间。
  // 不写回 sessions.json(保持存储干净;每次读时按文件重新派生)。
  //
  // ★ 必须在**每一个**会话出口上都补,不能只补 session:list:侧栏的列表还会被 sessions:changed 广播、以及
  // sessionNew/Switch/Close/Rename 的返回值**整个替换**(见 useSessions / useSessionsMulti,它们都是直接
  // setState(payload))。漏掉任一出口,那条路径送出去的会话就没有 lastMessageAt,侧栏回落 createdAt ——
  // 而切会话是高频操作,于是几乎总是显示创建时间。所以统一走下面这两个出口函数,不要再手写裸 broadcast。
  const sessionsOut = (wsPath: string, file: SessionsFile): SessionsFile => withLastMessageAt(wsPath, file)
  const broadcastSessions = (wsPath: string, file: SessionsFile): void => {
    broadcast(CH.sessionsChanged, { workspacePath: wsPath, file: sessionsOut(wsPath, file) })
  }
  on(CH.sessionList, (_e, wsPath: string) => sessionsOut(wsPath, readSessions(wsPath)))
  on(CH.sessionNew, (_e, wsPath: string) => {
    if (isArchivedWorkspace(wsPath)) throw new Error('工作区已归档，恢复后才能继续。')
    const file = newSession(wsPath)
    broadcastSessions(wsPath, file)
    return sessionsOut(wsPath, file)
  })
  on(CH.sessionSwitch, (_e, a: { workspacePath: string; sessionId: string }) => {
    const file = switchSession(a.workspacePath, a.sessionId)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  on(CH.sessionClose, (_e, a: { workspacePath: string; sessionId: string }) => {
    const file = closeSession(a.workspacePath, a.sessionId)
    // 关掉 = 从列表里删掉,回不来:它留在后台的进程和挂着的门一起收掉(切走不算,切走它照常跑,回复照常落盘)。
    if (!file.sessions.some(s => s.id === a.sessionId)) {
      chatQueue.stopBackground(a.workspacePath, a.sessionId)
      drainChatGates(a.workspacePath, { sessionId: a.sessionId })
      forgetComputerUse(a.workspacePath, a.sessionId, true)   // 档、令牌、门一起作废;会话没了,动作记录也删
    }
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  // 「在 <App> 中继续」(只接本机窗口):松手(claude 收掉留驻进程 / codex 等 app-server 退出)→ open -a → 复制会话 id。
  //  ★排队的消息不动 —— 用户回来再发时照样过发送前的占用检查。
  const handoffDeps = (): AppHandoffDeps => ({
    ...defaultHandoffDeps(),
    copy: caps.copyText,
    stopClaude: (cwd, id) => providers.claude?.stopChat?.(cwd, id) ?? Promise.resolve(),
    codexReaped: codexThreadReaped,
  })
  const okArgs = (a: any): boolean => !!a && typeof a.workspacePath === 'string' && typeof a.sessionId === 'string'
  on(CH.sessionHandoffTargets, (_e, a: { workspacePath: string; sessionId: string }) => {
    if (_e?.client?.id !== 'local' || !okArgs(a)) return []
    return handoffTargets(a.workspacePath, a.sessionId, handoffDeps())
  })
  on(CH.sessionHandoff, async (_e, a: { workspacePath: string; sessionId: string; agent: string }) => {
    if (_e?.client?.id !== 'local') return { ok: false, code: 'not_local' }
    if (!okArgs(a) || typeof a.agent !== 'string') return { ok: false, code: 'unavailable' }
    return handOff(a.workspacePath, a.sessionId, a.agent, handoffDeps())
  })
  on(CH.sessionRename, (_e, a: { workspacePath: string; sessionId: string; title: string }) => {
    const file = renameSession(a.workspacePath, a.sessionId, a.title)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  on(CH.sessionSetPermission, (_e, a: { workspacePath: string; sessionId: string; mode: import('@shared/permissions').PermissionMode }) => {
    return sessionsOut(a.workspacePath, applyPermission(a.workspacePath, a.sessionId, a.mode, _e?.client?.label ?? '本机'))
  })
  // 浏览器开关只是落盘的会话级设置,不像权限档那样要排空挂起的门或提示「运行中改档」—— 照 sessionSetModel
  // 的样子走标准的 落盘 + 广播 + sessionsOut 出口即可,不需要 applyPermission 那条特殊路径。
  on(CH.sessionSetBrowserUse, (_e, a: { workspacePath: string; sessionId: string; mode: import('@shared/types').ChatSession['browserUse'] }) => {
    const file = setSessionBrowserUse(a.workspacePath, a.sessionId, a.mode)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  // codex 快速档:同浏览器开关,只是落盘的会话级设置 —— 落盘 + 广播 + sessionsOut。
  on(CH.sessionSetFast, (_e, a: { workspacePath: string; sessionId: string; fast: boolean }) => {
    const file = setSessionFast(a.workspacePath, a.sessionId, a.fast === true)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  on(CH.sessionSetEffort, (_e, a: { workspacePath: string; sessionId: string; effort: string | null }) => {
    const file = setSessionEffort(a.workspacePath, a.sessionId, isEffort(a.effort) ? a.effort : undefined)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  on(CH.sessionSetModel, (_e, a: { workspacePath: string; sessionId: string; agentId: string; modelId: string }) => {
    const file = setSessionModel(a.workspacePath, a.sessionId, a.agentId, a.modelId)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  // 对话式工作流(2026-07-30):enter=把选定工作流配置固化成 session 上的 WorkflowSessionState(停在阶段0,
  // 不自动跑);advance=推进到下一阶段(跨进扇出阶段时用 run2 的 launchRun 启动执行尾段 run,记下 runId);
  // exit=清除工作流状态、退回普通会话。全部复用 P1 已打通的 buildLaunchPlan/权限透传。
  // 图3修复:进入一个"对话阶段"时自动起手一轮 —— 让该阶段的 provider 按本阶段(内置/自定义)prompt 跑一次,
  // 产出交付物(如技术方案)并**在回复里完整展示**供用户审阅,而不是要用户先自己开口它才动、也不是只写进文件
  // 用户看不到。kick 文案显式要求"回复里展示",压过内置 prompt 里"放进 artifact 别只写回复"的下游导向。
  const kickConversationalStage = (workspacePath: string, sessionId: string, ws: WorkflowSessionState) => {
    if (ws.phase !== 'chatting') return
    const stage = ws.stages[ws.currentIndex]
    if (!stage || !stage.provider) return
    // 把选定项目列表告诉对话阶段的 agent —— 尤其技术方案阶段要据此产出「各项目任务分工」(见 STAGE_PROMPTS.design)。
    const projNote = ws.projects.length
      ? `\n\n本工作流涉及以下项目/仓库:${ws.projects.map((p) => p.name).join('、')}。若本步产出技术方案,请据此为每个项目单列任务分工。`
      : ''
    chatQueue.enqueue({
      workspacePath, sessionId,
      agent: stage.provider,
      agentLabel: providers[stage.provider]?.displayName ?? stage.provider,
      model: stage.model,
      text: `请开始「${stage.name}」这一步:按本阶段要求完成工作,并在你的回复里**完整展示**交付物(如方案/清单)供我审阅;如涉及落盘也可同时写成文件。完成后我会审阅、必要时追问,然后我再点「下一步」进入下一阶段。${projNote}`,
      attachments: [],
      permissionMode: stage.permissionMode ?? 'auto',
      // ★浏览器开关是**会话级**的(不像权限档那样每个阶段自己带一份),所以这里照其它按会话读的
      //  设置那样从落盘的会话里取。漏掉它这一轮就跑 `--no-chrome`:对话阶段的输入框上明明写着
      //  「每次询问」,可阶段起手那一轮 agent 却说它打不开页面,用户随后自己敲的那句又可以 ——
      //  同一个会话里能力时有时无,这比干脆没有更难理解。
      browserUse: getSession(workspacePath, sessionId)?.browserUse,
      // 快速档同理是会话级的(codex.ts 会再按模型有没有快速档兜一层)。
      fast: getSession(workspacePath, sessionId)?.fast,
      effort: getSession(workspacePath, sessionId)?.effort,
      origin: 'workflow',
    }, '工作流')
  }
  on(CH.workflowEnter, (_e, p: LaunchStartConfig) => {
    if (!p.sessionId) throw new Error('workflow:enter 缺少 sessionId')
    // 什么都没说就不许启动 —— 否则阶段 agent 只拿到一串项目名,会自己猜一个需求出来跑一堆东西。
    // 这道必须在主进程:「⚡自动」那条路不经过启动门的按钮。
    if (!hasRequirement(p)) throw new Error('还不知道这次要做什么:先说一句需求(或在启动卡的补充说明里写一句)再启动工作流。')
    const ws = readWorkspace(p.workspacePath)
    if (!ws) throw new Error(`工作区不存在: ${p.workspacePath}`)
    const plan = buildLaunchPlan(p, ws, readWorkflows().workflows, readCustomStages().stages)
    const projects = buildLaunchProjects(p, ws)
    const wf = ws.workflows.find((w) => w.id === p.workflowId)
    const session = buildWorkflowSession({
      flowId: p.workflowId,
      flowName: workflowDisplayName(wf?.name ?? p.workflowId),
      plan,
      projects: projects.map((pr) => ({ name: pr.name, provider: pr.provider ?? '', model: pr.model ?? '', permissionMode: pr.permissionMode })),
      supplement: p.supplement,
      seed: p.seed,
    })
    // 会话自动命名:工作流用 seed(用户的原始需求)命名这个会话(仍是 '新会话' 才改;导入会话有真实标题不受
    // 影响)。在 setSessionWorkflow 之前做,避免被它的写入覆盖;kick 的 "请开始「…」" 消息因此不会再命名它。
    if (p.seed?.trim()) autoNameIfDefault(p.workspacePath, p.sessionId, p.seed)
    // ④ 对话兜底契约:这条流程里没有任何产出文档的阶段(用户把「技术方案设计」去掉、聊完直接开发)时,
    // 执行 lane 将拿不到任何上下文——它是全新的 CLI 会话,只读 forge-docs/*.md。把这次对话原文落一份
    // 进去,让它照走「读整份文档」那条既有的路。有方案阶段时不写:那份产出才是契约。
    if (needsConversationDoc(plan.stages)) {
      const md = buildConversationDoc(modelVisibleHistory(p.workspacePath, p.sessionId))
      if (md) {
        const docPath = join(p.workspacePath, CONVERSATION_DOC_REL)
        try {
          mkdirSync(dirname(docPath), { recursive: true })
          writeFileSync(docPath, md, 'utf8')
        } catch { /* best-effort:写不进去也不该挡住启动 */ }
      }
    }
    const file = setSessionWorkflow(p.workspacePath, p.sessionId, session)
    broadcastSessions(p.workspacePath, file)
    kickConversationalStage(p.workspacePath, p.sessionId, session)   // 图3:进入阶段0自动起手产出交付物
    return session
  })
  on(CH.workflowAdvance, async (_e, a: { workspacePath: string; sessionId: string; handoffText?: string; briefs?: Record<string, string>; skip?: string[] }) => {
    const s = getSession(a.workspacePath, a.sessionId)
    if (!s?.workflowSession) throw new Error('该会话不在工作流中')
    let next: WorkflowSessionState = advanceWorkflow(s.workflowSession)
    // D3(2026-07-30):跨 provider 推进时,用户编辑过的交接稿覆盖下一(对话)阶段的角色提示 preamble ——
    // chatService 会在进入该阶段的首轮把它注入给新 provider(作为该步的地面真相),取代自动蒸馏。
    if (a.handoffText && a.handoffText.trim() && next.phase === 'chatting' && next.stages[next.currentIndex]) {
      const stages = next.stages.map((st, i) => (i === next.currentIndex ? { ...st, preamble: a.handoffText!.trim() } : st))
      next = { ...next, stages }
    }
    // D4:进入执行前用户为各项目编辑的任务简报,合并到 projects[].brief,由 tailLaunchConfig 带进执行尾段。
    if (a.briefs && next.phase === 'executing') {
      next = { ...next, projects: next.projects.map((p) => ({ ...p, brief: a.briefs![p.name] ?? p.brief })) }
    }
    // #2:用户在简报卡里勾了"本次跳过"的项目 → 不进执行尾段(不起 lane、不浪费 token)。至少保留一个项目,
    // 否则扇出为空、这个执行阶段没有意义(全跳过应由用户直接不进执行,而非启动一个空 run)。
    if (a.skip?.length && next.phase === 'executing') {
      const kept = next.projects.filter((p) => !a.skip!.includes(p.name))
      if (kept.length) next = { ...next, projects: kept }
    }
    // Crossing into the fan-out execution tail → kick off ONE RunController run for stages[currentIndex..],
    // reusing run2's launch kickoff (temp branches + lane cards + finalize + summary). Only if not already started.
    if (next.phase === 'executing' && !next.runId) {
      const cfg = tailLaunchConfig(
        { workspacePath: a.workspacePath, flowId: next.flowId, sessionId: a.sessionId, supplement: next.supplement, seed: next.seed, projects: next.projects },
        next.stages, next.currentIndex,
      )
      const result = await run2.launchRun(cfg)
      const runId = result?.status === 'started' ? result.state.machine.plan.runId : undefined
      next = { ...next, runId }
    }
    const file = setSessionWorkflow(a.workspacePath, a.sessionId, next)
    broadcastSessions(a.workspacePath, file)
    kickConversationalStage(a.workspacePath, a.sessionId, next)   // 图3:推进到新对话阶段也自动起手
    return next
  })
  on(CH.workflowExit, (_e, a: { workspacePath: string; sessionId: string }) => {
    const file = setSessionWorkflow(a.workspacePath, a.sessionId, undefined)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  // Change 2(doc-as-contract):进代码开发前读技术方案文档,抽每项目那节预填简报 + 报告文档是否存在。
  on(CH.workflowPrepareBriefs, (_e, a: { workspacePath: string; stageKey: string; projects: string[] }): { docExists: boolean; docPath: string; sections: Record<string, string> } => {
    const rel = stageDocRelPath(a.stageKey)
    const docPath = join(a.workspacePath, rel)
    let md = ''
    try { if (existsSync(docPath)) md = readFileSync(docPath, 'utf8') } catch { /* best-effort */ }
    const docExists = !!md.trim()
    const { sections } = docExists ? extractProjectBriefs(md, a.projects) : { sections: {} as Record<string, string> }
    return { docExists, docPath, sections }
  })
  on(CH.workflowFinish, (_e, a: { workspacePath: string; sessionId: string }) => {
    const s = getSession(a.workspacePath, a.sessionId)
    if (!s?.workflowSession) return readSessions(a.workspacePath)
    const next: WorkflowSessionState = { ...s.workflowSession, phase: 'done', currentIndex: s.workflowSession.stages.length }
    const file = setSessionWorkflow(a.workspacePath, a.sessionId, next)
    broadcastSessions(a.workspacePath, file)
    return sessionsOut(a.workspacePath, file)
  })
  on(CH.sessionContinueFrom, (_e, a: { wsPath: string; source: import('@shared/types').SourceId; externalId: string; title: string; filePaths: string[] }) => {
    if (isArchivedWorkspace(a.wsPath)) throw new Error('工作区已归档，恢复后才能继续。')
    const file = continueFrom(a.wsPath, a)
    broadcastSessions(a.wsPath, file)
    return sessionsOut(a.wsPath, file)
  })
  on(CH.sessionAgentIds, (_e, a: { workspacePath: string; sessionId: string }) => agentSessionsForId(a.workspacePath, a.sessionId, chatQueue.runningProvider(a.workspacePath, a.sessionId)))
  on(CH.chatResolve, (_e, a: { id: string; decision: 'allow' | 'deny' | 'modify'; value?: string; choice?: number; answers?: AskAnswers; response?: string; selection?: { stages: string[]; stageProjects: Record<string, string[]>; hooks?: string[] }; workspacePath: string }) => {
    const askResolve = chatAsks.get(a.id)
    if (askResolve) {
      // ★★门属于**升起它的那个会话**,不是「这台机器最近在用的那个」。
      //  会话的选中项已经归各台设备自己了(见 useSessions),主机那份 activeSessionId 可能是
      //  另一台设备刚切出来的 —— 拿它当归属,答完的痕迹会落到一个不相干的会话里。
      const askGate = chatGateOwner.get(a.id)
      chatAsks.delete(a.id)
      chatGateOwner.delete(a.id)
      askResolve({ decision: a.decision === 'modify' ? 'deny' : a.decision, value: a.value, choice: a.choice })
      broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: askGate?.sessionId ?? readSessions(a.workspacePath).activeSessionId, type: 'ask-resolved', id: a.id })
      return
    }
    const resolve = chatConfirms.get(a.id)
    if (!resolve) {
      // ★门已经被别人答掉了。原来这里直接 return —— 那正是「你以为自己拦住了」的来源。
      //   只有**答案不一样**时才提示:同一台设备手抖点两下是常事,不该为此加噪音;
      //   而「一个说允许、一个说拒绝」是安全问题,必须让落空的那个人看见。
      const prev = recentlyResolved.get(a.id)
      if (prev && prev.decision !== a.decision) {
        emitNote(prev.ws, prev.sessionId,
          `⚠️ 你的「${DECISION_CN[a.decision] ?? a.decision}」没有生效 —— 这道门已由「${prev.by}」抢先答为「${DECISION_CN[prev.decision] ?? prev.decision}」。`)
      }
      return
    }
    const by = _e?.client?.label ?? '本机'
    // ★★先取门的元信息,**再删** —— 下面要用它里面的 `questions` 把「问了什么」写进对话。
    //  删了之后再读是拿不到的,而那正好是一条「静默少写一半」的失败:记录里只剩答案、没有问题。
    const gate = chatGateOwner.get(a.id)
    chatConfirms.delete(a.id)
    chatGateOwner.delete(a.id)
    // ★同上:归属取门自己的会话,取不到才退到「这台机器最近在用的」。
    const gateSid = gate?.sessionId ?? readSessions(a.workspacePath).activeSessionId ?? ''
    rememberResolved(a.id, by, a.decision, a.workspacePath, gateSid)
    // 带 answers/response 的放行 = 这是一道「请回答」的门(AskUserQuestion),必须把选择原样送回 provider。
    const answered = a.decision === 'allow' && (a.answers !== undefined || a.response !== undefined)
    resolve(answered ? { decision: 'allow', answers: a.answers, response: a.response }
      : a.decision === 'modify' ? 'deny' : a.decision)
    broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: gateSid, type: 'confirm-resolved', id: a.id })
    // ★★★把「问了什么、选了什么」留在对话里。答完之后卡片就消失了,而对话里原来**一个字都没有** ——
    //  用户原话:「我选择后,输出内容里没有我之前的选择,感觉中间中断了似的」。后面每一句都以这个
    //  选择为前提,读的人却看不到前提。
    // ★这条**不受**下面「本机自己答的不提示」那条规矩管,两者问的不是一件事:
    //  权限门问「准不准做」——答案是授权,痕迹落在那次调用的工具卡上;
    //  选择门问「你想要哪个」——答案是**内容**,它属于对话本身。之前把两者按同一条规矩处理,
    //  正是这条被漏掉的原因。
    if (answered) {
      const note = askAnswerNote(gate?.questions, a.answers, a.response)
      // ★★这一轮还在跑 → 锚进在途回复里**答的那个位置**(见 chatService.addTurnAnswer)。
      //  另起一条系统消息的话它追加在会话末尾,而这一轮之后吐的字仍然流进上面那条回复 ——
      //  光标和后续输出全排在「你的选择」之前,读起来是倒着的。
      //  不在聊天轮次里的门(工作流/委派)没有在途回复可锚,照旧单独留一条。
      if (note && gateSid && !addTurnAnswer(a.workspacePath, gateSid, note)) emitNote(a.workspacePath, gateSid, note)
    }
    // 别的设备答的门,要在对话里留个痕 —— 否则电脑前的人只看到卡片凭空消失,不知道发生了什么。
    // 本机自己答的不提示:那会给单机用户的每一次确认都加一条噪音。
    if (_e?.client && _e.client.id !== 'local') {
      if (gateSid) emitNote(a.workspacePath, gateSid, `🛡 「${by}」${DECISION_CN[a.decision] ?? a.decision}了这道门。`)
    }
  })

  // ---- Bot bridge (钉钉) ----
  // Resolve a chat ask/confirm gate by id, mirroring CH.chatResolve but callable from the bot bridge
  // (which lives here so it can touch the closure-local gate maps directly, no ipc round-trip).
  const resolveChatGateById = (id: string, decision: 'allow' | 'deny', value?: string, choice?: number): boolean => {
    const owner = chatGateOwner.get(id)
    const ask = chatAsks.get(id)
    if (ask) {
      chatAsks.delete(id); chatGateOwner.delete(id)
      ask({ decision, value, choice })
      if (owner) broadcast(CH.chatEvent, { workspacePath: owner.ws, sessionId: owner.sessionId, type: 'ask-resolved', id })
      return true
    }
    const conf = chatConfirms.get(id)
    if (conf) {
      chatConfirms.delete(id); chatGateOwner.delete(id)
      conf(decision)
      if (owner) broadcast(CH.chatEvent, { workspacePath: owner.ws, sessionId: owner.sessionId, type: 'confirm-resolved', id })
      return true
    }
    return false
  }
  // Persist a bot-bridge config AND broadcast settingsChanged — otherwise the renderer keeps showing a
  // stale pairing code / bindings after the main process rotates them (attach bootstrap, bind rotation,
  // regen, connect/disconnect). This was the "配对码不正确" bug: disk had the new code, pane the old one.
  const persistBotConfig = (bb: BotBridgeConfig) => {
    const s = readSettings(); writeSettings({ ...s, botBridge: bb })
    const next = readSettings(); broadcast(CH.settingsChanged, next); onSettings?.(next)
  }
  botBridge.attach({
    readConfig: () => readSettings().botBridge as BotBridgeConfig,
    writeConfig: (cfg) => persistBotConfig(cfg),
    // ★机器人桥的载荷里只有 agent/model/text(桥那边不认识会话级设置),浏览器开关要在这里从落盘的
    //  会话补上 —— 否则从飞书/TG 发进同一个会话的那一轮永远跑 `--no-chrome`,而用户在界面上看到的
    //  chip 还是「每次询问」。桥不该自报这个值:它是会话的属性,不是消息的属性。
    enqueue: (payload, source) => chatQueue.enqueue({
      ...(payload as ChatSendPayload),
      browserUse: getSession(payload.workspacePath, payload.sessionId)?.browserUse,
      fast: getSession(payload.workspacePath, payload.sessionId)?.fast,
      effort: getSession(payload.workspacePath, payload.sessionId)?.effort,
      origin: 'bot',   // 覆盖桥带来的任何值:机器人发起的轮次永远拿不到电脑工具
    }, source),
    resolveChatGate: resolveChatGateById,
    resolveRun2Gate: (ws, eventId, decision) => run2Manager.resolveGate(ws, eventId, decision),
    resolveRun2Lane: (ws, eventId, decision) => run2Manager.resolveLane(ws, eventId, decision),
    listWorkspaces: () => readWorkspaceRegistry().filter(w => !w.archived).map(w => {
      const sf = readSessions(w.path)
      return {
        path: w.path, name: w.name, activeSessionId: sf.activeSessionId,
        sessions: sf.sessions.map(s => ({ id: s.id, title: s.title, mode: s.mode })),
      }
    }),
    resolveAgentForSession: async (ws, sessionId) => {
      const s = getSession(ws, sessionId)
      const agent = s?.agentId || 'claude'
      const agentLabel = providers[agent]?.displayName ?? agent
      let model = s?.modelId || ''
      if (!model) {   // a brand-new session has no model yet; empty model 400s the chat API
        try {
          const env = buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) })
          const models = await (providers[agent] ?? providers['claude'])?.listModels(env)
          model = models?.[0]?.id || ''
        } catch { /* leave empty — a clear API error beats a crash */ }
      }
      return { agent, agentLabel, model }
    },
    createSession: (ws, title) => {
      const f = newSession(ws, title)
      broadcastSessions(ws, f)
      return f.activeSessionId
    },
    stopSession: (ws, sessionId) => { chatQueue.stop(ws, sessionId); cancelWorkspaceDelegates(ws, sessionId) },
    sessionMeta: (ws, sessionId) => {
      const s = getSession(ws, sessionId)
      if (!s) return null
      const agent = s.agentId || 'claude'
      return { agent, agentLabel: providers[agent]?.displayName ?? agent, model: s.modelId || '', permission: s.permissionMode || 'auto' }
    },
    listModels: async (agent) => {
      try {
        const env = buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) })
        const models = await (providers[agent] ?? providers['claude'])?.listModels(env)
        return (models ?? []).map(mm => ({ id: mm.id, label: mm.label }))
      } catch { return [] }
    },
    setModel: (ws, sessionId, agent, model) => {
      const file = setSessionModel(ws, sessionId, agent, model)
      broadcastSessions(ws, file)
    },
    setPermission: (ws, sessionId, mode) => { applyPermission(ws, sessionId, mode, '机器人桥') },
    getProxy: () => effectiveProxy(readSettings().agentProxy),
    emitStatus: (platform, st) => broadcast(CH.botStatusEvent, { platform, status: st }),
  })
  on(CH.botConnect, async (_e, a: { platform: BotPlatform }) => {
    const bb = readSettings().botBridge as BotBridgeConfig
    persistBotConfig({ ...bb, [a.platform]: { ...bb[a.platform], enabled: true } })
    await botBridge.connect(a.platform); return botBridge.getStatuses()
  })
  on(CH.botDisconnect, async (_e, a: { platform: BotPlatform }) => {
    const bb = readSettings().botBridge as BotBridgeConfig
    persistBotConfig({ ...bb, [a.platform]: { ...bb[a.platform], enabled: false } })
    await botBridge.disconnect(a.platform); return botBridge.getStatuses()
  })
  on(CH.botGetStatus, () => botBridge.getStatuses())
  on(CH.botRegenPairing, () => {
    const code = genPairing()
    persistBotConfig({ ...(readSettings().botBridge as BotBridgeConfig), pairingCode: code })
    return code
  })
  on(CH.botUnbind, (_e, a: { chatId: string }) => {
    const bb = readSettings().botBridge as BotBridgeConfig
    persistBotConfig({ ...bb, bindings: bb.bindings.filter(b => b.chatId !== a.chatId) })
    return (readSettings().botBridge as BotBridgeConfig).bindings
  })

  // ── 推送。手机把自己的 Expo 推送令牌登记到**这台机器**上,并持续上报在场状态;
  //    门升起 / 一轮跑完时,这台机器直接 POST 给 Expo(决策 7:不经中转、不自建后端)。
  //    ★桌面端设置里也能看这张表和发测试推送,所以它们在方法表里而不是只给手机用。
  on(CH.pushRegister, (_e, a: { token: string; label?: string; platform?: 'ios' | 'android' | 'web' }) =>
    pushService.register({ token: String(a?.token ?? ''), label: a?.label, platform: a?.platform }))
  on(CH.pushUnregister, (_e, a: { token: string }) => pushService.unregister(String(a?.token ?? '')))
  on(CH.pushDevices, () => pushService.devices())
  // ★在场上报是**高频**的(切前后台、换会话都会发一次),所以它什么都不返回 ——
  //  一次往返里少一个响应体,手机上少一次序列化。
  on(CH.pushPresence, (_e, a: { token: string; visible: boolean; at: { workspacePath: string; sessionId?: string | null } | null }) => {
    pushService.presence(String(a?.token ?? ''), { visible: !!a?.visible, at: a?.at ?? null })
  })
  on(CH.pushTest, () => pushService.sendTest())
  // Provider-switch context summary: after the user confirms switching agent mid-session, the NEW
  // provider reads the prior conversation and produces a visible summary message (provider = toAgent,
  // so the timeline auto-inserts a provider-switch divider above it: old agent's msgs → summary).
  on(CH.chatSwitchSummary, async (_e, a: { workspacePath: string; sessionId: string; toAgent: string; model: string }) => {
    const provider = providers[a.toAgent] ?? providers['claude']
    if (!provider?.chat) return
    const msgs = modelVisibleHistory(a.workspacePath, a.sessionId).filter(m => m.text?.trim())
    if (!msgs.length) return
    const env = buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) })
    const model = distillModelFor(a.toAgent) ?? a.model
    const id = `switch-sum-${Date.now()}`
    // ★占位等第一个「活着」的信号才挂:ACP provider 讲不了 ACP 时这次调用直接失败(不回落,见
    //  ChatTask.beforeFallback),要和「这个 provider 没有 chat()」一样什么都不出现 —— 先挂了就收不回来。
    let started = false
    const start = () => {
      if (started) return
      started = true
      broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'assistant-start', id, model: '上下文总结' })
    }
    const transcript = msgs.map(m => `${m.who === 'user' ? '用户' : '助手'}: ${m.text}`).join('\n')
    const prompt = [
      '你即将接手这段对话。先把下面的历史对话读一遍,用中文简要总结:用户目标、已确定的决策/方案、关键事实与当前进展,以便你带着上下文继续下去。',
      '历史对话:', transcript, '\n只输出总结正文,不要解释,不要提"以下是总结"之类的话。',
    ].join('\n')
    let acc = ''
    let noChat = false
    await new Promise<void>((resolve) => {
      provider.chat!({ id, prompt, model, cwd: a.workspacePath }, {
        onSession: start,
        onActivity: start,
        onStatus: start,
        onAssistantDelta: (t) => { start(); acc += t; broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'assistant-delta', id, text: t }) },
        onThinkDelta: start,
        onDone: () => resolve(),
        onError: (err) => { noChat = isAcpUnavailable(err); resolve() },
      }, env)
    })
    if (noChat && !started) return
    start()
    const body = acc.trim()
    const note: ChatMessage = { id, who: 'ai', text: body ? `【上下文总结 · 由 ${provider.displayName} 生成】\n${body}` : '(未能生成上下文总结,可直接继续对话)', model: '上下文总结', provider: a.toAgent, ts: new Date().toISOString() }
    appendMessage(a.workspacePath, a.sessionId, note)
    broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'done', message: note })
  })
  // Launch-gate requirement summary: when the user opens the workflow launch gate, distill the whole
  // conversation into ONE concise, executable requirement string (shown in the gate as an editable
  // "原始需求"). Unlike chatSwitchSummary above this returns a plain string (no persisted message, no
  // event stream) — the renderer awaits it and drops it into the gate. Same provider/model/env recipe
  // as the distiller: cheap distill model when available, else the session's own model. Fail-open with
  // a hard timeout so a hung provider never leaves the gate spinning — the renderer falls back to the
  // raw last-N transcript when this returns ''.
  on(CH.chatSummarizeRequirement, async (_e, a: { workspacePath: string; sessionId: string; agent: string; model: string }): Promise<string> => {
    const provider = providers[a.agent] ?? providers['claude']
    if (!provider?.chat) return ''
    const msgs = modelVisibleHistory(a.workspacePath, a.sessionId).filter(m => m.text?.trim())
    if (!msgs.length) return ''
    const env = buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) })
    const model = distillModelFor(a.agent) ?? a.model
    const id = `req-sum-${Date.now()}`
    // 超时/出错 → null(不是「已经流出来的半截」)。半截需求会被当成「需求原文」发给每个阶段的 agent,
    // 比回退到啰嗦但完整的原始对话摘录糟得多。见 requirementSummary.ts 顶部。
    return summarizeRequirement(msgs.map(m => ({ who: m.who === 'user' ? '用户' : '助手', text: m.text })), {
      summarize: (prompt) => new Promise<string | null>((resolve) => {
        let acc = ''
        let done = false
        let session: { cancel: () => void } | undefined
        const timer = setTimeout(() => { try { session?.cancel() } catch { /* best-effort */ } resolve(null) }, 60_000)
        const finish = (ok: boolean) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve(ok ? acc : null)
        }
        session = provider.chat!({ id, prompt, model, cwd: a.workspacePath }, {
          onSession: () => {},
          onAssistantDelta: (t) => { acc += t },
          onThinkDelta: () => {},
          onDone: () => finish(true),
          onError: () => finish(false),
        }, env)
      }),
    })
  })
  // P1-5: persist a confirmed launch-gate's frozen record so it survives reload/session-switch.
  // Reuses the exact appendMessage + broadcast(chatEvent 'done') mechanism every other persisted chat
  // card uses (see chatSwitchSummary just above, and subagents in chatService.ts) — the record rides on
  // a synthetic system ChatMessage (blank text, `launchGate` field carries the record) with the SAME id
  // as the renderer's in-chat LaunchGateCard, so when this broadcast round-trips back into chat.messages
  // WorkspaceView can dedupe it against its own local (already-frozen) entry by id.
  on(CH.chatAppendLaunchGate, (_e, a: {
    workspacePath: string; sessionId: string; id: string; ts: string
    workflowName: string; projects: string[]; supplement: string; decidedAt: number; seed: string
  }) => {
    const note: ChatMessage = {
      id: a.id, who: 'ai', text: '', ts: a.ts,
      launchGate: { workflowName: a.workflowName, projects: a.projects, supplement: a.supplement, decidedAt: a.decidedAt, seed: a.seed },
    }
    appendMessage(a.workspacePath, a.sessionId, note)
    broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'done', message: note })
    return note
  })
  // P3-4: persist a resolved run2 inbox event's frozen record (mirrors chatAppendLaunchGate just above)
  // so a resolved gate/auth/question/doubt/failure card survives reload/session-switch. Rides on a
  // synthetic system ChatMessage (blank text, `runCard` field carries the frozen decision) with the
  // SAME id as the in-chat RunEventCard's event id, so it round-trips back into chat.messages and
  // WorkspaceView can dedupe against its own local resolved-cards state by id.
  on(CH.chatAppendRunCard, (_e, a: { workspacePath: string; sessionId: string; ts: string; runCard: NonNullable<ChatMessage['runCard']> }) => {
    // Idempotent by id: every run-card id is write-once (an event id, `abort-<runId>`, or
    // `summary-<runId>`) — never re-appended with different content. Persisting the same id twice must
    // be a no-op, because appendMessage (chatStore.ts) writes the jsonl with a blind appendFileSync (no
    // id-dedupe). This matters most for the STATE-DRIVEN 本次运行总结 card (①汇总): unlike the other
    // cards, which persist only from a one-shot user action, its WorkspaceView effect re-fires on every
    // remount, and can race a fresh-ref-before-chatHistory-loads window — without this guard that race
    // would append a duplicate summary line every time. Return the existing record so callers still get
    // a note back, and don't re-broadcast (the active session already has it / will on next load).
    const existing = readMessages(a.workspacePath, a.sessionId).find((m) => m.id === a.runCard.id)
    if (existing) return existing
    const note: ChatMessage = { id: a.runCard.id, who: 'ai', text: '', ts: a.ts, runCard: a.runCard }
    appendMessage(a.workspacePath, a.sessionId, note)
    broadcast(CH.chatEvent, { workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'done', message: note })
    return note
  })
  // Fold any in-flight (still-streaming) assistant message into the returned history so switching to the
  // home view / another session mid-stream and back restores the already-produced output (it isn't
  // persisted until the turn's terminal state).
  /**
   * 一个会话的全部历史。
   *
   * ★★`toolOutputLines` / `toolOutputBytes` 是**给带宽小的客户端**的:工具输出(shell stdout、
   *  读文件回显)占一份历史 99% 的字节,而手机最多画 200 行。手机走中转打开长会话要十秒,
   *  九成时间花在下载它立刻就要丢掉的东西上。给了上限就在这儿截,并带上原始行数
   *  (界面照旧如实说「还有 N 行没显示」)。详见 `toolOutputCap.ts`。
   * ★不给 = 一个字不截。电脑端本机那条路行为逐字不变。
   */
  on(CH.chatHistory, (_e, a: { workspacePath: string; sessionId: string; toolOutputLines?: number; toolOutputBytes?: number; toolOutputOmitOver?: number }) => {
    const msgs = mergeLive(a.workspacePath, a.sessionId, history(a.workspacePath, a.sessionId))
    // 会话互通:打开 / 切回会话时把官方 App 里新增的轮次补进来。不挡历史返回:补完了再以事件追加。
    void catchUpSession(a.workspacePath, a.sessionId).then((found) => {
      if (found.length) chatEmit({ workspacePath: a.workspacePath, sessionId: a.sessionId, type: 'external', messages: found })
    }).catch(() => { /* 补不了就下次 */ })
    const cap = readCap(a)
    return cap ? capToolOutputs(msgs, cap) : msgs
  })
  /**
   * 一条工具调用的完整输出(仍按调用方给的上限截断)。
   *
   * ★★为什么不是「把历史再拉一遍然后挑一条」:那正是要省掉的那几百 KB。这里只回**一个字符串**。
   * ★`mergeLive` 要带上:正在跑的那一轮还没落盘,而用户最想点开的恰恰是刚跑完的那几条。
   * ★找不到就回空串而不是抛:卡片点开拿到空,显示「这个工具没有回传输出」——
   *  比在手机上弹一个红条要合适(消息可能已经被清理,而那不是错误)。
   */
  on(CH.chatToolOutput, (_e, a: { workspacePath: string; sessionId: string; messageId: string; toolId: string; toolOutputLines?: number; toolOutputBytes?: number }) => {
    const msgs = mergeLive(a.workspacePath, a.sessionId, history(a.workspacePath, a.sessionId))
    const tool = msgs.find(m => m.id === a.messageId)?.tools?.find(t => t.id === a.toolId)
    if (!tool?.output) return { output: '', outputLines: tool?.outputLines }
    // ★这里**不能**把 omitOver 传下去 —— 那会把刚要的这一条又摘掉,点开永远是空的。
    const cap = readCap({ toolOutputLines: a.toolOutputLines, toolOutputBytes: a.toolOutputBytes })
    const capped = cap ? capToolOutput(tool, cap) : tool
    return { output: capped.output ?? '', outputLines: capped.outputLines ?? tool.output.split('\n').length }
  })
  /**
   * 侧栏搜索「对话内容」:在给定工作区的会话文件里找用户 / AI 说过的话(不含工具输出)。
   * ★host:会话文件在主机上,连着远程主机时搜的是那台机器。
   */
  on(CH.chatSearchContent, (_e, a: { workspacePaths: string[]; query: string }) =>
    searchSessionContent(Array.isArray(a?.workspacePaths) ? a.workspacePaths : [], String(a?.query ?? '')))
  on(CH.dialogOpenFiles, async (): Promise<Attachment[]> => {
    const paths = await caps.pickPaths({ kind: 'file', multi: true })
    return paths.map(p => ({ name: basename(p), path: p, size: statSync(p).size }))
  })
  // 大段粘贴转文件走这里(见 Composer.handlePaste)。盘满 ENOSPC、无权限 EPERM、只读工作树都会让
  // mkdirSync/writeFileSync 抛出 —— 不接住的话异常会穿过 ipcMain.handle 变成渲染层的 unhandled
  // rejection,preventDefault() 已经吃掉的原生粘贴内容就凭空消失了。转成 null,与 Composer 里
  // `att === null` 的既有失败分支同形,由它把原文插回正文兜底。
  //
  // 重名去重是这里的**必需品**,不是锦上添花:剪贴板图片在 Chrome 里一律叫 image.png,连粘三张就是
  // 三次写同一个路径,后一张静默盖掉前一张 —— chip 上三个不同大小都在,盘上只剩最后一个,agent 拿到
  // 三份同一张图。渲染层猜不出盘上已经有什么,只有这里知道。
  on(CH.chatSavePaste, (_e, a: { workspacePath: string; name: string; dataBase64: string }): Attachment | null => {
    try {
      const dir = join(a.workspacePath, '.forge', 'attachments')
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      const name = uniqueAttachmentName(dir, a.name)
      const dest = join(dir, name)
      const bytes = Buffer.from(a.dataBase64, 'base64')
      writeFileSync(dest, bytes)
      return { name, path: dest, size: bytes.length }
    } catch {
      return null
    }
  })

  const watcher = new WorktreeWatcher((p, opts) => chokidarWatch(p, opts as object) as unknown as import('../watcher/worktreeWatcher').FsWatcherLike)
  const proxy = () => effectiveProxy(readSettings().agentProxy)
  const changesEmit = (e: ChangesEvent) => broadcast(CH.changesEvent, e)

  on(CH.gitChanges, (_e, cwd: string) => perfSpan('git', 'readChanges', () => readChanges(cwd, proxy())))
  on(CH.changesMulti, (_e, cwds: string[]) => perfSpan('git', 'changesMulti', () => readChangesMulti(cwds, proxy())))
  on(CH.gitDiff, (_e, a: { cwd: string; file: string }) => readDiff(a.cwd, a.file, proxy()))
  on(CH.gitFile, (_e, a: { cwd: string; file: string }) => readFile(a.cwd, a.file, proxy()))
  // 图片字节 → data URL。两个调用方:inspector 的图片预览,和对话/文档正文里的 `![x](…)`
  // (gitFile 返回文本,二进制图会渲染成乱码)。★解析与越界判断全部交给 readImageRef →
  // resolveFileRef —— 和对话里**文件链接**同一套守卫,绝不在这儿自己拼路径。
  // ★本机窗口额外放行工作区之外的绝对路径 / file:// / ~/(模型常把图写到 /tmp);远程调用方仍只限工作区。
  // ★bases 来自客户端:非本机调用方的每个 base 都得落在已登记工作区之内,否则整次拒。
  on(CH.imageFile, (_e, a: { bases: string[]; href: string }): { dataUrl: string } | { error: string } => {
    const bases = imageBasesFor(_e?.client, Array.isArray(a?.bases) ? a.bases : [], () => readWorkspaceRegistry().map(w => w.path))
    if (!bases) return { error: '不在工作区内' }
    return readImageRef(bases, String(a?.href ?? ''), imageOptsFor(_e?.client))
  })
  // ── 对话产物可点开 ────────────────────────────────────────────────────────────
  // 聊天正文里的 [设计文档](docs/design.md) 点击后走这里:renderer 只知道一串 href,存在性、是不是目录、
  // 有没有越出工作区,全部在主进程判(renderer 没有 fs)。bases 按优先级给:当前会话 worktree → 工作区根。
  on(CH.resolveFileRef, (_e, a: { bases: string[]; href: string }) =>
    resolveFileRef(Array.isArray(a?.bases) ? a.bases : [], String(a?.href ?? '')))
  // 预览显示不了的类型(pdf/xlsx/zip)和 .html 的「用浏览器打开」。只放行 bases 之内的真实文件 ——
  // 这是个能拉起任意本地程序的口子,越界必须拒。
  on(CH.openFilePath, async (_e, a: { bases: string[]; href: string }) => {
    const r = resolveFileRef(Array.isArray(a?.bases) ? a.bases : [], String(a?.href ?? ''))
    if (!r.ok) return { ok: false as const, error: r.reason }
    const err = await caps.openPath(r.abs)
    return err ? { ok: false as const, error: err } : { ok: true as const }
  })
  // 服务端目录选择器的两个只读端点(第二期 D)。★只读:列目录、看上一层。没有写、没有删、没有改名 ——
  // 多一个能写的口子,就多一条从网络直达文件系统的路径。
  on(CH.fsBrowse, (_e, a: { path?: string; showHidden?: boolean; filesToo?: boolean }) =>
    listDir(String(a?.path ?? ''), { showHidden: !!a?.showHidden, filesToo: !!a?.filesToo }))
  on(CH.fsBrowseRoots, () => defaultRoots())
  on(CH.fsTree, async (_e, cwd: string) => perfSpan('ipc', 'fsTree', async () => readTree(cwd, await readChanges(cwd, proxy()), proxy())))
  on(CH.gitBranch, (_e, cwd: string) => readBranch(cwd, proxy()))
  on(CH.fileSearchContent, (_e, a: { root: string; query: string; files?: string[] }) =>
    searchContent({ root: a.root, query: a.query, files: a.files }))
  on(CH.watchChanges, (_e, cwd: string) => {
    watcher.start(cwd, () => { void perfSpan('watcher', 'onChange', () => readChanges(cwd, proxy()).then(changes => changesEmit({ cwd, changes }))) })
    return readChanges(cwd, proxy())
  })
  on(CH.watchStop, () => { watcher.stop() })

  // ── Plugin IPC ──────────────────────────────────────────────────────────────
  on(CH.pluginsList, () =>
    getPluginScheduler()?.snapshot() ?? { plugins: [], results: {} }
  )
  on(CH.pluginsInstall, (_e, dir: string) => {
    const r = installPlugin(dir)
    if (r.ok) {
      // reconcile() already runs the new plugin; no need to also call refresh()
      getPluginScheduler()?.reconcile()
    }
    return r
  })
  on(CH.pluginsUninstall, (_e, id: string) => {
    uninstallPlugin(id)
    getPluginScheduler()?.reconcile()
  })
  on(CH.pluginsSetEnabled, (_e, a: { id: string; enabled: boolean }) => {
    setPluginEnabled(a.id, a.enabled)
    getPluginScheduler()?.reconcile()
  })
  on(CH.pluginsRefresh, (_e, id?: string) => {
    // 带 id = 用户在某张插件卡上点了「刷新」,是明确意图 → 绕过最小间隔。不带 id 的全量刷新走节流。
    void getPluginScheduler()?.refresh(id, id !== undefined)
  })
  on(CH.pluginsGetCreds, () => readSettings().pluginCreds ?? {})
  on(CH.pluginsSetCred, (_e, a: { provider: string; value: string }) => {
    const s = readSettings()
    const creds = { ...(s.pluginCreds ?? {}) }
    if (a.value.trim()) creds[a.provider] = a.value.trim()
    else delete creds[a.provider]   // empty value clears the override → back to auto-read
    writeSettings({ ...s, pluginCreds: creds })
    // 只重跑真正用到这条凭据的那个插件。从前这里是无参 refresh() —— 改一次 cookie 就把 claude/codex/
    // gemini/cursor 的额度 API 全打一遍,是 429 的主要来源之一。
    const affected = readPlugins().find(p => p.type === 'statusbar-usage' && p.provider === a.provider)
    if (affected) void getPluginScheduler()?.refresh(affected.id, true)
    return creds
  })
  // 走用户代理拉远程「下架名单」(与 nsfw/wallpaper 同一条 makeContentFetch 通道);fail-open,拉不到就显示全部。
  on(CH.pluginsCatalog, () => listCatalog(makeContentFetch(effectiveProxy(readSettings().agentProxy))))
  on(CH.pluginsInstallExample, (_e, id: string) => {
    const r = installOfficial(id)
    if (r.ok) getPluginScheduler()?.reconcile()
    return r
  })
  // ── End Plugin IPC ──────────────────────────────────────────────────────────

  on(CH.dialogPickDirectory, async (): Promise<string | null> => {
    const paths = await caps.pickPaths({ kind: 'directory', createDirectory: true })
    return paths[0] ?? null
  })
  on(CH.dialogPickFile, async (): Promise<string | null> => {
    const paths = await caps.pickPaths({ kind: 'file' })
    return paths[0] ?? null
  })

  // ── Session Import IPC ──────────────────────────────────────────────────────
  on(CH.sessionImportScan, async () => {
    const sessions = await markContinuable(scanAll())
    const wsPaths = readWorkspaceRegistry().map(w => w.path)
    const groups = groupByCwd(sessions, wsPaths)
    const scannedAt = Date.now()
    writeScanCache(groups, scannedAt)
    return { scannedAt, groups }
  })
  on(CH.sessionImportLastScan, () => readScanCache())
  on(CH.sessionImportRun, (_e, sessions: DiscoveredSession[]): import('@shared/types').ImportResult => {
    const wsPaths = new Set(readWorkspaceRegistry().map(w => w.path))
    const cwds = [...new Set(sessions.map(s => s.cwd))].filter(c => c && c !== 'unknown')
    let added = 0
    for (const cwd of cwds) if (!wsPaths.has(cwd)) { importWorkspace(cwd); added++ }
    const index = upsertSessions(sessions, Date.now())
    const existing = new Set(readProjects().projects.map(p => p.name))
    const gitRepos = collectGitCandidates(cwds, { probe: probeGitRepo, existingRepoNames: existing })
    // Refresh the left sidebar live — newly imported workspaces should appear without an app restart.
    if (added > 0) broadcast(CH.workspacesChanged, {})
    return { index, gitRepos }
  })
  // 「在 myFlowForge 继续」:接管同一个外部会话(claude / codex / qoder)。已接管过就只回那个会话。
  on(CH.sessionImportContinue, async (_e, s: DiscoveredSession): Promise<import('@shared/types').ContinueResult> => {
    const r = await continueExternal(s, {
      // 外部记录里的模型不强加:用这家 provider 的默认(模型列表第一个,与 resolveAgentForSession 同口径)
      defaultModel: async (agent) => {
        try {
          const models = await providers[agent]?.listModels(buildAgentEnv({ proxy: effectiveProxy(readSettings().agentProxy) }))
          return models?.[0]?.id ?? ''
        } catch { return '' }
      },
    })
    if (!r.ok) return r
    if (r.wsAdded) broadcast(CH.workspacesChanged, {})
    broadcastSessions(r.wsPath, readSessions(r.wsPath))
    return r
  })
  on(CH.sessionImportRead, (_e, s: DiscoveredSession) => readSession(s))
  on(CH.sessionImportList, () => readIndex())
  on(CH.sessionImportCoverage, () => sessionImportCoverage())
  // ── End Session Import IPC ──────────────────────────────────────────────────

  on(CH.petPickPack, async (_e, petId: string) => {
    const [dir] = await caps.pickPaths({ kind: 'directory' })
    if (!dir) return null
    // Persist each state image to disk under the pet's folder; return { images: { state: relPath } }
    // (no data URLs) plus the folder name so the pet gets a sensible default name (authoring nicety —
    // drop a folder of state-named images and it's ready). Only idle is required; missing states fall
    // back to idle at render time.
    const packed = readPetPack(dir)
    const images: Record<string, string> = {}
    for (const [state, dataUrl] of Object.entries(packed)) {
      if (!dataUrl) continue
      const rel = writePetImageFromDataUrl(petId, state, dataUrl)
      if (rel) images[state] = rel
    }
    return { name: basename(dir), images }
  })

  on(CH.petPickImage, async (_e, petId: string, state: string = 'idle') => {
    const [file] = await caps.pickPaths({ kind: 'file', filters: [{ name: '图片', extensions: ['png', 'gif', 'svg', 'webp'] }] })
    if (!file) return null
    const read = readPetImage(file)
    if ('error' in read) return { error: read.error }
    // Write to ~/.myFlowForge/pet-images/<petId>/<state>.<ext> and return the relative path only.
    const rel = writePetImageFromDataUrl(petId, state, read.dataUrl)
    if (!rel) return { error: '图片写入失败' }
    return { path: rel }
  })

  // Codex v2 pet packs: validate + copy a pack directory into the pet store (returns a CustomPet the
  // renderer adds to customPets, mirroring petPickImage), list auto-discovered packs under ~/.codex/pets,
  // and pick-a-folder → import. Directory input only (no zip dependency).
  on(CH.codexPetImport, (_e, dir: string) => importCodexPetPack(dir))
  on(CH.codexPetList, () => discoverCodexPets())
  on(CH.codexPetPick, async () => {
    const [dir] = await caps.pickPaths({ kind: 'directory' })
    if (!dir) return null
    return importCodexPetPack(dir)
  })

  // 成长宠物包:同样是「选一个目录 → 校验 → 拷进宠物图库 → 返回 CustomPet」,只是包里带的是
  // 每阶段一张 atlas(kind:"growth")。取消时返回 null,与 codexPetPick 一致 —— 用户主动取消不是错误,
  // 渲染层不该把它当成红字报错弹出来。
  on(CH.growthPetImport, async () => {
    const [dir] = await caps.pickPaths({ kind: 'directory', title: '选择成长宠物包目录' })
    if (!dir) return null
    // importGrowthPetPack 只把「包本身不合格」变成 {ok:false},写盘的 I/O 异常照抛(ENOSPC 盘满、
    // EPERM 无权、EISDIR 目标名被目录占住 —— 最后这个在 growthPetImport.test.ts 里就是真实用例)。
    // 不在这里接住的话,异常会穿过 ipcMain.handle 变成渲染层的未处理 rejection:红字行不出现,
    // 用户看到的是「点了没反应」。转成与既有失败同形的 {ok:false,error},渲染层原路显示。
    try {
      return importGrowthPetPack(dir)
    } catch (e) {
      return { ok: false, error: `安装失败:${e instanceof Error ? e.message : String(e)}` }
    }
  })

  // Background image: open a picker, store the chosen image on disk under ~/.myFlowForge/backgrounds
  // and return its forge-bg:// URL (settings.json keeps only the small URL, not multi-MB base64). No
  // tiny cap needed anymore — storeBackgroundFromPath guards against pathological files. After a
  // successful pick, GC any background file no longer referenced by settings (old image on replace).
  on(CH.appearancePickBgImage, async () => {
    const [file] = await caps.pickPaths({ kind: 'file', filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] })
    if (!file) return null
    const stored = storeBackgroundFromPath(file)
    if ('error' in stored) return { error: stored.error }
    try {
      const a = readSettings().appearance
      const keep = new Set([stored.rel, bgRelFromUrl(a.bgImage), bgRelFromUrl(a.homeBgImage), ...previewKeepRels(), ...poolKeepRels()].filter((x): x is string => !!x))
      gcBackgrounds(keep)
    } catch { /* GC is best-effort; a leftover file is harmless */ }
    return { url: backgroundImageUrl(stored.rel) }
  })

  // Downloadable fonts: list what's on disk (each entry carries its rewritten @font-face CSS so the
  // renderer can inject it), download a catalog font (streaming per-file progress to the caller), and
  // delete one. Downloads honour the user's configured proxy via makeProxyFetch.
  on(CH.fontsListDownloaded, () => listDownloadedFonts())
  on(CH.fontsDownload, async (e, id: string) => {
    const entry = catalogEntry(id)
    if (!entry) return { error: '未知字体' }
    const pf = makeProxyFetch(effectiveProxy(readSettings().appProxy))   // 字体是客户端的事(Q4)
    try {
      const font = await downloadCatalogFont(
        entry,
        (url) => pf(url),
        (done, total) => { try { e.sender.send(CH.fontsDownloadProgress, { id, done, total }) } catch { /* window may have closed */ } },
      )
      return { font }
    } catch (err) {
      return { error: err instanceof Error ? err.message : '字体下载失败' }
    }
  })
  on(CH.fontsDelete, (_e, id: string) => ({ ok: deleteDownloadedFont(id) }))

  // License-gated extra content. All requests go through the user's configured proxy and carry the
  // locally-stored activation code (settings.nsfwCode); the Worker holds the real keys + image bytes.
  const nsfwFetch = () => makeContentFetch(effectiveProxy(readSettings().appProxy)) // 客户端专属内容(Q4);proxy-first, direct fallback
  // The activation key sent to the Worker: ALL activated codes joined by comma (multi-code additive →
  // Worker returns the deduped union of their subsets). Falls back to the legacy single nsfwCode so an
  // install that predates nsfwCodes keeps working. encodeURIComponent in nsfwService escapes the commas.
  const nsfwKey = () => {
    const s = readSettings()
    const codes = s.nsfwCodes?.length ? s.nsfwCodes : (s.nsfwCode ? [s.nsfwCode] : [])
    return codes.join(',')
  }
  // Shared preview cache: a persistent url-key → on-disk-file index so re-opening Settings returns the
  // already-downloaded thumbnails with NO network — the fix for "every open re-hits the Cloudflare Worker
  // per thumbnail". Shared across NSFW + built-in wallpaper previews (both store under backgrounds/).
  const previewCache = makeDiskPreviewCache()
  on(CH.nsfwValidate, (_e, code: string) => nsfwValidate(code, nsfwFetch()))
  on(CH.nsfwCatalog, () => nsfwCatalog(nsfwKey(), nsfwFetch()))
  on(CH.nsfwPreview, (_e, kind: 'pet' | 'bg', id: string) => nsfwPreview(kind, id, nsfwKey(), nsfwFetch(), previewCache))
  // Gallery (design E): returns catalog + already-cached thumbnails immediately; the missing ones stream
  // in and arrive one-by-one as CH.nsfwPreviewEvent {key,url} on the SAME window.
  on(CH.nsfwGallery, (e, force?: boolean) => {
    const emit = (key: string, url: string) => { try { e.sender.send(CH.nsfwPreviewEvent, { key, url }) } catch { /* window closed */ } }
    return nsfwGallery(nsfwKey(), nsfwFetch(), previewCache, emit, { force: !!force })
  })
  on(CH.nsfwInstallPet, (_e, petId: string, pet: NsfwPet) => nsfwInstallPet(petId, pet, nsfwKey(), nsfwFetch()))
  on(CH.nsfwInstallBg, (_e, bg: NsfwBg) => nsfwInstallBg(bg, nsfwKey(), nsfwFetch()))
  // Does the local file behind a forge-bg:// URL still exist? (An installed extra bg may have been
  // GC'd; if gone, the renderer re-downloads instead of pointing at a missing file.)
  on(CH.nsfwBgExists, (_e, url: string) => {
    const rel = bgRelFromUrl(url)
    const abs = rel ? resolveBackgroundAbs(rel) : null
    return { exists: !!abs && existsSync(abs) }
  })

  // Built-in wallpapers: public jsDelivr catalog + images, downloaded on demand through the user's proxy
  // and stored on disk like any uploaded background. No activation code, no Worker (so no Worker quota).
  const wallpaperFetch = () => makeContentFetch(effectiveProxy(readSettings().appProxy)) // 壁纸/宠物包跟设备走(Q4);proxy-first, direct fallback
  on(CH.wallpaperCatalog, (_e, force?: boolean) => wallpaperCatalog(wallpaperFetch(), { force: !!force }))
  on(CH.wallpaperPreview, (_e, item: WallpaperItem) => wallpaperPreview(item, wallpaperFetch(), previewCache))
  // ★装完就记进「已缓存」清单:再选它、自动换轮到它都是零网络,也是设置页里那份缓存列表的来源。
  on(CH.wallpaperInstall, async (_e, item: WallpaperItem) => {
    const r = await wallpaperInstall(item, wallpaperFetch(), previewCache)
    if ('url' in r) { const rel = bgRelFromUrl(r.url); if (rel) poolAdd({ id: item.id, name: item.name, source: 'builtin', rel }) }
    return r
  })
  // 在线壁纸:同一条下载管线(代理感知 + 磁盘缓存),只是目录来自 wallhaven / Bing。
  on(CH.onlineWallpaperList, (_e, q: OnlineQuery) => onlineWallpaperList(q, wallpaperFetch()))
  on(CH.onlineWallpaperPreview, (_e, item: OnlineWallpaper) => onlineWallpaperPreview(item, wallpaperFetch(), previewCache))
  on(CH.onlineWallpaperInstall, async (_e, item: OnlineWallpaper) => {
    const r = await onlineWallpaperInstall(item, wallpaperFetch(), previewCache)
    if ('url' in r) { const rel = bgRelFromUrl(r.url); if (rel) poolAdd({ id: onlineId(item), name: item.name, source: item.source, rel }) }
    return r
  })
  // 已缓存到本机的壁纸(自动换壁纸的池子 + 设置页里的「缓存」那一段)
  on(CH.wallpaperPoolList, () => poolList())
  on(CH.wallpaperPoolRemove, (_e, id: string) => { poolRemove(id); return poolList() })
  on(CH.wallpaperPoolClear, () => { poolClear(); return [] })
  // 本地文件夹来源:列出有多少张(不联网);换到某一张时把它复制进背景目录(内容寻址,重复的不占空间)。
  on(CH.wallpaperFolderCount, (_e, dir: string) => ({ count: folderImages(String(dir || '')).length }))
  on(CH.wallpaperFolderPick, (_e, dir: string, index: number) => {
    const files = folderImages(String(dir || ''))
    if (!files.length) return { error: '这个文件夹里没有图片' }
    const abs = files[Math.min(files.length - 1, Math.max(0, Math.floor(index)))]
    const stored = storeFolderImage(abs)
    if ('error' in stored) return stored
    return { url: stored.url, id: `local:${abs}`, name: abs.split('/').pop() ?? '本地图片', count: files.length }
  })

  // Downloadable pet packs — same public jsDelivr pipeline as wallpapers, no activation code.
  on(CH.petPackCatalog, () => petPackCatalog(wallpaperFetch()))
  on(CH.petPackPreview, (_e, item: { thumb: string }) => petPackPreview(item, wallpaperFetch()))
  on(CH.petPackInstall, (_e, petId: string, item: PetPackItem) => petPackInstall(petId, item, wallpaperFetch()))
  on(CH.growthPackInstall, (_e, petId: string, item: GrowthPackItem) => growthPackInstall(petId, item, wallpaperFetch()))

  // codex-pets.net 宠物市场(第三方社区库,插件 gating)。走同一条 proxy-first fetch 避免 CORS,但**必须带
  // 超时** —— 它是个第三方社区小站,慢/挂是常态,而 undici 的 fetch 自己没有整体超时:不设死线就是用户
  // 盯着转圈直到天荒地老。代理那一跳给更短的死线,超时即回退直连(以前只有代理"抛异常"才回退,挂起不回退)。
  const marketFetch = (timeoutMs: number) =>
    makeContentFetch(effectiveProxy(readSettings().appProxy), undefined, { timeoutMs, proxyTimeoutMs: 5_000 })   // 宠物市场跟设备走(Q4)
  on(CH.codexMarketCatalog, (_e, page: number) => codexMarketCatalog(page, marketFetch(8_000)))
  on(CH.codexMarketPreview, (_e, url: string) => codexMarketPreview(url, marketFetch(15_000)))
  on(CH.codexMarketInstall, (_e, item: CodexMarketPet) => codexMarketInstall(item, marketFetch(60_000)))

  const MAX_PINNED = 5
  on(CH.workspacesList, () => {
    const s = readSettings()
    // The legacy in-memory orchestrator run is gone; run2 runs don't surface a "live path" here.
    const livePath = undefined
    return listWorkspaces(livePath, s.pinnedWorkspaces, s.workspaceOrder)
  })
  on(CH.workspacesHomeStats, () => readHomeStats(effectiveProxy(readSettings().agentProxy)))
  on(CH.workspacesSetPinned, (_e, a: { path: string; pinned: boolean }) => {
    const s = readSettings()
    let pinned = s.pinnedWorkspaces.filter(p => p !== a.path)
    if (a.pinned) {
      if (pinned.length >= MAX_PINNED) throw new Error(`最多只能置顶 ${MAX_PINNED} 个工作区`)
      pinned = [...pinned, a.path]
    }
    writeSettings({ ...s, pinnedWorkspaces: pinned })
    // Keep every window's settings snapshot fresh so a later config:set-settings (which writes the
    // whole settings object) doesn't clobber the pins with a stale value. Mirrors workspacesSetOrder.
    broadcast(CH.settingsChanged, readSettings())
    // The legacy in-memory orchestrator run is gone; run2 runs don't surface a "live path" here.
    const livePath = undefined
    return listWorkspaces(livePath, pinned, s.workspaceOrder)
  })
  on(CH.workspacesSetOrder, (_e, a: { order: string[] }) => {
    const s = readSettings()
    writeSettings({ ...s, workspaceOrder: a.order })
    // Keep every window's settings snapshot fresh so a later config:set-settings (which writes the
    // whole settings object) doesn't clobber the manual order with a stale value.
    broadcast(CH.settingsChanged, readSettings())
    // The legacy in-memory orchestrator run is gone; run2 runs don't surface a "live path" here.
    const livePath = undefined
    return listWorkspaces(livePath, s.pinnedWorkspaces, a.order)
  })
  const wsList = () => {
    const s = readSettings()
    // The legacy in-memory orchestrator run is gone; run2 runs don't surface a "live path" here.
    const livePath = undefined
    return listWorkspaces(livePath, s.pinnedWorkspaces, s.workspaceOrder)
  }
  on(CH.workspaceArchive, (_e, path: string) => {
    cancelWorkspaceDelegates(path)   // 归档=只读封存,先停掉该工作区后台还在跑的 delegate 子代理
    stopWorkspaceChats(path)
    // 描述在 archiveWorkspaceLifecycle 里就地取自最后一个聊过的会话标题 —— 归档不再起「摘要 agent」
    // (那会在刚封存的目录里拉起一个 CLI 进程,被外部 agent 监控看见并推通知)。
    archiveWorkspaceLifecycle(path)
    broadcast(CH.workspacesChanged, {})
    return wsList()
  })
  on(CH.workspaceRestore, (_e, path: string) => {
    sealedWorkspaces.delete(path)
    restoreWorkspaceLifecycle(path)
    broadcast(CH.workspacesChanged, {})
    return wsList()
  })
  on(CH.workspaceDelete, async (_e, path: string) => {
    cancelWorkspaceDelegates(path)   // 删除前先停掉后台 delegate 子代理,避免孤儿进程仍在读/写将被删的目录
    stopWorkspaceChats(path, { removeCuLog: true })
    const r = await deleteWorkspace(path)
    broadcast(CH.workspacesChanged, {})
    return { ...r, list: wsList() }
  })
  // 移除:仅从列表移除,保留磁盘文件(可重新添加目录恢复)。
  on(CH.workspaceRemove, (_e, path: string) => {
    stopWorkspaceChats(path)
    removeWorkspaceFromList(path)
    broadcast(CH.workspacesChanged, {})
    return wsList()
  })
  // 在 Finder / 资源管理器 / 文件管理器中打开该目录。走宿主能力 —— 远程时「打开」这件事
  // 只在客户端那台机器上才有意义,daemon 那台没人看着屏幕。
  on(CH.revealPath, async (_e, path: string) => {
    const err = await caps.openPath(path)   // '' on success; non-empty error string otherwise
    return err ? { ok: false as const, error: err } : { ok: true as const }
  })
  // 用系统默认浏览器打开一个 http(s) 链接(仅放行 http/https,拒绝其它协议以免被当作命令/文件执行)。
  on(CH.openExternal, async (_e, url: string) => {
    try {
      const u = new URL(String(url))
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false as const, error: 'unsupported protocol' }
      await caps.openExternal(u.toString())
      return { ok: true as const }
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) }
    }
  })

  // ── 用外部软件打开(「打开位置」下拉) ─────────────────────────────────────────
  // Extract an app's real icon → dataURL for the dropdown (best-effort; falls back to a glyph).
  // On macOS we read the bundle's own .icns first: the host's getFileIcon returns a generic
  // placeholder (an identical blank icon for every app) on some macOS builds. caps.fileIcon stays as
  // the fallback for apps without a standalone .icns (Assets.car system apps) and for other platforms.
  const openerIcon = async (appPath: string): Promise<string | undefined> => {
    // macOS: read the bundle's own .icns first (see readMacAppIcon). Windows: getFileIcon extracts
    // the icon embedded in the .exe, which is the real per-app icon — no special case needed.
    if (process.platform === 'darwin') {
      const real = await readMacAppIcon(appPath)
      if (real) return real
    }
    return caps.fileIcon(appPath)
  }
  // 启动逻辑搬到了 openers/launch.ts(可测),并且**不再拿退出码当成败判据** ——
  // Windows 的 explorer.exe 成功时也返回 1,于是「文件夹打开了却弹框说命令出错」。
  // 见那个文件顶部的说明。
  let openersCache: DetectedOpener[] = []
  on(CH.openersDetect, async (_e, refresh?: boolean) => {
    openersCache = await detectOpeners(openerIcon, !!refresh)
    return openersCache
  })
  on(CH.openersOpen, async (_e, arg: { openerId: string; folder: string; file?: string }) => {
    let op = resolveOpener(arg.openerId, openersCache)
    // Cold cache (renderer never called detect this session) — populate once, then retry.
    if (!op) { openersCache = await detectOpeners(openerIcon, false); op = resolveOpener(arg.openerId, openersCache) }
    if (!op) return { ok: false as const, error: '未找到该软件' }
    // Lazy refresh: the app was deleted since detection — drop it from the cache + persist, and tell
    // the renderer to remove it too (removedId), instead of forcing a full rescan.
    if (!existsSync(op.appPath)) {
      openersCache = withoutOpener(openersCache, op.id)
      try { writeJsonAtomic(openersCacheFile(), { v: OPENERS_CACHE_VERSION, apps: openersCache }) } catch { /* best-effort */ }
      return { ok: false as const, error: `${op.name} 已不存在,已从列表移除`, removedId: op.id }
    }
    // Guard the TARGET path: on a fresh install a workspace is navigable before its per-project repos
    // finish cloning (or if a clone failed), so `${wsPath}/${project}` may not exist yet. Without this,
    // macOS `open` either errors with a raw English string or silently opens a near-empty folder — the
    // "新用户打不开文件" report. Give a clear localized hint instead.
    if (arg.file && !existsSync(arg.file)) {
      return { ok: false as const, error: '文件尚未就绪 —— 仓库可能还在拉取,请稍候再试' }
    }
    if (!existsSync(arg.folder)) {
      return { ok: false as const, error: '该位置尚不存在 —— 项目仓库还未拉取完成或克隆失败,请稍候或检查工作区状态' }
    }
    const cmds = buildOpenCommand(process.platform, op.openMode, op.appPath, { folder: arg.folder, file: arg.file }, op.argStyle)
    try { for (const cmd of cmds) await launchOpener(cmd); return { ok: true as const } }
    catch (e) { return { ok: false as const, error: e instanceof Error ? e.message : String(e) } }
  })
  on(CH.workspacesOpenDir, async (_e, explicitPath?: string) => {
    // 带路径 = 客户端已经用服务端目录选择器选好了(远程场景),不需要再弹本地对话框 ——
    // 也正因为如此,这个 handler 在无头 daemon 上照样能用。
    const [dir] = explicitPath ? [explicitPath] : await caps.pickPaths({ kind: 'directory' })
    if (dir) {
      const wsJson = join(dir, '.forge', 'workspace.json')
      if (existsSync(wsJson)) {
        try { const ws = JSON.parse(readFileSync(wsJson, 'utf8')); if (ws?.name) registerWorkspace(String(ws.name), dir) } catch { /* ignore malformed */ }
      }
    }
    // The legacy in-memory orchestrator run is gone; run2 runs don't surface a "live path" here.
    const livePath = undefined
    return listWorkspaces(livePath, readSettings().pinnedWorkspaces)
  })

  on(CH.configExportProjects, async () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    return caps.saveFile(`myFlowForge-projects-${stamp}.json`, JSON.stringify(readProjects(), null, 2), '导出项目配置')
  })
  // 只出内容,不落盘 —— 连着远程时由路由器接上客户端的 client:save-file(见 router.ts)。
  on(CH.configExportProjectsData, () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    return { name: `myFlowForge-projects-${stamp}.json`, content: JSON.stringify(readProjects(), null, 2), title: '导出项目配置' }
  })
  // 只落盘,不管内容从哪儿来。永远在**客户端**执行:保存对话框要弹在有人看着的那块屏幕上。
  on(CH.clientSaveFile, (_e, a: { name: string; content: string; title?: string }) =>
    caps.saveFile(String(a?.name ?? 'export.txt'), String(a?.content ?? ''), a?.title))

  // ── App debug log ───────────────────────────────────────────────────────────
  on(CH.appLogGet, () => getAppLog())
  on(CH.appLogClear, () => { clearAppLog(); return getAppLog() })
  on(CH.appLogExport, async () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    return caps.saveFile(`myFlowForge-debug-${stamp}.log`, formatAppLog(), '导出调试日志')
  })

  // Memory management (记忆面板): read/write/clear the three tiers directly. Decoupled from the
  // memory.enabled toggle — the user can always view/edit/clear stored memory regardless of the switch.
  on(CH.memoryRead, (_e, a: MemoryArg) => memoryRead(a))
  on(CH.tokenUsageAggregate, () => aggregateTokenUsage())
  on(CH.growthSignalGet, () => currentGrowthSignal())
  on(CH.memoryWrite, (_e, a: MemoryArg) => memoryWrite(a))
  on(CH.memoryClear, (_e, a: MemoryArg) => memoryClear(a))

  // 终端(PTY)。★挂在**这里**而不是宿主各自注册,是为了让它和别的方法共享同一条不变式:
  //  「方法只有一份」。它单独走 `register` 是因为要拿到完整的 `InvokeCtx`(出口 + 是谁 + 断线钩子),
  //  而上面那个 `on()` 兼容层只喂得出一个假 event。宿主想在退出时收拾 pty 就自己传一个进来。
  ;(terminal ?? createTerminalService()).register(table)

  return table
}
