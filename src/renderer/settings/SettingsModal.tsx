import { useEffect, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { SETTINGS_DEFAULT, clampOffset, clampSize, parseSize, type Offset, type Size } from './settingsFrame'

const SIZE_KEY = 'settingsSize'
type Edge = 'e' | 's' | 'se'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  renderPane: (key: string) => ReactNode
  initialPane?: string
  // The gated NSFW pane's nav entry only shows once unlocked (hidden by default).
  showNsfw?: boolean
  // 宠物市场页:仅当「codex 宠物市场」官方插件已启用时才显示(同 showNsfw 的 gating 套路)。
  showPetMarket?: boolean
  /** 独立窗口里:铺满整个窗口,不画遮罩、不能自己拖拽/缩放(那是系统窗口的事)。 */
  standalone?: boolean
}

interface NavEntry {
  key: string
  label: string
  icon: ReactNode
}

const NAV: NavEntry[] = [
  {
    key: 'appearance',
    label: '外观',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="5" />
        <path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
      </svg>
    ),
  },
  {
    key: 'wallpaper',
    label: '壁纸背景',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <circle cx="8.5" cy="9" r="1.5" />
        <path d="M21 15l-5-5L5 18" />
      </svg>
    ),
  },
  {
    key: 'notifications',
    label: '通知',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.7 21a2 2 0 0 1-3.4 0" />
      </svg>
    ),
  },
  {
    key: 'project',
    label: '项目设置',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
      </svg>
    ),
  },
  {
    key: 'appIcon',
    label: '应用图标',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="4" y="4" width="16" height="16" rx="5" />
        <path d="M12 7c0 4-.2 7-.3 10M12 7c-2.1 2.3-4.1 4.4-6.2 5.1M12 7c2.1 2.3 4.2 4.4 6.5 5.1" />
        <circle cx="12" cy="7" r="1.7" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: 'keybindings',
    label: '快捷键',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" />
      </svg>
    ),
  },
  {
    key: 'workflow',
    label: '工作流',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="5" cy="6" r="2.4" />
        <circle cx="5" cy="18" r="2.4" />
        <circle cx="19" cy="12" r="2.4" />
        <path d="M7.4 6H13a3 3 0 0 1 3 3v.5M7.4 18H13a3 3 0 0 0 3-3v-.5" />
      </svg>
    ),
  },
  {
    key: 'customStages',
    label: '自定义阶段',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="6" height="6" rx="1.5" />
        <rect x="15" y="4" width="6" height="6" rx="1.5" />
        <rect x="9" y="14" width="6" height="6" rx="1.5" />
        <path d="M6 10v2a2 2 0 0 0 2 2h1M18 10v2a2 2 0 0 1-2 2h-1" />
      </svg>
    ),
  },
  {
    key: 'hookLibrary',
    label: 'Hook 库',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M20.5 11H19V7a2 2 0 0 0-2-2h-4V3.5a2.5 2.5 0 0 0-5 0V5H4a2 2 0 0 0-2 2v3.8h1.5a2.6 2.6 0 0 1 0 5.2H2V20a2 2 0 0 0 2 2h3.8v-1.5a2.6 2.6 0 0 1 5.2 0V22H17a2 2 0 0 0 2-2v-4h1.5a2.5 2.5 0 0 0 0-5z" />
      </svg>
    ),
  },
  {
    // ★2026-09-05:这一格原来是「Skill」。它和「加载项」重复(那边扫的就是全局 skill/rule/MCP,
    //  而且更全),而 MCP **需要一个能点的地方**(授权)。所以位置给了 MCP,Skill 那页删掉。
    key: 'mcp',
    label: 'MCP',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0V8zM12 18v4" />
      </svg>
    ),
  },
  {
    // 2026-09-05:CLI 自己的插件市场(claude 302 个 / codex 76 个可装)。★和下面那个「插件」
    // (这个 app 自己的定时任务插件)不是一回事,所以标签叫「技能市场」。
    key: 'market',
    label: '技能市场',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M3 9l1.5-5h15L21 9M3 9h18M3 9v10a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V9M9 13h6" />
      </svg>
    ),
  },
  {
    key: 'loads',
    label: '加载项',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 5h16M4 12h16M4 19h16" />
        <circle cx="8" cy="5" r="1.7" fill="currentColor" stroke="none" />
        <circle cx="14" cy="12" r="1.7" fill="currentColor" stroke="none" />
        <circle cx="10" cy="19" r="1.7" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    // ★★2026-12-22:「共享本机」和「远程主机」合成一页「多设备」(用户:配置成本太高)。
    //  `phone` 这个 key 仍然能打开它(App.tsx 里两个 case 落到同一页),老的跳转不会断。
    key: 'hosts',
    label: '多设备',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="7" rx="1.6" />
        <rect x="3" y="13" width="18" height="7" rx="1.6" />
        <circle cx="7" cy="7.5" r="1" fill="currentColor" stroke="none" />
        <circle cx="7" cy="16.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: 'providers',
    label: '编码代理',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="3" y="4" width="18" height="14" rx="2" />
        <polyline points="7 9 9.5 11.5 7 14" />
        <line x1="12.5" y1="14" x2="16" y2="14" />
      </svg>
    ),
  },
  {
    key: 'agents',
    // ★这一页管的是**网络代理**(agent 出口 / app 自身),原来叫「终端代理」,和「编码代理」只差两个字,
    //  人会以为是另一种 agent。
    label: '网络代理',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </svg>
    ),
  },
  {
    key: 'pet',
    label: '宠物',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M12 4c5 0 8 3.4 8 9 0 5.6-3 8-8 8s-8-2.4-8-8c0-5.6 3-9 8-9Z" />
        <circle cx="9.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="14.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    ),
  },
  {
    key: 'petMarket',
    label: '宠物市场',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 8h16l-1 11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z" />
        <path d="M8.5 8a3.5 3.5 0 0 1 7 0" />
      </svg>
    ),
  },
  {
    key: 'plugins',
    label: '插件',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M12 2l2 4h4l-3 3 1 4-4-2-4 2 1-4-3-3h4z" />
        <path d="M9 15l-4 4M15 15l4 4" />
      </svg>
    ),
  },
  {
    key: 'sessions',
    label: '原生会话',
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 5h18M3 12h18M3 19h18"/></svg>
    ),
  },
  {
    key: 'memory',
    label: '记忆',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9.5 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 3 3 2.5 2.5 0 0 0 2.5-2.5V6.5A2.5 2.5 0 0 0 9.5 4z" /><path d="M12 6.5A2.5 2.5 0 0 1 14.5 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-3 3 2.5 2.5 0 0 1-2.5-2.5" /></svg>
    ),
  },
  {
    key: 'bot',
    label: '机器人',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="8" width="16" height="12" rx="2" /><path d="M12 8V4M9 3h6" /><circle cx="9" cy="13" r="1.2" fill="currentColor" stroke="none" /><circle cx="15" cy="13" r="1.2" fill="currentColor" stroke="none" /><path d="M9 17h6" /></svg>
    ),
  },
  {
    key: 'computerUse',
    label: '电脑操作',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4M9 8l5 3-2 .8-.8 2z" /></svg>
    ),
  },
  {
    key: 'debug',
    label: '调试日志',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 3h6M12 3v4M6.5 9a5.5 5.5 0 0 1 11 0v4a5.5 5.5 0 0 1-11 0z" /><path d="M3 13h3.5M17.5 13H21M4 7l2.5 1.5M20 7l-2.5 1.5M4 19l2.6-1.6M20 19l-2.6-1.6" /></svg>
    ),
  },
  {
    key: 'usage',
    label: 'Token 用量',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 3v18h18" /><rect x="7" y="12" width="3" height="6" rx="1" /><rect x="12" y="8" width="3" height="10" rx="1" /><rect x="17" y="5" width="3" height="13" rx="1" /></svg>
    ),
  },
  {
    key: 'about',
    label: '关于',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>
    ),
  },
  {
    key: 'nsfw',
    label: '扩展内容',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="11" width="18" height="10" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
    ),
  },
]

/**
 * ★★2026-12-22 整理(用户:设置太散,24 个平铺的条目)。分五组,关系紧的合成一页、页内用标签切:
 *  外观(外观 / 壁纸 / 应用图标)、工作流(工作流 / 自定义阶段 / Hook 库)、
 *  能力扩展(MCP / 技能市场 / 加载项 / 插件)、宠物(宠物 / 宠物市场)、用量与日志(Token 用量 / 调试日志)。
 *  多设备在这之前已经合过(共享本机 + 远程主机)。
 * ★每个子页的 key 一个没改:`setSettingsPane('plugins')` 这类老跳转照样能到,只是落在父页的那个标签上。
 */
interface NavItem { key: string; label?: string; tabs?: string[] }
const GROUPS: { title: string; items: NavItem[] }[] = [
  { title: '通用', items: [
    { key: 'appearance', tabs: ['appearance', 'wallpaper', 'appIcon'] },
    { key: 'notifications' },
    { key: 'keybindings' },
    { key: 'agents' },
    { key: 'project' },
  ] },
  { title: '智能体', items: [
    { key: 'providers' },
    { key: 'workflow', tabs: ['workflow', 'customStages', 'hookLibrary'] },
    { key: 'mcp', label: '能力扩展', tabs: ['mcp', 'market', 'loads', 'plugins'] },
    { key: 'memory' },
    { key: 'sessions' },
    { key: 'computerUse' },
  ] },
  { title: '连接', items: [
    { key: 'hosts' },
    { key: 'bot' },
  ] },
  { title: '个性', items: [
    { key: 'pet', tabs: ['pet', 'petMarket'] },
    { key: 'nsfw' },
  ] },
  { title: '其他', items: [
    { key: 'usage', label: '用量与日志', tabs: ['usage', 'debug'] },
    { key: 'about' },
  ] },
]
/** 叶子 key → 它所在的那一项(父页)。 */
const PARENT: Record<string, string> = {}
for (const g of GROUPS) for (const it of g.items) for (const k of it.tabs ?? [it.key]) PARENT[k] = it.key
export const settingsParentOf = (key: string): string => PARENT[key] ?? key

export function SettingsModal({ open, onClose, renderPane, initialPane, showNsfw, showPetMarket, standalone }: SettingsModalProps) {
  const mac = ((window as unknown as { forge?: { platform?: string } }).forge?.platform ?? 'darwin') === 'darwin'
  const nav = NAV.filter(n => (n.key !== 'nsfw' || showNsfw) && (n.key !== 'petMarket' || showPetMarket) && (n.key !== 'computerUse' || mac))
  const byKey = new Map(nav.map(n => [n.key, n]))
  const groups = GROUPS.map(g => ({
    title: g.title,
    items: g.items
      .map(it => ({ ...it, tabs: (it.tabs ?? [it.key]).filter(k => byKey.has(k)) }))
      .filter(it => it.tabs.length > 0 && byKey.has(it.key)),
  })).filter(g => g.items.length > 0)
  const [active, setActive] = useState(initialPane ?? 'appearance')
  const prevOpenRef = useRef(open)
  useEffect(() => {
    const wasOpen = prevOpenRef.current
    prevOpenRef.current = open
    if (open && !wasOpen) {
      // false → true transition: reset active pane to the requested initialPane
      setActive(initialPane ?? 'appearance')
    }
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, initialPane])

  // Active-pane liveness: if the currently selected pane disappears from the nav while the modal stays
  // open (e.g. user disables the NSFW extension → showNsfw flips false → the 'nsfw' nav item is filtered
  // out), the right pane would otherwise keep rendering the now-hidden pane. Fall back to the first
  // visible nav item. `initialPane`/App-level state can't fix this since `active` is internal + only
  // synced on a closed→open transition.
  useEffect(() => {
    if (open && !nav.some(n => n.key === active)) setActive(nav[0]?.key ?? 'appearance')
  }, [open, showNsfw, showPetMarket, active])

  // Movable + resizable window. Size is remembered; position re-centres on every open.
  const overlayRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<Size>(() => { try { return parseSize(localStorage.getItem(SIZE_KEY)) ?? SETTINGS_DEFAULT } catch { return SETTINGS_DEFAULT } })
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 })
  const viewport = () => ({ vw: overlayRef.current?.clientWidth || window.innerWidth, vh: overlayRef.current?.clientHeight || window.innerHeight })
  useEffect(() => {
    if (!open) return
    setOffset({ x: 0, y: 0 })
    const { vw, vh } = viewport()
    setSize(s => clampSize(s, vw, vh))
  }, [open])
  useEffect(() => {
    if (!open) return
    const onResize = () => {
      const { vw, vh } = viewport()
      setSize(s => { const n = clampSize(s, vw, vh); setOffset(o => clampOffset(o, n, vw, vh)); return n })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [open])

  const startMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const sx = e.clientX, sy = e.clientY, o0 = offset
    const move = (ev: PointerEvent) => {
      const { vw, vh } = viewport()
      setOffset(clampOffset({ x: o0.x + ev.clientX - sx, y: o0.y + ev.clientY - sy }, size, vw, vh))
    }
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const startResize = (edge: Edge) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const sx = e.clientX, sy = e.clientY, s0 = size, o0 = offset
    let last = s0
    const move = (ev: PointerEvent) => {
      const { vw, vh } = viewport()
      const n = clampSize({ w: edge === 's' ? s0.w : s0.w + ev.clientX - sx, h: edge === 'e' ? s0.h : s0.h + ev.clientY - sy }, vw, vh)
      // The window is centred, so growing it moves both edges; shift by half the change to keep the top-left corner still.
      last = n
      setSize(n)
      setOffset(clampOffset({ x: o0.x + (n.w - s0.w) / 2, y: o0.y + (n.h - s0.h) / 2 }, n, vw, vh))
    }
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up)
      try { localStorage.setItem(SIZE_KEY, JSON.stringify(last)) } catch { /* storage full / disabled */ }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const navEl = groups.map(g => (
              <div className="set-nav-group" key={g.title}>
                <div className="set-nav-h">{g.title}</div>
                {g.items.map(it => {
                  const n = byKey.get(it.key)!
                  const on = settingsParentOf(active) === it.key
                  return (
                    <button key={it.key} className={on ? 'on' : undefined} data-set={it.key}
                      onClick={() => { if (!on) setActive(it.key) }}>
                      {n.icon}
                      {it.label ?? n.label}
                    </button>
                  )
                })}
              </div>
            ))
  const tabsEl = (() => {
              const parent = groups.flatMap(g => g.items).find(it => it.key === settingsParentOf(active))
              if (!parent || parent.tabs.length < 2) return null
              return (
                <div className="set-tabs" role="tablist">
                  {parent.tabs.map(k => (
                    <button key={k} role="tab" aria-selected={k === active} className={k === active ? 'on' : undefined}
                      data-tab={k} onClick={() => setActive(k)}>{byKey.get(k)!.label}</button>
                  ))}
                </div>
              )
            })()

  if (standalone) {
    return (
      <div className="settings settings-standalone">
        {/* 顶栏只当拖拽区(macOS 红绿灯在它左边);关闭用系统的。 */}
        <div className="set-head set-head-drag"><span className="set-title">设置</span></div>
        <div className="set-body">
          <nav className="set-nav">{navEl}</nav>
          <div className="set-pane on" id={`set-${active}`}>{tabsEl}{renderPane(active)}</div>
        </div>
      </div>
    )
  }
  return (
    <div
      className={`settings-overlay${open ? ' on' : ''}`}
      id="settingsOverlay"
      ref={overlayRef}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        className="settings"
        style={{ width: size.w, height: size.h, maxWidth: 'none', maxHeight: 'none', flex: '0 0 auto', transform: `translate(${offset.x}px, ${offset.y}px)` }}
      >
        <div className="set-head" onPointerDown={startMove}>
          <button className="set-back" id="setBack" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="19" y1="12" x2="5" y2="12" />
              <polyline points="12 19 5 12 12 5" />
            </svg>
            返回
          </button>
          <span className="set-title">设置</span>
          <button className="set-x" id="setClose" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <div className="set-body">
          <nav className="set-nav">{navEl}</nav>
          <div className="set-pane on" id={`set-${active}`}>
            {tabsEl}
            {renderPane(active)}
          </div>
        </div>
        <div className="set-resize set-resize-e" onPointerDown={startResize('e')} />
        <div className="set-resize set-resize-s" onPointerDown={startResize('s')} />
        <div className="set-resize set-resize-se" onPointerDown={startResize('se')} />
      </div>
    </div>
  )
}
