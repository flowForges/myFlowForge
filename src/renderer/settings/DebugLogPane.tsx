import { useEffect, useRef, useState } from 'react'
import type { AppLogEntry, LogLevel } from '@shared/types'
import { fmtMsgTimeFull } from '@shared/relTime'
import './debugLog.css'

const LEVELS: { key: LogLevel | 'all'; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'error', label: '错误' },
  { key: 'warn', label: '警告' },
  { key: 'info', label: '信息' },
  { key: 'debug', label: '调试' },
]
const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const MAX = 3000

export function filterByScope(entries: AppLogEntry[], scope: string | null): AppLogEntry[] {
  return scope ? entries.filter(e => e.scope === scope) : entries
}

interface DebugLogPaneProps {
  perfDiagnostics?: boolean
  onTogglePerfDiagnostics?: (v: boolean) => void
}

export function DebugLogPane({ perfDiagnostics = false, onTogglePerfDiagnostics }: DebugLogPaneProps = {}) {
  const [entries, setEntries] = useState<AppLogEntry[]>([])
  const [level, setLevel] = useState<LogLevel | 'all'>('all')
  const [scopeFilter, setScopeFilter] = useState<string | null>(null)
  const [autoScroll, setAutoScroll] = useState(true)
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState<string | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const reload = () => { void window.forge.appLogGet().then(setEntries) }

  useEffect(() => {
    reload()
    const off = window.forge.onAppLogEvent((e) => setEntries(prev => {
      const next = prev.length >= MAX ? [...prev.slice(prev.length - MAX + 1), e] : [...prev, e]
      return next
    }))
    return () => { off() }
  }, [])

  useEffect(() => {
    if (autoScroll && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [entries, autoScroll, level])

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 1600) }

  const onExport = async () => {
    const r = await window.forge.appLogExport()
    if (r.ok) flash('已导出到 ' + r.path)
    else if (!r.canceled) flash('导出失败：' + (r.error ?? '未知错误'))
  }
  const onClear = async () => { setEntries(await window.forge.appLogClear()) }
  const onCopyAll = () => {
    const text = shown.map(fmt).join('\n')
    void navigator.clipboard?.writeText(text)
    flash('已复制 ' + shown.length + ' 行')
  }

  // Distinct scopes actually present (claude/codex/qoder/perf/…), so a noisy scope (e.g. a codex
  // session spamming 无回复) can be filtered out to find another provider's entries.
  const scopes = [...new Set(entries.map(e => e.scope).filter(Boolean))].sort()
  const scoped = filterByScope(entries, scopeFilter)
  const leveled = level === 'all' ? scoped : scoped.filter(e => RANK[e.level] >= RANK[level as LogLevel])
  const q = query.trim().toLowerCase()
  // 搜索:消息、详情、来源都算(不分大小写)
  const shown = q ? leveled.filter(e => `${e.msg}\n${e.detail ?? ''}\n${e.scope}`.toLowerCase().includes(q)) : leveled
  const errs = entries.filter(e => e.level === 'error').length

  return (
    <div className="set-group debug-log-pane">
      <div className="dl-head">
        <div>
          <h4>调试日志</h4>
          <label className="dl-auto" style={{ marginTop: 6 }}>
            <input
              type="checkbox"
              checked={perfDiagnostics}
              onChange={e => onTogglePerfDiagnostics?.(e.target.checked)}
            />
            主进程卡顿监控(重启后生效)
          </label>
        </div>
        <div className="dl-actions">
          <button className="set-btn" onClick={reload}>刷新</button>
          <button className="set-btn" onClick={onCopyAll} disabled={!shown.length}>复制</button>
          <button className="set-btn" onClick={onExport} disabled={!entries.length}>导出日志</button>
          <button className="set-btn danger" onClick={onClear} disabled={!entries.length}>清空</button>
        </div>
      </div>

      <div className="dl-bar">
        <div className="dl-filters">
          {LEVELS.map(l => (
            <button key={l.key} className={'dl-fch' + (level === l.key ? ' on' : '')} onClick={() => setLevel(l.key)}>{l.label}</button>
          ))}
          {scopes.map(sc => (
            <button key={sc} className={'dl-fch' + (scopeFilter === sc ? ' on' : '')} onClick={() => setScopeFilter(scopeFilter === sc ? null : sc)}>{sc === 'perf' ? '性能' : sc}</button>
          ))}
        </div>
        <input className="dl-search" type="search" placeholder="搜索日志" spellCheck={false} value={query}
          onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
        <span className="dl-stat">{shown.length} 条{errs ? ` · ${errs} 错误` : ''}</span>
        <label className="dl-auto"><input type="checkbox" checked={autoScroll} onChange={e => setAutoScroll(e.target.checked)} />自动滚动</label>
      </div>

      <div className="dl-body" ref={bodyRef}>
        {shown.length === 0 ? (
          <div className="proj-empty">{q ? `没有包含「${query.trim()}」的日志` : '暂无日志'}</div>
        ) : (
          shown.map((e, i) => (
            <div key={i} className={'dl-line lv-' + e.level}>
              <span className="dl-ts" title={fmtMsgTimeFull(e.ts)}>{tsClock(e.ts)}</span>
              <span className={'dl-lv lv-' + e.level}>{e.level}</span>
              <span className="dl-scope">{e.scope}</span>
              <span className="dl-msg"><Hl text={e.msg} q={q} /></span>
              {e.detail ? <pre className="dl-detail"><Hl text={e.detail} q={q} /></pre> : null}
            </div>
          ))
        )}
      </div>
      {toast ? <div className="dl-toast">{toast}</div> : null}
    </div>
  )
}

function tsClock(ts: string): string {
  const d = new Date(ts)
  if (isNaN(d.getTime())) return ts.slice(11, 19)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function fmt(e: AppLogEntry): string {
  const base = `${fmtMsgTimeFull(e.ts) || e.ts} [${e.level}] [${e.scope}] ${e.msg}`
  return e.detail ? `${base}\n    ${e.detail.replace(/\n/g, '\n    ')}` : base
}

/** 把命中的那几段标出来(不分大小写)。 */
function Hl({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const low = text.toLowerCase()
  const out: React.ReactNode[] = []
  let i = 0
  for (let at = low.indexOf(q); at >= 0; at = low.indexOf(q, i)) {
    if (at > i) out.push(text.slice(i, at))
    out.push(<mark key={at}>{text.slice(at, at + q.length)}</mark>)
    i = at + q.length
  }
  out.push(text.slice(i))
  return <>{out}</>
}
