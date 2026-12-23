import type { ReactNode } from 'react'
import type { Settings } from '@shared/types'
import type { SettingsUpdate } from '../state/useSettings'
import { ProjectPane } from './ProjectPane'
import { AppearancePane } from './AppearancePane'
import { BackgroundPane } from './BackgroundPane'
import { NotificationsPane } from './NotificationsPane'
import { AppIconPane } from './AppIconPane'
import { ProxyPane } from './ProxyPane'
import { AgentsPane } from './AgentsPane'
import { DevicesPane } from './PhonePane'
import { WorkflowPane } from './WorkflowPane'
import { CustomStagesPane } from './CustomStagesPane'
import { HookLibraryPane } from './HookLibraryPane'
import { McpPane } from './McpPane'
import { MarketPane } from './MarketPane'
import { PetPane } from './PetPane'
import { PetMarketPane } from './PetMarketPane'
import { LoadPane } from './LoadPane'
import { PluginPane } from './PluginPane'
import { NsfwPane } from './NsfwPane'
import { SessionImportPane } from './SessionImportPane'
import { DebugLogPane } from './DebugLogPane'
import { AboutPane } from './AboutPane'
import { MemoryPane } from './MemoryPane'
import { BotPane } from './BotPane'
import { TokenUsagePane } from './TokenUsagePane'
import { ComputerUsePane } from './ComputerUsePane'
import { KeybindingsPane } from './KeybindingsPane'

/**
 * 设置的每一页长什么样 —— **主窗口里的旧弹层和独立的设置窗口共用这一份**。
 * ★从 App.tsx 原样搬出来,只把「需要主窗口状态」的几处换成 ctx 上的回调
 *  (打开某个会话、弹授权码框、记忆页要的当前工作区/会话、跳到另一页)。
 */
export interface SettingsPaneCtx {
  settings: Settings | null
  update: (p: SettingsUpdate) => void
  hostKey: string
  hostLabel: string
  config: ReturnType<typeof import('../state/useConfig').useConfig>
  hookLib: ReturnType<typeof import('../state/useHookLibrary').useHookLibrary>
  pluginsApi: ReturnType<typeof import('../state/usePlugins').usePlugins>
  globalFailed: string[]
  focusProvider: string | null
  clearFocus: () => void
  version: string
  openUnlock: () => void
  goPane: (key: string) => void
  openSession: (workspacePath: string, sessionId: string) => void
  memWsPath?: string
  memSessionId?: string
}

export function renderSettingsPane(key: string, ctx: SettingsPaneCtx): ReactNode {
  const { settings, update, hostKey, hostLabel, hookLib, pluginsApi, globalFailed, focusProvider, clearFocus, version, openUnlock, goPane, openSession, memWsPath, memSessionId } = ctx
  const { projects, workflows, customStages, providers, addProject, deleteProject, updateProjectBranch, updateProjectAlias, addWorkflow, deleteWorkflow, updateWorkflow, updateStagePrompts, updateStages, upsertCustomStage, deleteCustomStage, redetect } = ctx.config
        switch (key) {
          case 'appearance': return settings ? <AppearancePane appearance={settings.appearance} onChange={(p) => update({ appearance: p })} terminal={settings.terminal} onTerminalChange={(p) => update({ terminal: p })} /> : null
          case 'wallpaper': return settings ? <BackgroundPane appearance={settings.appearance} onChange={(p) => update({ appearance: p })} /> : null
          case 'notifications': return settings ? <NotificationsPane notifications={settings.notifications} onNotificationsChange={(p) => update({ notifications: p })} notifyEvents={settings.notifyEvents} onNotifyEventsChange={(p) => update({ notifyEvents: { ...settings.notifyEvents, ...p } })} hostLabel={hostKey === 'local' ? null : hostLabel} closeAction={settings.closeAction} onCloseActionChange={(v) => update({ closeAction: v })} onTest={() => window.forge.notifyTest()} /> : null
          case 'appIcon': return settings ? <AppIconPane appIcon={settings.appIcon} onChange={(p) => update({ appIcon: p })} /> : null
          case 'project': return <ProjectPane projects={projects} onAdd={addProject} onDelete={deleteProject} onEditBranch={updateProjectBranch} onEditAlias={updateProjectAlias} />
          case 'hosts':
          case 'phone': return settings ? <DevicesPane hostChip={settings.appearance.hostChip} onHostChipChange={(v) => update({ appearance: { hostChip: v } })} /> : null
          case 'providers': return <AgentsPane onChanged={redetect} focusProvider={focusProvider} onFocused={clearFocus} />
          case 'agents': return <ProxyPane agentProxy={settings?.agentProxy ?? ''} appProxy={settings?.appProxy ?? ''} onChange={(p) => update(p)} remoteLabel={hostKey === 'local' ? null : hostLabel} />
          case 'workflow': return <WorkflowPane workflows={workflows} providers={providers} customStages={customStages} onCreate={addWorkflow} onDelete={deleteWorkflow} onUpdateWorkflow={updateWorkflow} onUpdateStagePrompts={updateStagePrompts} onUpdateStages={updateStages} onUpsertCustomStage={upsertCustomStage} />
          case 'customStages': return <CustomStagesPane customStages={customStages} workflows={workflows} providers={providers} onUpsert={upsertCustomStage} onDelete={deleteCustomStage} />
          case 'hookLibrary': return <HookLibraryPane hooks={hookLib.hooks} onSave={hookLib.save} onDelete={hookLib.remove} onSetAll={hookLib.setAll} />
          case 'mcp': return <McpPane />
          case 'market': return <MarketPane />
          case 'loads': return <LoadPane />
          case 'pet': return settings ? <PetPane pet={settings.pet} onChange={(p) => update({ pet: { ...settings.pet, ...p } })} /> : null
          case 'petMarket': return settings ? <PetMarketPane pet={settings.pet} onChange={(p) => update({ pet: { ...settings.pet, ...p } })} /> : null
          case 'plugins': return <PluginPane plugins={pluginsApi.plugins} results={pluginsApi.results} catalog={pluginsApi.catalog} loadCatalog={pluginsApi.loadCatalog} install={pluginsApi.install} uninstall={pluginsApi.uninstall} setEnabled={pluginsApi.setEnabled} refresh={pluginsApi.refresh} installExample={pluginsApi.installExample} installError={pluginsApi.installError} creds={pluginsApi.creds} setCred={pluginsApi.setCred} />
          case 'nsfw': return settings ? <NsfwPane pet={settings.pet} nsfwInstalled={settings.nsfwInstalled ?? {}} codes={settings.nsfwCodes ?? []} onAddCode={openUnlock} onRemoveCode={(c) => { const next = (settings.nsfwCodes ?? []).filter(x => x !== c); update({ nsfwCodes: next, nsfwCode: next[next.length - 1] ?? '' }) }} onChangePet={(p) => update({ pet: { ...settings.pet, ...p } })} onChangeAppearance={(p) => update({ appearance: p })} onSetInstalled={(k, ref) => update({ nsfwInstalled: { ...(settings.nsfwInstalled ?? {}), [k]: ref } })} onDisable={() => { update({ nsfwUnlocked: false, nsfwCode: '', nsfwCodes: [] }); goPane('appearance') }} /> : null
          case 'keybindings': return settings ? <KeybindingsPane keybindings={settings.keybindings} onChange={(kb) => update({ keybindings: kb })} globalFailed={globalFailed} /> : null
          case 'computerUse': return settings ? <ComputerUsePane computerUse={settings.computerUse} keybindings={settings.keybindings} onChange={(p) => update({ computerUse: p })} /> : null
          // 「在 myFlowForge 继续」接管完:关掉设置,切到那个工作区和会话(与 onNavigateWorkspace 同法:记成这台设备的选择 + 告诉主机)
          case 'sessions': return <SessionImportPane onOpenSession={openSession} />
          case 'memory': return settings ? <MemoryPane enabled={settings.memory.enabled} onToggle={(v) => update({ memory: { enabled: v } })} wsPath={memWsPath} sessionId={memSessionId} /> : null
          case 'bot': return settings ? <BotPane config={settings.botBridge} onChange={(bb) => update({ botBridge: bb })} /> : null
          case 'debug': return <DebugLogPane perfDiagnostics={settings?.perfDiagnostics ?? false} onTogglePerfDiagnostics={(v) => update({ perfDiagnostics: v })} />
          case 'usage': return <TokenUsagePane />
          case 'about': return <AboutPane version={version} />
          default: return null
        }
}
