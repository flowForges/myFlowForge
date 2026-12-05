import { Fragment, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import type { WorkspaceMeta, RunState, AgentState, HomeStats, HomeWsStat, ChatSession, ProviderInfo } from '@shared/types'
import { wsHue, wsInitials, isEmojiLabel } from '@shared/wsTile'
import { fmtShortTime } from '@shared/relTime'
import { recentRows } from '../shell/sidebarLists'
import { InstallBanner, CopyBtn } from './InstallBanner'

// 问候 + 日期,一行淡字(H1)。不再有走秒的时钟 —— 每秒重绘一次首页没有意义。
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function greetingOf(h: number): string {
  if (h < 5) return '夜深了'
  if (h < 9) return '早上好'
  if (h < 11) return '上午好'
  if (h < 13) return '中午好'
  if (h < 18) return '下午好'
  if (h < 23) return '晚上好'
  return '夜深了'
}
function HomeGreeting() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const id = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(id) }, [])
  return <div className="home-hi">{greetingOf(now.getHours())} · {WEEKDAYS[now.getDay()]} {now.getMonth() + 1}月{now.getDate()}日</div>
}

// ---- module-level SVG consts (1:1 with the prototype markup) ----
const PLUS_SVG = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
)
const FOLDER_SVG = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
)

type Status = WorkspaceMeta['status']
const stageClass = (s: AgentState): string => (s === 'ok' ? 's-ok' : s === 'run' ? 's-run' : 's-wait')

// Relative last-activity label (workspace.json mtime). 0 → unknown.
function relTime(ms: number): string {
  if (!ms) return '—'
  const diff = Date.now() - ms
  if (diff < 60_000) return '刚刚'
  const min = Math.floor(diff / 60_000)
  if (min < 60) return `${min} 分钟前`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} 小时前`
  const day = Math.floor(hr / 24)
  if (day < 30) return `${day} 天前`
  const d = new Date(ms)
  return `${d.getMonth() + 1}-${d.getDate()}`
}

// Colored +added ~edited −deleted file counts. Empty → nothing.
function ChangeBits({ c }: { c?: HomeWsStat['changes'] }): ReactNode {
  const bits: ReactNode[] = []
  if (c?.a) bits.push(<span className="a" key="a">+{c.a}</span>)
  if (c?.e) bits.push(<span className="e" key="e">~{c.e}</span>)
  if (c?.d) bits.push(<span className="d" key="d">−{c.d}</span>)
  if (!bits.length) return null
  return <>{bits.map((b, i) => <Fragment key={i}>{i > 0 ? ' ' : ''}{b}</Fragment>)}</>
}

interface Props {
  workspaces: WorkspaceMeta[]
  /** 见 `useHome`:切主机/重连时列表要清空重拉,这两个字段让空态说得出「是哪一种空」。 */
  listLoading?: boolean
  listError?: string
  /** 连着的远程主机名;本机时为 null。 */
  hostLabel?: string | null
  stats: HomeStats           // per-workspace branch / change counts / last-activity (keyed by path)
  activeRunPath?: string
  busyPaths?: Set<string>    // workspaces with a chat turn in flight — lit as 运行中 even without an orchestrator run
  run?: RunState             // the live engine run, used to show workflow stages on the running card
  /** 各工作区的会话(键 = 工作区路径),「正在运行」「最近会话」用。 */
  sessionsByWs?: Record<string, ChatSession[]>
  /** 正在跑的会话 id。 */
  runningSessionIds?: ReadonlySet<string>
  /** 用户手动挑的工作区颜色(和侧栏同一份)。 */
  workspaceHues?: Record<string, number>
  /** agentId → 显示名(Claude Code / Codex …)。 */
  agentLabel?: (agentId: string) => string
  onNew: () => void
  onOpenDir: () => void
  onQuickFolder: () => void  // 空态:选个文件夹建纯对话工作区
  onOpenWorkspace: (meta: WorkspaceMeta) => void
  onOpenSession?: (workspacePath: string, sessionId: string) => void
  /** 「最近会话」的「全部」:打开侧栏的「最近」视图。 */
  onShowAllRecent?: () => void
  onOpenSettings: () => void
}

const hueStyle = (h: number): CSSProperties => ({ ['--ws-h' as string]: h })

function Tile({ name, hue, small }: { name: string; hue: number; small?: boolean }) {
  const label = wsInitials(name)
  const emoji = isEmojiLabel(label)
  return <span className={`hm-tile${small ? ' sm' : ''}${emoji ? ' emoji' : ''}`} style={hueStyle(hue)} aria-hidden="true">{label}</span>
}

const RECENT_COUNT = 4

export function HomeView({ workspaces, stats, listLoading, listError, hostLabel, activeRunPath, busyPaths, run, sessionsByWs, runningSessionIds, workspaceHues, agentLabel, onNew, onOpenDir, onQuickFolder, onOpenWorkspace, onOpenSession, onShowAllRecent, onOpenSettings }: Props) {
  // A workspace is "运行中" on home if the live orchestrator run targets it OR a chat agent turn is in
  // flight there (busyPaths) — the latter never populates w.status.
  const eff = (w: WorkspaceMeta): Status => (activeRunPath === w.path || busyPaths?.has(w.path) ? 'run' : w.status)

  // Archived workspaces live only in the sidebar's archive dock — never on the home page.
  // 排序:置顶优先;其余按【最近会话时间】降序(没有会话回落 updatedAt)。
  const visible = workspaces.filter(w => !w.archived)
  const recency = (w: WorkspaceMeta) => { const s = stats[w.path]; return s ? (s.lastMessageAt || s.updatedAt || 0) : 0 }
  const ordered = [...visible].sort((a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || (recency(b) - recency(a)))
  const hueOf = (w: { name: string; path: string }) => wsHue(w.name, workspaceHues?.[w.path])

  const tot = visible.reduce(
    (acc, w) => { const c = stats[w.path]?.changes; return c ? { a: acc.a + c.a, e: acc.e + c.e, d: acc.d + c.d } : acc },
    { a: 0, e: 0, d: 0 }
  )
  const runningWs = visible.filter(w => eff(w) === 'run')

  // 会话:所有未归档工作区的会话从新到旧。正在跑的单独一块,不在「最近会话」里重复。
  const wsRefs = ordered.map(w => ({ id: w.path, name: w.name }))
  const rows = recentRows(wsRefs, sessionsByWs)
  const runningRows = rows.filter(r => runningSessionIds?.has(r.session.id))
  const recent = rows.filter(r => !runningSessionIds?.has(r.session.id)).slice(0, RECENT_COUNT)
  // 工作流在跑、但侧栏还没对上会话(或这个工作区的会话还没拉到):至少给出工作区那一张
  const runWsWithoutRow = runningWs.filter(w => !runningRows.some(r => r.wsId === w.path))

  const stagesFor = (wsPath: string) => (run && run.workspacePath === wsPath ? run.stages.filter(s => !s.key.startsWith('hook')) : [])
  const Stages = ({ wsPath }: { wsPath: string }) => {
    const stages = stagesFor(wsPath)
    if (!stages.length) return null
    return (
      <div className="hm-flow">
        {stages.map((st, i) => (
          <Fragment key={st.key}>
            {i > 0 && <span className="hm-arrow">›</span>}
            <span className={`hm-stage ${stageClass(st.state)}`}><span className="sdot" />{st.name}</span>
          </Fragment>
        ))}
      </div>
    )
  }

  const firstRun = visible.length === 0 && !listLoading && !listError

  return (
    <section className="view on" id="view-home">
      {/* 首页背景图层 — 仅当 data-home-bg="on" 时显示,铺满内容区、在 home-wrap 之下 */}
      <div className="home-bg-layer" aria-hidden="true" />
      <div className="home-wrap">
        {!firstRun && <InstallBanner onGoSettings={onOpenSettings} />}
        <header className="home-head">
          <HomeGreeting />
          <div className="home-actions">
            <button className="home-cta ghost" onClick={onOpenDir}>{FOLDER_SVG}打开本地目录</button>
            <button className="home-cta" onClick={onNew}>{PLUS_SVG}新建工作区</button>
          </div>
        </header>
        <h1 className="home-h1">{firstRun ? '开始使用' : '继续构建'}</h1>
        {visible.length > 0 && (
          <div className="home-sum">
            <b>{visible.length}</b> 个工作区
            {runningWs.length > 0 && <> · <b>{runningWs.length}</b> 个在运行</>}
            {(tot.a || tot.e || tot.d) ? <> · 未提交改动 <ChangeBits c={tot} /></> : null}
          </div>
        )}

        {/* ★★空态分三种,别混成一种:还没拉到 / 拉不到 / 真的一个都没有。
            前两种给新手看「开始使用」是纯误导 —— 那台机器上大概率有一堆工作区,只是没答上来。 */}
        {visible.length === 0 && (listLoading || listError) && (
          <div className={`home-state${listError ? ' bad' : ''}`} role={listError ? 'alert' : undefined}>
            <div className="hs-t">
              {listError ? `读不到${hostLabel ? `「${hostLabel}」` : ''}的工作区` : `正在读取${hostLabel ? `「${hostLabel}」` : ''}的工作区…`}
            </div>
            {listError && <div className="hs-d">{listError}</div>}
          </div>
        )}

        {firstRun && <FirstRun onQuickFolder={onQuickFolder} onNew={onNew} onOpenSettings={onOpenSettings} />}

        {(runningRows.length > 0 || runWsWithoutRow.length > 0) && (
          <>
            <div className="hm-sec">正在运行</div>
            <div className="hm-runs">
              {runningRows.map(r => {
                const agent = r.session.agentId ? agentLabel?.(r.session.agentId) ?? r.session.agentId : ''
                return (
                  <button key={`${r.wsId}::${r.session.id}`} className="hm-card hm-run" onClick={() => onOpenSession?.(r.wsId, r.session.id)}>
                    <Tile name={r.wsName} hue={wsHue(r.wsName, workspaceHues?.[r.wsId])} />
                    <span className="hm-run-main">
                      <span className="hm-title">{r.session.title}</span>
                      <span className="hm-sub">{r.wsName}{agent ? ` · ${agent}` : ''}</span>
                      <Stages wsPath={r.wsId} />
                    </span>
                    <span className="hm-live"><span className="pd" />运行中</span>
                  </button>
                )
              })}
              {runWsWithoutRow.map(w => (
                <button key={w.path} className="hm-card hm-run" data-ws={w.path} onClick={() => onOpenWorkspace(w)}>
                  <Tile name={w.name} hue={hueOf(w)} />
                  <span className="hm-run-main">
                    <span className="hm-title">{w.name}</span>
                    {stats[w.path]?.branch && <span className="hm-sub mono">{stats[w.path].branch}</span>}
                    <Stages wsPath={w.path} />
                  </span>
                  <span className="hm-live"><span className="pd" />运行中</span>
                </button>
              ))}
            </div>
          </>
        )}

        {recent.length > 0 && (
          <>
            <div className="hm-sec">最近会话{onShowAllRecent && <button className="hm-more" onClick={onShowAllRecent}>全部 ›</button>}</div>
            <div className="hm-recent">
              {recent.map(r => (
                <button key={`${r.wsId}::${r.session.id}`} className="hm-card hm-sess" title={r.session.title} onClick={() => onOpenSession?.(r.wsId, r.session.id)}>
                  <span className="hm-title">{r.session.title}</span>
                  <span className="hm-meta">
                    <i style={hueStyle(wsHue(r.wsName, workspaceHues?.[r.wsId]))} />
                    <span className="hm-ws">{r.wsName}</span>
                    <span className="hm-time">{fmtShortTime(r.at, Date.now())}</span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {ordered.length > 0 && (
          <>
            <div className="hm-sec">工作区</div>
            <div className="hm-ws-grid">
              {ordered.map(w => {
                const st = stats[w.path]
                const t = st ? (st.lastMessageAt || st.updatedAt) : 0
                return (
                  <button key={w.path} className="hm-card hm-wsc" data-ws={w.path} onClick={() => onOpenWorkspace(w)}>
                    <span className="hm-wsc-h">
                      <Tile name={w.name} hue={hueOf(w)} />
                      <span className="hm-wsc-name">{w.name}</span>
                      {eff(w) === 'run' ? <span className="hm-live sm"><span className="pd" /></span> : w.pinned ? <span className="hm-pin">置顶</span> : null}
                    </span>
                    <span className="hm-branch">{st?.branch || '\u00a0'}</span>
                    <span className="hm-wsc-f">
                      <span className="hm-chg"><ChangeBits c={st?.changes} /></span>
                      <span className="hm-time">{t ? relTime(t) : ''}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/**
 * 第一次打开(一个工作区都没有):先看编码代理装好没、登录没,再从两个入口里挑一个开始。
 * ★已装的列出来,带登录命令(没确认登录的才给);没装的折在「还有 N 个没装」里,点开才有安装命令。
 *  一个都没装时直接展开 —— 那时候装一个是唯一的下一步。
 */
function FirstRun({ onQuickFolder, onNew, onOpenSettings }: { onQuickFolder: () => void; onNew: () => void; onOpenSettings: () => void }) {
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null)
  const [showMissing, setShowMissing] = useState(false)
  const reload = () => { void window.forge.detectProviders().then((p: ProviderInfo[]) => setProviders(p)) }
  useEffect(reload, [])
  const builtins = (providers ?? []).filter(p => !p.custom)
  const installed = builtins.filter(p => p.installed)
  const missing = builtins.filter(p => !p.installed && p.installCmd)
  const openMissing = showMissing || (providers !== null && installed.length === 0)
  return (
    <div className="hm-first">
      <div className="hm-card hm-agents">
        <div className="hm-agents-h">
          <span className="hm-agents-t">编码代理</span>
          {providers && <span className="hm-faint">已安装 {installed.length} 个</span>}
          <span className="hm-sp" />
          <button className="hm-link" onClick={reload}>重新检测</button>
          <button className="hm-link" onClick={onOpenSettings}>管理 ›</button>
        </div>
        {installed.map(p => {
          const auth = p.authCmd
          return (
            <div className="hm-ag" key={p.id}>
              <span className="hm-ag-dot ok" />
              <span className="hm-ag-name">{p.displayName}</span>
              {p.auth === 'ok'
                ? <span className="hm-faint">已登录</span>
                : auth ? <><span className="hm-faint">登录</span><code>{auth}</code><CopyBtn text={auth} /></> : null}
            </div>
          )
        })}
        {missing.length > 0 && installed.length > 0 && (
          <button className="hm-ag-more" onClick={() => setShowMissing(v => !v)}>{openMissing ? '收起' : `还有 ${missing.length} 个没装`}</button>
        )}
        {openMissing && missing.map(p => (
          <div className="hm-ag" key={p.id}>
            <span className="hm-ag-dot" />
            <span className="hm-ag-name">{p.displayName}</span>
            <code>{p.installCmd}</code>
            <CopyBtn text={p.installCmd!} />
          </div>
        ))}
      </div>
      <div className="hm-starts">
        <button className="hm-card hm-start primary" onClick={onQuickFolder}>
          <span className="hm-start-ic">{FOLDER_SVG}</span>
          <span className="hm-start-t">选个文件夹，直接对话</span>
        </button>
        <button className="hm-card hm-start" onClick={onNew}>
          <span className="hm-start-ic">{PLUS_SVG}</span>
          <span className="hm-start-t">新建项目工作区</span>
          <span className="hm-faint">Git 项目 · 工作流</span>
        </button>
      </div>
    </div>
  )
}
