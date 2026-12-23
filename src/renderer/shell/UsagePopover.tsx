import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { StatusbarUsage, UsageCredits, UsageWindow } from '@shared/plugins'

export interface UsagePopoverProps {
  /** 还没读到 / 读不到时为空 —— 弹层照样能打开,说清楚为什么,给一颗「刷新」。 */
  usage?: StatusbarUsage
  error?: string
  pending?: boolean
  onRefresh?: () => void
  children: React.ReactNode
}

export type UsageLevel = 'ok' | 'warn' | 'danger'

// 已用百分比 → 配色档位:≥95% danger,≥80% warn,其余 ok。状态栏迷你条和弹层共用这一套。
export function usageLevel(pct: number): UsageLevel {
  return pct >= 95 ? 'danger' : pct >= 80 ? 'warn' : 'ok'
}

export function pctOf(w: UsageWindow): number {
  if (!(w.limit > 0)) return 0
  return Math.min(100, Math.max(0, Math.round((w.used / w.limit) * 100)))
}

// 最吃紧的那个窗口(用量百分比最高)。没有任何窗口 → undefined。
export function peakPct(u: StatusbarUsage): number | undefined {
  const all = [u.window5h, u.weekly, ...(u.windows ?? [])].filter((w): w is UsageWindow => !!w)
  if (!all.length) return undefined
  return Math.max(...all.map(pctOf))
}

const SYMBOL: Record<string, string> = { USD: '$', CNY: '¥', RMB: '¥', EUR: '€' }
export function money(n: number, currency?: string): string {
  const sym = SYMBOL[(currency ?? 'USD').toUpperCase()] ?? `${currency} `
  return `${sym}${n.toFixed(2)}`
}

function creditsText(c: UsageCredits): string | undefined {
  if (c.unlimited) return '不限'
  if (c.used !== undefined && c.limit !== undefined) return `已用 ${money(c.used, c.currency)} / ${money(c.limit, c.currency)}`
  if (c.used !== undefined) return `已用 ${money(c.used, c.currency)}`
  if (c.balance !== undefined) return c.currency ? money(c.balance, c.currency) : `余额 ${Number.isInteger(c.balance) ? c.balance : c.balance.toFixed(2)}`
  return undefined
}

function fmtResetAt(resetAt: number): string {
  const diff = resetAt - Date.now()
  if (diff <= 0) return '即将重置'
  const h = Math.floor(diff / 3_600_000)
  const m = Math.floor((diff % 3_600_000) / 60_000)
  if (h >= 24) {
    const d = Math.floor(h / 24)
    return `${d} 天 ${h % 24} 小时后重置`
  }
  if (h > 0) return `${h} 小时 ${m} 分后重置`
  return `${m} 分后重置`
}

function UsageBar({ name, win }: { name: string; win: UsageWindow }) {
  const pct = pctOf(win)
  return (
    <div className="sbp-bar">
      <div className="sbp-brow">
        <span className="sbp-bname">{name}</span>
        <span className="sbp-bpct">{pct}%</span>
      </div>
      <div className="sbp-track">
        <div className={`sbp-fill ${usageLevel(pct)}`} style={{ width: `${pct}%` }} />
      </div>
      {win.resetAt != null && <div className="sbp-reset">{fmtResetAt(win.resetAt)}</div>}
    </div>
  )
}

function CreditsRow({ credits }: { credits: UsageCredits }) {
  const text = creditsText(credits)
  const pct = credits.pct !== undefined ? Math.round(credits.pct) : undefined
  if (text === undefined && pct === undefined) return null
  return (
    <div className="sbp-bar sbp-credits">
      <div className="sbp-brow">
        <span className="sbp-bname">{credits.unlimited ? '额度' : credits.balance !== undefined && credits.used === undefined ? '余额' : '额外额度'}</span>
        <span className="sbp-bpct">{text ?? `${pct}%`}</span>
      </div>
      {pct !== undefined && (
        <div className="sbp-track">
          <div className={`sbp-fill ${usageLevel(pct)}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  )
}

export function UsagePopover({ usage, error, pending, onRefresh, children }: UsagePopoverProps) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ bottom: number; left: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  // Outside-click / Esc / resize closes the popover (same as HostSwitcher).
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const onResize = () => setOpen(false)
    document.addEventListener('click', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('click', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [open])

  const toggle = () => {
    if (!open) {
      const r = ref.current?.getBoundingClientRect()
      // 往上弹,锚 bottom:按钮贴着窗口底边。
      if (r) setPos({ bottom: Math.max(0, window.innerHeight - r.top + 6), left: Math.max(6, r.left) })
    }
    setOpen(o => !o)
  }

  const { window5h, weekly, windows, credits, label } = usage ?? {}
  const empty = !window5h && !weekly && !windows?.length && !credits

  // ★★2026-10-07「点了没反应」:弹层原来是按钮旁边的 `position:absolute`,而 `.sb-models` 是
  //  `overflow-x:auto`(装多了能横滑,见 shell.css)—— 这会把 y 方向也变成裁剪,再加上 `.statusbar`
  //  自己的 `overflow:hidden`,往上弹的弹层**整个被裁掉**:打开了,但看不见。
  //  所以和 HostSwitcher 一样 portal 到 body、按按钮的视口矩形定位,谁也裁不到它。
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div onClick={toggle}>{children}</div>

      {open && pos && createPortal(
        <div
          className="usage-pop on"
          style={{ position: 'fixed', bottom: pos.bottom, left: pos.left }}
          onClick={(e) => e.stopPropagation()}
        >
          {label && <div className="up-label">{label}</div>}
          {window5h && <UsageBar name="5 小时限额" win={window5h} />}
          {weekly && <UsageBar name="周限额" win={weekly} />}
          {windows?.map(w => <UsageBar key={w.key} name={w.name} win={w} />)}
          {credits && <CreditsRow credits={credits} />}
          {empty && <div className="up-empty">{error ? `读不到额度:${error}` : pending ? '正在读取额度…' : '暂无用量数据'}</div>}
          {onRefresh && <button type="button" className="up-refresh" onClick={onRefresh}>刷新</button>}
        </div>,
        document.body,
      )}
    </div>
  )
}
