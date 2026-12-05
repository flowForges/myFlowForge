import { useEffect, useState, type ReactNode } from 'react'
import type { Attachment, ChangeItem } from '@shared/types'

// 右侧「概览」的几张卡片(2026-12 改版):弱卡片(只有一圈淡边,沿用 .ic-card),内容只留常看的。

const COPY_IC = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
const BRANCH_IC = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="6" y1="3" x2="6" y2="15" /><circle cx="18" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M18 9a9 9 0 0 1-9 9" /></svg>
const CHEV_IC = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><polyline points="9 6 15 12 9 18" /></svg>

/** /Users/me/x → ~/x(macOS / Linux / Windows 的用户目录) */
export function tildePath(p: string): string {
  return p.replace(/^\/Users\/[^/]+(?=\/|$)/, '~').replace(/^\/home\/[^/]+(?=\/|$)/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~')
}

export interface OvRepo { name: string; branch?: string }
const REPO_PREVIEW = 4

/** 会话卡:代理 + 模型 + 权限,路径(可复制),仓库(同一分支只写一次;多的折叠)。 */
export function OvSessionCard({ agent, model, perm, path, repos }: { agent: string; model: string; perm?: string; path: string; repos: OvRepo[] }) {
  const [copied, setCopied] = useState(false)
  const [allRepos, setAllRepos] = useState(false)
  const branches = new Set(repos.map(r => r.branch ?? ''))
  const sameBranch = repos.length > 1 && branches.size === 1 && !!repos[0].branch
  const shown = allRepos ? repos : repos.slice(0, REPO_PREVIEW)
  return (
    <div className="ic-card ov-session">
      <div className="ov-agent">{agent}<span className="ov-agent-sub">{[model, perm].filter(Boolean).join(' · ')}</span></div>
      <button type="button" className="ov-path" title={path}
        onClick={() => { void navigator.clipboard?.writeText(path); setCopied(true); setTimeout(() => setCopied(false), 1200) }}>
        <span className="ov-path-t">{tildePath(path)}</span><span className="ov-copy">{copied ? '已复制' : COPY_IC}</span>
      </button>
      {repos.length > 0 && (
        <div className="ov-repos">
          {repos.length > 1 && (
            <div className="ov-repos-h">仓库 · {repos.length}{sameBranch && <span className="ov-branch" title={repos[0].branch}>{BRANCH_IC}<span>{repos[0].branch}</span></span>}</div>
          )}
          {sameBranch || repos.length === 1 && !repos[0].branch ? (
            <div className="ov-repo-chips">{shown.map(r => <span key={r.name}>{r.name}</span>)}</div>
          ) : shown.map(r => (
            <div className="ov-repo" key={r.name}>
              <span className="ov-repo-n" title={r.name}>{r.name}</span>
              {r.branch && <span className="ov-branch" title={r.branch}>{BRANCH_IC}<span>{r.branch}</span></span>}
            </div>
          ))}
          {repos.length > REPO_PREVIEW && (
            <button type="button" className="ov-more" onClick={() => setAllRepos(v => !v)}>{allRepos ? '收起' : `还有 ${repos.length - REPO_PREVIEW} 个`}</button>
          )}
        </div>
      )}
    </div>
  )
}

const sumOf = (cs: ChangeItem[]) => cs.reduce((a, c) => ({ add: a.add + (c.add || 0), del: a.del + (c.del || 0) }), { add: 0, del: 0 })

/** 改动卡:多仓库时每个仓库一行(文件数、+/−),单仓库时列前 3 个文件;没有改动不显示。 */
export function OvChangesCard({ groups, onOpen }: { groups: { name: string; changes: ChangeItem[] }[]; onOpen: () => void }) {
  const live = groups.filter(g => g.changes.length > 0)
  if (!live.length) return null
  const total = sumOf(live.flatMap(g => g.changes))
  return (
    <div className="ic-card ov-changes">
      <div className="ic-card-h">改动<span className="ov-h-r"><span className="ov-add">+{total.add}</span> <span className="ov-del">−{total.del}</span></span></div>
      {live.length > 1
        ? live.map(g => { const s = sumOf(g.changes); return (
            <div className="ov-chg" key={g.name}><span className="ov-chg-p">{g.name}</span><span className="ov-chg-n">{g.changes.length} 个文件</span><span className="ov-add">+{s.add}</span><span className="ov-del">−{s.del}</span></div>
          ) })
        : live[0].changes.slice(0, 3).map(c => (
            <div className="ov-chg" key={c.path}><span className="ov-chg-p mono" title={c.path}>{c.path}</span><span className="ov-add">+{c.add}</span><span className="ov-del">−{c.del}</span></div>
          ))}
      <button type="button" className="ov-link" onClick={onOpen}>查看全部改动 →</button>
    </div>
  )
}

const IMG = /\.(png|jpe?g|gif|webp|bmp)$/i
const THUMBS = 4

/** 引用的文件:图片显示缩略图(最多 4 张),其余文件列名字;多了折叠。点开用系统默认程序打开。 */
export function OvRefsCard({ refs, bases, onOpen }: { refs: Attachment[]; bases: string[]; onOpen: (f: Attachment) => void }) {
  const [all, setAll] = useState(false)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const images = refs.filter(f => IMG.test(f.name))
  const others = refs.filter(f => !IMG.test(f.name))
  const shownImages = all ? images : images.slice(0, THUMBS)
  const shownOthers = all ? others : others.slice(0, images.length ? 1 : 3)
  const key = shownImages.map(f => f.path).join('|')
  useEffect(() => {
    let live = true
    for (const f of shownImages) {
      if (thumbs[f.path]) continue
      void window.forge.imageFile?.(bases, f.path).then(r => { if (live && r && 'dataUrl' in r) setThumbs(t => ({ ...t, [f.path]: r.dataUrl })) })
    }
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!refs.length) return null
  const hidden = refs.length - shownImages.length - shownOthers.length
  return (
    <div className="ic-card ov-refs">
      <div className="ic-card-h">引用的文件<span className="ov-h-r">{refs.length}</span></div>
      {shownImages.length > 0 && (
        <div className="ov-thumbs">
          {shownImages.map(f => (
            <button type="button" key={f.path} className="ov-thumb" title={f.name} onClick={() => onOpen(f)}>
              {thumbs[f.path] ? <img src={thumbs[f.path]} alt={f.name} /> : <span>{f.name.split('.').pop()?.toUpperCase()}</span>}
            </button>
          ))}
        </div>
      )}
      {shownOthers.map(f => (
        <button type="button" key={f.path + f.name} className="ov-file" title={f.name} onClick={() => onOpen(f)}>
          <b>{(f.name.split('.').pop() ?? '').slice(0, 4).toUpperCase()}</b><span>{f.name}</span>
        </button>
      ))}
      {(hidden > 0 || all) && <button type="button" className="ov-link" onClick={() => setAll(v => !v)}>{all ? '收起' : `全部 ${refs.length} 个 →`}</button>}
    </div>
  )
}

/** 收起的一行:点开才展开(已加载的技能和 MCP 之类,很少看)。 */
export function OvFold({ title, summary, children }: { title: string; summary?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="ic-card ov-fold">
      <button type="button" className="ov-fold-h" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className={'ov-fold-c' + (open ? ' open' : '')}>{CHEV_IC}</span>{title}{summary && <span className="ov-h-r">{summary}</span>}
      </button>
      {open && <div className="ov-fold-b">{children}</div>}
    </div>
  )
}
