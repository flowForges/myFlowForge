import { useCallback, useEffect, useState } from 'react'
import { SettingsModal } from './SettingsModal'
import { UnlockModal } from './UnlockModal'
import { renderSettingsPane } from './renderSettingsPane'
import { useSettings } from '../state/useSettings'
import { useConfig } from '../state/useConfig'
import { useHookLibrary } from '../state/useHookLibrary'
import { useHost } from '../state/useHostKey'
import { usePlugins } from '../state/usePlugins'
import { useUpdate } from '../state/useUpdate'
import { applyTheme } from '../theme/applyTheme'
import { useWallpaperPalette } from '../theme/wallpaperSample'
import { PET_MARKET_PLUGIN_ID } from '@shared/codexPetMarket'

/**
 * 独立的设置窗口(index.html?win=settings)。
 * ★它和主窗口共用同一份主进程、同一份设置:这里改的东西经 settingsChanged 广播回主窗口,反之亦然。
 * ★需要主窗口状态的几件事走 IPC:打开某个会话、弹授权码框;记忆页要的「当前工作区 / 会话」由主窗口推过来。
 * ★连着远程主机时主进程的路由对所有窗口生效 —— 这里改的 host 那一半设置照样落到那台机器上。
 *  切主机时整棵树按 hostKey 重挂(和主窗口同一个做法),免得留着上一台机器的数据。
 */
export function SettingsWindow() {
  const { key: hostKey } = useHost()
  return <SettingsWindowBody key={hostKey} />
}

function SettingsWindowBody() {
  const q = new URLSearchParams(window.location.search)
  const [pane, setPane] = useState(q.get('pane') || 'appearance')
  const [focusProvider, setFocusProvider] = useState<string | null>(q.get('focus'))
  // SettingsModal 只在 closed→open 时采用 initialPane;跳页时让它重挂一次。
  const [navSeq, setNavSeq] = useState(0)
  const { settings, update } = useSettings()
  const config = useConfig()
  const hookLib = useHookLibrary()
  const pluginsApi = usePlugins()
  const updateCtx = useUpdate()
  const { key: hostKey, label: hostLabel } = useHost()
  const [globalFailed, setGlobalFailed] = useState<string[]>([])
  const [ctx, setCtx] = useState<{ wsPath?: string; sessionId?: string }>({})
  const [unlockOpen, setUnlockOpen] = useState(false)

  useEffect(() => {
    void window.forge.getShortcutStatus?.().then(s => setGlobalFailed(s?.failed ?? []))
    const off = window.forge.onShortcutStatus?.((s) => setGlobalFailed(s?.failed ?? []))
    return () => { off?.() }
  }, [])
  useEffect(() => {
    void window.forge.mainContextGet?.().then(setCtx).catch(() => {})
    return window.forge.onMainContext?.(setCtx)
  }, [])
  useEffect(() => window.forge.onSettingsNavigate?.((nav) => {
    if (nav.pane) setPane(nav.pane)
    if (nav.focusProvider) setFocusProvider(nav.focusProvider)
    setNavSeq(n => n + 1)
  }), [])

  // 外观:和主窗口同一套 applyTheme(设置窗口跟着主题、皮肤、壁纸配色一起变)。
  const wallpaperPalette = useWallpaperPalette(settings?.appearance, { always: true })
  useEffect(() => {
    if (!settings) return
    document.documentElement.dataset.win = 'settings'
    applyTheme(settings.appearance, wallpaperPalette)
  }, [settings, wallpaperPalette])

  // Esc / ⌘, 关掉这个窗口(主窗口里 ⌘, 是开关设置,这里保持同一个手感)。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); window.close() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const goPane = useCallback((k: string) => { setPane(k); setNavSeq(n => n + 1) }, [])

  return (
    <>
      <SettingsModal
        key={navSeq}
        standalone
        open
        onClose={() => window.close()}
        initialPane={pane}
        showNsfw={!!settings?.nsfwUnlocked}
        showPetMarket={pluginsApi.plugins.some(p => p.id === PET_MARKET_PLUGIN_ID && p.enabled)}
        renderPane={(key) => renderSettingsPane(key, {
          settings, update, hostKey, hostLabel, config, hookLib, pluginsApi, globalFailed, focusProvider,
          clearFocus: () => setFocusProvider(null),
          version: updateCtx.currentVersion,
          openUnlock: () => setUnlockOpen(true),
          goPane,
          openSession: (workspacePath, sessionId) => { void window.forge.mainOpenSession?.({ workspacePath, sessionId }) },
          memWsPath: ctx.wsPath,
          memSessionId: ctx.sessionId,
        })}
      />
      {unlockOpen && <UnlockModal onClose={() => setUnlockOpen(false)} onUnlock={(code) => {
        const cur = settings?.nsfwCodes ?? []
        const next = cur.includes(code) ? cur : [...cur, code]
        update({ nsfwUnlocked: true, nsfwCodes: next, nsfwCode: code })
        setUnlockOpen(false)
        goPane('nsfw')
      }} />}
    </>
  )
}
