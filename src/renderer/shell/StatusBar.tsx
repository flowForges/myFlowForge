import './shell.css'
import './logcon.css'
import type { ProviderInfo } from '@shared/types'
import type { StatusbarUsage } from '@shared/plugins'
import { getBuiltinProvider } from '@shared/providerCatalog'
import { MemoryChip } from './MemoryChip'
import { UsagePopover, money, peakPct, usageLevel } from './UsagePopover'
import { agentIcon } from '../components/AgentLogo'
import { HostSwitcher } from './HostSwitcher'
import type { HostDisplay } from '@shared/remote/hostView'

export interface SbLogProps {
  open: boolean
  live: boolean
  has: boolean
  onToggle: () => void
}

export interface SbTermProps {
  open: boolean
  onToggle: () => void
}

export interface SbHostProps {
  /** 这枚按钮显示成什么样。★是**按钮**的设置,不是某台主机的 —— 切主机不改变它。 */
  display: HostDisplay
  onOpenHosts: () => void
}

export interface StatusBarProps {
  providers: ProviderInfo[]
  sbLog?: SbLogProps
  sbTerm?: SbTermProps
  sbHost?: SbHostProps
  usageByProvider?: Record<string, StatusbarUsage>
  /** 装了额度插件的 provider(有它就一定能点开看,哪怕还没读到 / 读不到)。 */
  usageStatusByProvider?: Record<string, { pluginId: string; error?: string; pending?: boolean }>
  onRefreshUsage?: (pluginId: string) => void
  /** 有额度时也显示代理名字(默认 false:点 + 图标 + 额度,名字放进悬停提示)。 */
  showAgentNames?: boolean
  update?: {
    currentVersion: string
    hasUpdate: boolean
    updateVersion?: string
    checking: boolean
    uptodate: boolean
    checkFailed: boolean
    checkError?: string | null
    onCheck: () => void
    onOpenUpgrade: () => void
  }
}

export function StatusBar({ providers, sbLog, sbTerm, sbHost, usageByProvider, usageStatusByProvider, onRefreshUsage, showAgentNames, update }: StatusBarProps) {
  return (
    <div className="statusbar">
      {/* Model indicators — only providers actually detected on this machine */}
      <div className="sb-models">
        {providers.filter(p => p.installed).map(p => {
          const meta = getBuiltinProvider(p.id)
          const bg = meta?.brandBg ?? 'var(--surface)'
          const color = meta?.brandColor ?? 'var(--fg-2)'
          const icon = agentIcon(p.id, meta?.glyph ?? p.displayName.slice(0, 1).toUpperCase())
          const usage = usageByProvider?.[p.id]
          const peak = usage ? peakPct(usage) : undefined
          // 没有时间窗口、只有余额的(DeepSeek 按量计费):直接显示余额
          const balance = peak === undefined && usage?.credits?.balance !== undefined && usage.credits.currency
            ? money(usage.credits.balance, usage.credits.currency) : undefined
          const pillContent = (
            <>
              <span className="d" />
              <span className="mc-logo-sm" style={{ background: bg, color, fontWeight: 700 }}>
                {icon}
              </span>
              {/* 名字要么都显示、要么都不显示 —— 有的有有的没有,一排看着是乱的 */}
              {showAgentNames && <span className="sb-mname">{p.displayName}</span>}
              {balance && <span className="sb-usage ok"><span className="sb-upct">{balance}</span></span>}
              {peak !== undefined && (
                <span className={`sb-usage ${usageLevel(peak)}`}>
                  <span className="sb-ubar"><span className="sb-ufill" style={{ width: `${peak}%` }} /></span>
                  <span className="sb-upct">{peak}%</span>
                </span>
              )}
            </>
          )
          const st = usageStatusByProvider?.[p.id]
          return usage || st
            ? (
              <UsagePopover key={p.id} usage={usage} error={st?.error} pending={st?.pending}
                onRefresh={st && onRefreshUsage ? () => onRefreshUsage(st.pluginId) : undefined}>
                <button className="sb-model" title={p.displayName}>{pillContent}</button>
              </UsagePopover>
            )
            : (
              <button key={p.id} className="sb-model" title={p.displayName}>
                {pillContent}
              </button>
            )
        })}
      </div>

      {/* Right side: log button + branch + context */}
      <div className="sb-right">
        {/* ★主机排在最左 —— 它是「这些东西属于哪台机器」,统辖右边所有的东西(终端开在哪台、
            日志是谁的、版本是谁的)。读的顺序就是包含关系的顺序。 */}
        {sbHost && <HostSwitcher display={sbHost.display} onOpenHosts={sbHost.onOpenHosts} />}
        {/* Terminal toggle button */}
        {sbTerm && (
          <button className={`sb-log${sbTerm.open ? ' on' : ''}`} title="终端 (⌃`)" onClick={sbTerm.onToggle}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="4 7 9 12 4 17"/><line x1="12" y1="17" x2="20" y2="17"/></svg>
            终端
          </button>
        )}
        {/* Live log toggle button */}
        {sbLog && (
          <button
            className={`sb-log${sbLog.live ? ' live' : ''}${sbLog.has ? ' has' : ''}${sbLog.open ? ' on' : ''}`}
            title="实时日志"
            onClick={sbLog.onToggle}
          >
            <span className="lg-dot" />
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="4 7 9 12 4 17" />
              <line x1="12" y1="17" x2="20" y2="17" />
            </svg>
            实时日志
          </button>
        )}

        <MemoryChip />
        {update && (
          <span
            className={'it sb-ver' + (update.checkFailed ? ' failed' : '')}
            title={update.checkFailed ? `检查更新失败:无法连接 GitHub(可在设置里配置代理),点击重试${update.checkError ? `\n原因:${update.checkError}` : ''}` : '点击检查更新'}
            onClick={update.onCheck}
          >
            {update.checking ? '检查中…'
              : update.checkFailed ? '检查失败'
              : update.uptodate ? '已是最新'
              : `Forge v${update.currentVersion}`}
          </span>
        )}
        {update?.hasUpdate && (
          <span className="sb-update show" onClick={update.onOpenUpgrade}>
            <span className="dot" />新版本 v{update.updateVersion}
          </span>
        )}
      </div>
    </div>
  )
}
