import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

type Part = { label: string; mb: number; count?: number }
type Snap = { totalMb: number; app: Part[]; children: Part[]; at: number }

export const fmt = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`)
/** 30 秒刷一次;窗口在后台时不刷(省电,看不见的数没意义)。 */
const EVERY_MS = 30_000
/** 走势线看最近多久。 */
const WINDOW_MS = 30 * 60_000
/** 色条 / 每行前面的色块,按顺序取;超出的都用最后一个(灰)。 */
const COLORS = ['var(--mem-c1)', 'var(--mem-c2)', 'var(--mem-c3)', 'var(--mem-c4)', 'var(--mem-c5)', 'var(--mem-c6)']
const colorAt = (i: number) => COLORS[Math.min(i, COLORS.length - 1)]

/**
 * 最近 30 分钟的总量采样。放在模块里而不是组件 state:状态栏重挂(切视图)不该把走势清零。
 * 只存在内存里,重启 app 从头记。
 */
const history: { at: number; mb: number }[] = []
export function pushSample(at: number, mb: number): void {
  history.push({ at, mb })
  while (history.length && history[0].at < at - WINDOW_MS) history.shift()
}
/** 仅测试用。 */
export function resetMemoryHistory(): void { history.length = 0 }

/** 把一串数画成 w×h 里的折线点。只有一个点时画成一条平线。 */
export function sparkPoints(vals: number[], w: number, h: number, pad = 1): string {
  if (!vals.length) return ''
  const v = vals.length === 1 ? [vals[0], vals[0]] : vals
  const max = Math.max(...v), min = Math.min(...v)
  const span = max - min || 1
  return v.map((x, i) => `${((i / (v.length - 1)) * w).toFixed(1)},${(h - pad - ((x - min) / span) * (h - pad * 2)).toFixed(1)}`).join(' ')
}

/** 画出来的行:空名字、不到 1 MB 的不画(截图里「它拉起的进程」下面那行空白就是这么来的)。 */
const visible = (ps: Part[]) => ps.filter(p => p.label.trim() && Math.round(p.mb) >= 1)
const sum = (ps: Part[]) => ps.reduce((a, p) => a + p.mb, 0)

const CHIP_IC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
    <rect x="5" y="5" width="14" height="14" rx="2.5" /><rect x="9" y="9" width="6" height="6" rx="1" />
    <path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3" />
  </svg>
)
const BROOM_IC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 21l7-7" /><path d="M14 4l6 6-6.5 6.5a3 3 0 0 1-4.2 0l-1.8-1.8a3 3 0 0 1 0-4.2z" /><path d="M17 3l1-1M21 7l1-1M20 3l1.5-1.5" />
  </svg>
)

/** 大数字:GB 两位小数,MB 取整。 */
function bigParts(mb: number): [string, string] {
  return mb >= 1024 ? [(mb / 1024).toFixed(2), 'GB'] : [String(Math.round(mb)), 'MB']
}

type Phase = 'idle' | 'run' | 'done' | 'fail'

/**
 * 状态栏的内存标签:芯片图标 + 总量 + 最近 30 分钟走势线。点开看分项、「释放内存」(带动效)。
 * ★没有 appMemory(旧 preload / 远程客户端精简面)就不显示。
 */
export function MemoryChip() {
  const [snap, setSnap] = useState<Snap | null>(null)
  const [, setTick] = useState(0)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ bottom: number; right: number } | null>(null)
  const [phase, setPhase] = useState<Phase>('idle')
  const [doneText, setDoneText] = useState('')
  const [shown, setShown] = useState<number | null>(null) // 动画中的大数字;null = 跟着 snap
  const [dropped, setDropped] = useState<Set<string>>(new Set())
  const [burst, setBurst] = useState<{ key: number; text: string } | null>(null)
  const ref = useRef<HTMLSpanElement>(null)
  const raf = useRef(0)
  const can = typeof window.forge?.appMemory === 'function'

  const take = useCallback((s: Snap) => { pushSample(s.at || Date.now(), s.totalMb); setSnap(s); setTick(t => t + 1) }, [])
  const load = useCallback(() => { if (can) void window.forge.appMemory().then(take).catch(() => {}) }, [can, take])
  useEffect(() => {
    if (!can) return
    load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') load() }, EVERY_MS)
    return () => clearInterval(t)
  }, [can, load])
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('.mem-pop')) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  if (!can || !snap) return null
  const level = snap.totalMb >= 6144 ? ' danger' : snap.totalMb >= 3072 ? ' warn' : ''
  const vals = history.map(h => h.mb)
  const delta = vals.length > 1 ? vals[vals.length - 1] - vals[0] : 0

  const toggle = () => {
    if (!open) {
      load()
      if (phase !== 'run') { setPhase('idle'); setDropped(new Set()) }
      const r = ref.current?.getBoundingClientRect()
      if (r) setPos({ bottom: Math.max(0, window.innerHeight - r.top + 6), right: Math.max(6, window.innerWidth - r.right) })
    }
    setOpen(o => !o)
  }

  const roll = (from: number, to: number, ms = 900) => {
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / ms)
      setShown(from + (to - from) * (1 - Math.pow(1 - k, 3)))
      if (k < 1) raf.current = requestAnimationFrame(step)
      else setShown(null)
    }
    cancelAnimationFrame(raf.current)
    raf.current = requestAnimationFrame(step)
  }

  const release = async () => {
    if (phase === 'run') return
    setPhase('run'); setDropped(new Set())
    const before = snap
    try {
      const r = await window.forge.appMemoryRelease()
      const after: Snap = await window.forge.appMemory()
      // 哪几行变少了(≥1 MB):这几行的数字闪一下绿。
      const prev = new Map([...before.app, ...before.children].map(p => [p.label, p.mb]))
      setDropped(new Set([...after.app, ...after.children].filter(p => (prev.get(p.label) ?? p.mb) - p.mb >= 1).map(p => p.label)))
      take(after)
      roll(before.totalMb, after.totalMb)
      const saved = Math.max(0, before.totalMb - after.totalMb)
      setBurst({ key: Date.now(), text: saved >= 1 ? `省下 ${fmt(saved)}` : '已清理' })
      setTimeout(() => setBurst(null), 1700)
      setDoneText(r.stopped ? `已释放 · 关了 ${r.stopped} 个空闲进程` : '已释放')
      setPhase('done')
    } catch {
      setPhase('fail')
    }
    setTimeout(() => { setPhase(p => (p === 'run' ? p : 'idle')); setDropped(new Set()) }, 3000)
  }

  const app = visible(snap.app)
  const kids = visible(snap.children)
  const all = [...app, ...kids]
  const [num, unit] = bigParts(shown ?? snap.totalMb)
  const W = 270, H = 34
  const line = sparkPoints(vals, W, H, 2)

  return (
    <span ref={ref} className="sb-mem-wrap">
      <span className={`it sb-mem${level}`} title="内存占用" onClick={toggle}>
        {CHIP_IC}
        <span className="sb-mem-v">{fmt(snap.totalMb)}</span>
        {vals.length > 1 && (
          <svg className="sb-mem-spark" viewBox="0 0 34 12" aria-hidden="true"><polyline points={sparkPoints(vals, 34, 12, 1.5)} /></svg>
        )}
      </span>
      {open && pos && createPortal(
        <div className="mem-pop usage-pop on" style={{ position: 'fixed', bottom: pos.bottom, right: pos.right }}>
          <div className="mem-ph">
            <div>
              <div className="mem-t">{CHIP_IC}内存</div>
              <div className="mem-big">{num}<small>{unit}</small></div>
            </div>
            {vals.length > 1 && (
              <div className="mem-trend">30 分钟<b className={delta <= 0 ? 'down' : 'up'}>{delta > 0 ? '+' : delta < 0 ? '−' : ''}{fmt(Math.abs(delta))}</b></div>
            )}
          </div>
          {vals.length > 1 && (
            <svg className="mem-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <path className="mem-area" d={`M0,${H} L${line.split(' ').join(' L')} L${W},${H} Z`} />
              <polyline className="mem-line" points={line} />
            </svg>
          )}
          <div className="mem-stack">
            {all.map((p, i) => <i key={`${i}-${p.label}`} style={{ flexGrow: p.mb, background: colorAt(i) }} />)}
          </div>
          <div className="mem-sec"><span>myFlowForge</span><span>{fmt(sum(app))}</span></div>
          {app.map((p, i) => <Row key={`a-${p.label}`} p={p} color={colorAt(i)} drop={dropped.has(p.label)} />)}
          {kids.length > 0 && <div className="mem-sec"><span>它拉起的</span><span>{fmt(sum(kids))}</span></div>}
          {kids.map((p, i) => <Row key={`c-${p.label}`} p={p} color={colorAt(app.length + i)} drop={dropped.has(p.label)} />)}
          <button type="button" className={`mem-btn ${phase}`} disabled={phase === 'run'} onClick={() => void release()}>
            {BROOM_IC}
            <span>{phase === 'run' ? '释放中…' : phase === 'done' ? doneText : phase === 'fail' ? '没能释放' : '释放内存'}</span>
          </button>
          {burst && (
            <div key={burst.key} className="mem-burst" aria-live="polite">
              <span className="mem-float">{burst.text}</span>
              {Array.from({ length: 10 }, (_, i) => {
                const a = Math.PI * (1 + ((i * 0.37) % 1)), r = 30 + ((i * 17) % 40)
                return <i key={i} className="mem-spk" style={{ background: colorAt(i % 5), ['--dx' as string]: `${Math.cos(a) * r}px`, ['--dy' as string]: `${Math.sin(a) * r}px` }} />
              })}
            </div>
          )}
        </div>,
        document.body,
      )}
    </span>
  )
}

function Row({ p, color, drop }: { p: Part; color: string; drop: boolean }) {
  return (
    <div className={`mem-row${drop ? ' drop' : ''}`}>
      <span className="mem-dot" style={{ background: color }} />
      <span className="mem-l">{p.label}{p.count && p.count > 1 ? <em>×{p.count}</em> : null}</span>
      <span className="mem-v">{fmt(p.mb)}</span>
    </div>
  )
}
