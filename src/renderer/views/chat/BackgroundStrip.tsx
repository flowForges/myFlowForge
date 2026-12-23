import { useEffect, useState } from 'react'
import { SubagentSpinner } from './Spinners'

type BgTask = { id: string; desc: string; since: number }

const ago = (since: number, now: number) => {
  const s = Math.max(0, Math.round((now - since) / 1000))
  if (s < 60) return `${s} 秒`
  if (s < 3600) return `${Math.floor(s / 60)} 分`
  return `${Math.floor(s / 3600)} 小时 ${Math.floor((s % 3600) / 60)} 分`
}

/**
 * 后台任务条:该会话有后台还在跑的任务时,停止按钮不再挂在输入框上(composer-bg-chip 已删) ——
 * 挂到输入框上方的吸附区,在队列条**之上**(见 WorkspaceView 的渲染顺序)。
 * ★★2026-12-23 用户:「显示后台 1 个任务在运行,但我没看到是什么后台任务,无法判断是 bug 还是真的在跑」。
 *  现在点开能看到每个任务是什么(claude 给的那句描述)、已经跑了多久。只有一个时直接写在条上。
 */
export function BackgroundStrip({ count, tasks = [], onStop }: { count: number; tasks?: BgTask[]; onStop?: () => void }) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!count) return
    const t = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(t)
  }, [count])
  if (!count) return null
  const named = tasks.filter(t => t.desc)
  const one = count === 1 && named.length === 1 ? named[0] : null
  return (
    <div className="bg-strip-wrap">
      <div className="bg-strip">
        <span className="bg-strip-ico" aria-hidden="true"><SubagentSpinner size={18} /></span>
        {one ? (
          <span className="bg-strip-t" title={one.desc}>后台:{one.desc}<span className="bg-strip-ago"> · {ago(one.since, now)}</span></span>
        ) : (
          <button type="button" className="bg-strip-t bg-strip-more" aria-expanded={open} disabled={!named.length} onClick={() => setOpen(o => !o)}>
            后台 {count} 个任务在运行{named.length ? (open ? ' ▾' : ' ▸') : ''}
          </button>
        )}
        <button className="bg-strip-stop" onClick={() => onStop?.()}><i aria-hidden="true" />停止</button>
      </div>
      {open && !one && named.length > 0 && (
        <ul className="bg-strip-list">
          {named.map(t => (
            <li key={t.id} title={t.desc}><span className="bg-strip-d">{t.desc}</span><span className="bg-strip-ago">{ago(t.since, now)}</span></li>
          ))}
        </ul>
      )}
    </div>
  )
}
