import { updateCommand } from '@shared/agents/updateCommand'
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react'
import type { ProviderInfo, AgentsConfig, CustomAgent, ModelInfo } from '@shared/types'
import { BUILTIN_PROVIDERS, getBuiltinProvider } from '@shared/providerCatalog'
import { agentIcon } from '../components/AgentLogo'
import { TIMEZONE_OPTIONS } from '@shared/timezones'
import { useSettings } from '../state/useSettings'
import { usePathPicker } from '../state/PathPicker'
import { McpPanel } from '../components/McpPanel'

// Built-in providers whose bin path can be overridden — derived from the shared catalog.
const BUILTINS = BUILTIN_PROVIDERS.map(p => ({ id: p.id, name: p.displayName, defaultBin: p.defaultBin }))

function copyText(t: string, after: (el: HTMLButtonElement) => void) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    const el = e.currentTarget
    void navigator.clipboard?.writeText(t)
    after(el)
  }
}
function CliCopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false)
  return (
    <button className={`cli-copy${done ? ' done' : ''}`} onClick={copyText(text, () => { setDone(true); setTimeout(() => setDone(false), 1300) })}>
      {done ? '已复制' : label}
    </button>
  )
}
/** 「在终端执行」:回到主窗口,在它的终端里贴上并回车。没有这条 IPC(旧 preload)就不显示。 */
function RunBtn({ cmd }: { cmd?: string }) {
  if (!cmd || typeof window.forge?.mainRunInTerminal !== 'function') return null
  return <button type="button" className="cli-copy" onClick={() => void window.forge.mainRunInTerminal(cmd)}>在终端执行</button>
}
function CliGuide({ info }: { info?: ProviderInfo }) {
  if (!info || info.installed || info.custom || (!info.installCmd && !info.authCmd)) return null
  return (
    <div className="cli-guide">
      <div className="cli-guide-h">
        <span className="cli-guide-title">本机未检测到 {info.displayName}</span>
        <span className="cli-guide-note">用户自行安装并登录后，回到这里重新检测。</span>
      </div>
      <div className="cli-cmd-row"><code>{info.installCmd || '请按官方文档安装'}</code><RunBtn cmd={info.installCmd} /><CliCopyBtn text={info.installCmd || ''} label="复制安装命令" /></div>
      {/* ★★备选安装命令。用户报过「引导里那些命令不一定好使」——
          实测下来最可能的原因是那几条 `curl | bash` 指向 claude.ai / chatgpt.com,
          国内不挂代理连不上,而 npm(或它的镜像)那条路通得多。
          ★只在**真的有官方 npm 包**的那几个上出现;没有的一个都不编(见 providerCatalog)。 */}
      {info.installAltCmd && (
        <div className="cli-cmd-row">
          <code>{info.installAltCmd}</code>
          <RunBtn cmd={info.installAltCmd} />
          <CliCopyBtn text={info.installAltCmd} label="复制备选命令" />
        </div>
      )}
      <div className="cli-cmd-row"><code>{info.authCmd || info.displayName}</code><RunBtn cmd={info.authCmd} /><CliCopyBtn text={info.authCmd || ''} label="复制登录命令" /></div>
      {info.installHelp && <div className="cli-guide-note" style={{ marginTop: 8 }}>{info.installHelp}</div>}
    </div>
  )
}

/** 代理的官方图标(和状态栏、输入框里是同一枚):品牌底色 + SVG,没有 SVG 就是首字母。 */
function AgentMark({ id, name }: { id: string; name: string }) {
  const meta = getBuiltinProvider(id)
  return (
    <span className="ag2-logo" aria-hidden="true" style={{ background: meta?.brandBg ?? 'var(--surface-2)', color: meta?.brandColor ?? 'var(--fg-2)' }}>
      {agentIcon(id, meta?.glyph ?? name.slice(0, 1).toUpperCase())}
    </span>
  )
}

const EMPTY_CUSTOM = { id: '', displayName: '', bin: '', argsTemplate: '{prompt}' }

// A model row in the editable list — mirrors ModelInfo but mutable
interface ModelRow { id: string; label: string; description?: string }

// A compact 启用/已禁用 toggle. Disabling hides the provider from every "选择编码代理" list
// (its CLI is untouched); this settings pane keeps listing it so it can be re-enabled.
function EnableToggle({ id, disabled, onToggle }: { id: string; disabled: boolean; onToggle: (id: string, next: boolean) => void }) {
  return (
    <button
      className={`agent-enable-toggle${disabled ? ' off' : ''}`}
      role="switch"
      aria-checked={!disabled}
      title={disabled ? '已禁用 — 点击启用' : '已启用 — 点击禁用'}
      onClick={() => onToggle(id, disabled)}
    >
      <span className="agent-enable-knob" />
      <span className="agent-enable-label">{disabled ? '已禁用' : '已启用'}</span>
    </button>
  )
}

export function AgentsPane({ onChanged, focusProvider, onFocused }: { onChanged?: () => void; focusProvider?: string | null; onFocused?: () => void }) {
  // 从输入框「管理模型…」进来:滚到那一家并闪一下
  const [flashId, setFlashId] = useState<string | null>(null)
  useEffect(() => {
    if (!focusProvider) return
    const t = setTimeout(() => {
      setOpenId(focusProvider)
      document.querySelector(`[data-agent-row="${CSS.escape(focusProvider)}"]`)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
      setFlashId(focusProvider); onFocused?.()
      setTimeout(() => setFlashId(null), 1600)
    }, 60)
    return () => clearTimeout(t)
  }, [focusProvider])
  const { settings, update } = useSettings()
  // CLI 装在**那台机器**上,连着远程时要浏览的是它的文件系统。
  const { pick: pickPath } = usePathPicker()
  const disabledProviders = settings?.disabledProviders ?? []
  const isDisabled = (id: string) => disabledProviders.includes(id)
  const toggleDisabled = useCallback((id: string, currentlyDisabled: boolean) => {
    const next = currentlyDisabled
      ? disabledProviders.filter(p => p !== id)
      : [...disabledProviders, id]
    update({ disabledProviders: next })
  }, [disabledProviders, update])

  /**
   * codex 的驱动通路。
   *
   * ★★2026-08-31 用户报「codex 输出是一次性倾泻,一直在思考然后突然一大堆」——
   *  根因在协议层,不在渲染:`codex exec --json`(`'exec'` 这一档)**只发 item.completed,
   *  从不发 delta**(见 `providers/codex.ts` 里那段注释)。只有 app-server 那条会发
   *  `item/agentMessage/delta`,也就是真正的逐 token 流式。
   *  伪流式节拍器(`paceDeltas.ts`)最多把整坨摊在 1.2 秒里,治不了这个,只能让它软一点。
   *
   * ★这个开关**一直存在于设置文件里,却从来没有界面入口** —— 全仓库只有 schema 和
   *  useSettings 提到它。也就是说在这之前用户没有任何办法打开流式。
   * ★2026-11-26 起默认 app-server(插话只在它上面有):握手失败时那一轮自动退回 exec 跑完。
   *  拨过这个开关就记下 codexTransportChosen —— 之后按用户选的走,不再按默认。
   */
  const codexTransport = settings?.codexTransport ?? 'app-server'
  const toggleCodexTransport = useCallback(() => {
    update({ codexTransport: codexTransport === 'app-server' ? 'exec' : 'app-server', codexTransportChosen: true })
  }, [codexTransport, update])

  const [config, setConfig] = useState<AgentsConfig | null>(null)
  const [detected, setDetected] = useState<ProviderInfo[]>([])
  // True until the first detectProviders() round-trip lands — rows show 检测中… meanwhile.
  const [detecting, setDetecting] = useState(true)
  const [binDrafts, setBinDrafts] = useState<Record<string, string>>({})
  const [nc, setNc] = useState(EMPTY_CUSTOM)
  const [mcpOpen, setMcpOpen] = useState(false)
  // 全局忙(只给「重新检测」这类真·全局操作用)。单个 provider 的保存/删除走下面的 rowBusy。
  const [busy, setBusy] = useState(false)
  // Per-provider busy + 「已保存」闪现,让一行的操作只影响那一行(见 apply 的注释)。
  const [rowBusy, setRowBusy] = useState<Record<string, boolean>>({})
  const [rowSaved, setRowSaved] = useState<Record<string, boolean>>({})
  const savedTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const flashRowSaved = useCallback((id: string) => {
    setRowSaved(s => ({ ...s, [id]: true }))
    if (savedTimers.current[id]) clearTimeout(savedTimers.current[id])
    savedTimers.current[id] = setTimeout(() => setRowSaved(s => ({ ...s, [id]: false })), 1800)
  }, [])
  useEffect(() => () => { Object.values(savedTimers.current).forEach(clearTimeout) }, [])
  // Per-provider refresh state: { [id]: 'idle' | 'loading' | error-string }
  const [refreshState, setRefreshState] = useState<Record<string, string | 'loading'>>({})
  // Per-provider editable model rows: { [providerId]: ModelRow[] }
  const [modelDrafts, setModelDrafts] = useState<Record<string, ModelRow[]>>({})
  // Per-provider save state: { [id]: 'idle' | 'saving' | error-string }
  const [modelSaveState, setModelSaveState] = useState<Record<string, string | 'saving'>>({})
  // CLI 有新版提示(只提示):{ [id]: { latest, npmPackage } }，仅收录 hasUpdate 的。查不到/无 npm 包的略过。
  const [cliUpdates, setCliUpdates] = useState<Record<string, { latest: string; npmPackage: string; command?: string }>>({})
  // Per-provider timezone selection, seeded from detection and updated optimistically on change.
  const [tzByProvider, setTzByProvider] = useState<Record<string, string>>({})
  // 新版:一行一个代理,同一时间只展开一个;位置 / 时区点「更改…」才出编辑框。
  const [openId, setOpenId] = useState<string | null>(null)
  const [editBin, setEditBin] = useState<string | null>(null)
  const [editTz, setEditTz] = useState<string | null>(null)
  const [addingModel, setAddingModel] = useState<string | null>(null)
  const [newModel, setNewModel] = useState<Record<string, string>>({})

  // Query each installed CLI's latest npm version and keep only the ones with an update. Best-effort:
  // any failure just leaves the map empty (no pill), never blocks the pane.
  const checkUpdates = useCallback(async (det: ProviderInfo[]) => {
    const installedWithVer = det.filter(d => d.installed && d.version).map(d => ({ id: d.id, version: d.version, binPath: d.binPath }))
    if (!installedWithVer.length || !window.forge.checkCliUpdates) return
    try {
      const res = await window.forge.checkCliUpdates(installedWithVer)
      const map: Record<string, { latest: string; npmPackage: string; command?: string }> = {}
      for (const u of res) if (u.hasUpdate) map[u.id] = { latest: u.latest, npmPackage: u.npmPackage, command: u.command }
      setCliUpdates(map)
    } catch { /* courtesy hint — ignore failures */ }
  }, [])


  const load = useCallback(async () => {
    // Fire both IPCs in parallel and render progressively: the pane shows up as soon as the
    // (fast) config read returns — detection spawns real CLIs and can take seconds, so rows
    // show a 检测中… placeholder until it lands instead of blanking the whole pane.
    const detP = (window.forge.detectProviders() as Promise<ProviderInfo[]>)
      .then(det => {
        setDetected(det)
        void checkUpdates(det)
        // Initialise model drafts from detected models
        const mDrafts: Record<string, ModelRow[]> = {}
        const tz: Record<string, string> = {}
        for (const d of det) {
          if (BUILTINS.some(b => b.id === d.id)) {
            mDrafts[d.id] = d.models.map(m => ({ id: m.id, label: m.label, description: m.description }))
            tz[d.id] = d.timezone ?? ''
          }
        }
        setModelDrafts(mDrafts)
        setTzByProvider(tz)
      })
      .finally(() => setDetecting(false))
    const cfg = await window.forge.getAgentsConfig() as AgentsConfig
    setConfig(cfg)
    const drafts: Record<string, string> = {}
    for (const b of BUILTINS) drafts[b.id] = cfg.providers.find(p => p.id === b.id)?.binOverride ?? ''
    setBinDrafts(drafts)
    await detP
    // Self-heal against out-of-band CLI changes the cached detect can't see — most importantly a
    // `npm i -g <cli>@latest` the user just ran, which otherwise leaves a stale "有新版" pill for up to
    // DETECT_CACHE_TTL_MS (the cached probe keeps serving the pre-update version). Force ONE fresh
    // re-probe in the background and refresh only the detected version + update state — NOT the model
    // drafts, so it never clobbers rows the user may already be editing.
    void (window.forge.detectProviders({ force: true }) as Promise<ProviderInfo[]>)
      .then(det => { setDetected(det); void checkUpdates(det) })
      .catch(() => {})
  }, [checkUpdates])
  useEffect(() => { void load() }, [load])

  // ★「在终端执行」更新之后:终端里跑完要一会儿,回来不该还挂着「有新版」(2026-12-23 用户 M3)。
  //  点了之后每 8 秒重新检测一次,版本号变了就停;最多 5 分钟。切回设置窗口时也立刻查一次。
  const watchRef = useRef<{ id: string; from?: string; until: number; timer: ReturnType<typeof setInterval> } | null>(null)
  const recheck = useCallback(async () => {
    const w = watchRef.current
    if (!w) return
    if (Date.now() > w.until) { clearInterval(w.timer); watchRef.current = null; return }
    try {
      const det = await (window.forge.detectProviders({ force: true }) as Promise<ProviderInfo[]>)
      setDetected(det)
      void checkUpdates(det)
      const now = det.find(d => d.id === w.id)?.version
      if (now && now !== w.from) { clearInterval(w.timer); watchRef.current = null }
    } catch { /* 下一轮再试 */ }
  }, [checkUpdates])
  const runUpdate = (id: string, command: string) => {
    void window.forge.mainRunInTerminal(command)
    if (watchRef.current) clearInterval(watchRef.current.timer)
    watchRef.current = { id, from: detected.find(d => d.id === id)?.version, until: Date.now() + 5 * 60_000, timer: setInterval(() => void recheck(), 8000) }
  }
  useEffect(() => {
    const onFocus = () => { if (watchRef.current) void recheck() }
    window.addEventListener('focus', onFocus)
    return () => { window.removeEventListener('focus', onFocus); if (watchRef.current) clearInterval(watchRef.current.timer) }
  }, [recheck])

  const info = (id: string) => detected.find(d => d.id === id)
  const installed = (id: string) => info(id)?.installed ?? false
  // While the first detection round-trip is pending show a lightweight placeholder
  // instead of prematurely stamping 未检测.
  const badge = (id: string) => {
    if (detecting && !info(id)) return <span className="agent-badge off">检测中…</span>
    if (!installed(id)) return <span className="agent-badge off">未检测</span>
    // ★★「装了」不等于「登录了」。远程/无头那台机器你看不见,不说的话流程是
    //  「建会话 → 发消息 → 等半天 → 才发现未登录」(设计文档第九节)。
    // ★只有拿到**否定证据**(auth === 'missing')才画这一枚;`unknown` 照旧画「已检测」——
    //  一半 CLI 我们根本没有判断依据,把不知道说成未登录同样是在浪费人的时间。
    if (info(id)?.auth === 'missing') return <span className="agent-badge warn">未登录</span>
    return <span className="agent-badge ok">已检测</span>
  }
  const browse = async (id: string) => {
    const p = await pickPath('file', '选择 CLI 可执行文件')
    if (p) setBinDrafts(d => ({ ...d, [id]: p }))
  }
  /**
   * 用户反馈:「点击任意一个保存,好像所有的都在保存」。成因就是这里 —— 原先只有一个全局 `busy`,
   * 每个 provider 行的「选择…」「保存」都写 `disabled={busy}`,于是点一个,整页按钮一起变灰;
   * 而且 bin 保存**完全没有成功反馈**,两件事叠起来就像"全都在保存"。
   *
   * 现在 scope 传入发起这次操作的 provider id:只有那一行进入 busy,并在那一行给一枚「已保存」。
   * 不带 scope(全局操作,如重新检测)时仍然锁全局 —— 那本来就是全局动作。
   */
  const apply = async (fn: () => Promise<ProviderInfo[]>, scope?: string) => {
    if (scope) setRowBusy(s => ({ ...s, [scope]: true })); else setBusy(true)
    try {
      const det = await fn(); setDetected(det); void checkUpdates(det)
      setConfig(await window.forge.getAgentsConfig()); onChanged?.()
      if (scope) flashRowSaved(scope)
    }
    finally { if (scope) setRowBusy(s => ({ ...s, [scope]: false })); else setBusy(false) }
  }

  const handleRefreshModels = useCallback(async (providerId: string) => {
    setRefreshState(s => ({ ...s, [providerId]: 'loading' }))
    try {
      const result = await window.forge.refreshModels(providerId)
      if (result.error) {
        setRefreshState(s => ({ ...s, [providerId]: result.error! }))
      } else {
        setRefreshState(s => ({ ...s, [providerId]: 'idle' }))
        // 只更新这一家 —— 不再重新检测全部代理(那会把每个 CLI 都跑一遍,看起来像全局刷新)
        setDetected(prev => prev.map(d => (d.id === providerId ? { ...d, models: result.models as ModelInfo[] } : d)))
        setModelDrafts(prev => ({ ...prev, [providerId]: (result.models as ModelInfo[]).map((m: ModelInfo) => ({ id: m.id, label: m.label, description: m.description })) }))
        onChanged?.()   // 输入框的模型下拉跟着更新(主进程只改了检测缓存里这一家,秒回)
      }
    } catch (err) {
      setRefreshState(s => ({ ...s, [providerId]: String(err) }))
    }
  }, [onChanged])

  // Model draft helpers
  const setModelRow = (providerId: string, idx: number, field: keyof ModelRow, value: string) => {
    setModelDrafts(prev => {
      const rows = [...(prev[providerId] ?? [])]
      rows[idx] = { ...rows[idx], [field]: value }
      return { ...prev, [providerId]: rows }
    })
  }
  const addModelRow = (providerId: string) => {
    setModelDrafts(prev => ({ ...prev, [providerId]: [...(prev[providerId] ?? []), { id: '', label: '' }] }))
  }
  const removeModelRow = (providerId: string, idx: number) => {
    const rows = [...(modelDrafts[providerId] ?? [])]
    rows.splice(idx, 1)
    setModelDrafts(prev => ({ ...prev, [providerId]: rows }))
    // Persist the deletion right away — like custom-agent delete. Previously × only mutated local
    // state, so the model came back on reopen (its customModels/modelsCache entry was never cleared).
    // We DON'T re-detect here: the splice already reflects the removal in the UI, and setModels
    // invalidates the main-process detect cache so the next mount re-probes the truthful list.
    const valid = rows
      .filter(r => r.id.trim() !== '')
      .map(r => ({ id: r.id.trim(), label: r.label.trim() || r.id.trim(), description: r.description?.trim() || undefined }))
    void window.forge.setModels(providerId, valid).catch(() => {})
  }
  const saveModels = useCallback(async (providerId: string) => {
    const rows = modelDrafts[providerId] ?? []
    const valid = rows.filter(r => r.id.trim() !== '').map(r => ({ id: r.id.trim(), label: r.label.trim() || r.id.trim(), description: r.description?.trim() || undefined }))
    setModelSaveState(s => ({ ...s, [providerId]: 'saving' }))
    try {
      await window.forge.setModels(providerId, valid)
      setModelSaveState(s => ({ ...s, [providerId]: 'idle' }))
      // Re-detect so detect.ts picks up the new cache
      const det = await window.forge.detectProviders() as ProviderInfo[]
      setDetected(det)
      setModelDrafts(prev => ({ ...prev, [providerId]: det.find(d => d.id === providerId)?.models.map(m => ({ id: m.id, label: m.label, description: m.description })) ?? valid }))
    } catch (err) {
      setModelSaveState(s => ({ ...s, [providerId]: String(err) }))
    }
  }, [modelDrafts])
  const resetModels = useCallback(async (providerId: string) => {
    setModelSaveState(s => ({ ...s, [providerId]: 'saving' }))
    try {
      await window.forge.setModels(providerId, [])
      setModelSaveState(s => ({ ...s, [providerId]: 'idle' }))
      const det = await window.forge.detectProviders() as ProviderInfo[]
      setDetected(det)
      setModelDrafts(prev => ({ ...prev, [providerId]: det.find(d => d.id === providerId)?.models.map(m => ({ id: m.id, label: m.label, description: m.description })) ?? [] }))
    } catch (err) {
      setModelSaveState(s => ({ ...s, [providerId]: String(err) }))
    }
  }, [])

  // 走不走代理:先改界面,再存
  const changeDirect = (providerId: string, direct: boolean) => {
    setDetected(prev => prev?.map(d => d.id === providerId ? { ...d, direct } : d) ?? prev)
    void window.forge.setAgentDirect?.(providerId, direct).catch(() => {})
  }
  // Timezone change → optimistic local update + immediate persist (like the other per-provider settings).
  const changeTimezone = (providerId: string, tz: string) => {
    setTzByProvider(prev => ({ ...prev, [providerId]: tz }))
    void window.forge.setTimezone(providerId, tz).catch(() => {})
  }

  if (!config) return null

  /** 加一个自定义模型 —— 立刻存,不再要「保存模型」。 */
  const addCustomModel = (providerId: string) => {
    const id = (newModel[providerId] ?? '').trim()
    if (!id) return
    const rows = [...(modelDrafts[providerId] ?? [])]
    if (rows.some(r => r.id === id)) { setNewModel(m => ({ ...m, [providerId]: '' })); return }
    rows.push({ id, label: id })
    setModelDrafts(prev => ({ ...prev, [providerId]: rows }))
    setNewModel(m => ({ ...m, [providerId]: '' }))
    setAddingModel(null)
    void window.forge.setModels(providerId, rows.map(r => ({ id: r.id, label: r.label || r.id, description: r.description }))).then(() => onChanged?.()).catch(() => {})
  }
  const tzLabel = (v: string) => TIMEZONE_OPTIONS.find(t => t.value === v)?.label ?? (v || '跟随系统')
  const isInstalled = (id: string) => installed(id) || (detecting && !info(id))
  const rows = [...BUILTINS.filter(b => isInstalled(b.id)), ...BUILTINS.filter(b => !isInstalled(b.id))]
  const firstMissing = rows.findIndex(b => !isInstalled(b.id))

  return (
    <div className="agents-pane ag2">
      <div className="ag2-head">
        <h4>编码代理</h4>
        <button className="set-btn" disabled={busy || detecting} onClick={() => apply(() => window.forge.detectProviders({ force: true }))}>{detecting ? '检测中…' : '重新检测'}</button>
      </div>
      {mcpOpen && <McpPanel onClose={() => setMcpOpen(false)} />}
      <div className="set-row ag2-auto">
        <div className="info"><div className="t">额度用完后自动继续</div></div>
        <button className={`toggle${settings?.autoContinueOnLimit ? ' on' : ''}`} aria-label="额度用完后自动继续"
          onClick={() => update({ autoContinueOnLimit: !settings?.autoContinueOnLimit })} />
      </div>

      {rows.map((b, i) => {
        const inf = info(b.id)
        const ok = installed(b.id)
        const open = openId === b.id
        const upd = cliUpdates[b.id]
        const rs = refreshState[b.id]
        const refreshErr = rs && rs !== 'loading' && rs !== 'idle' ? rs : null
        return (
          <div key={b.id}>
            {i === firstMissing && <div className="ag2-sec">未安装 · {rows.length - firstMissing}</div>}
            <div className={`ag2-row${open ? ' open' : ''}${ok ? '' : ' missing'}${flashId === b.id ? ' agent-flash' : ''}`} data-agent-row={b.id}>
              <button type="button" className="ag2-line" aria-expanded={open} onClick={() => setOpenId(open ? null : b.id)}>
                <AgentMark id={b.id} name={b.name} />
                <span className="ag2-name" title={b.name}>{b.name}</span>
                {ok && inf?.version && <span className="ag2-ver">{inf.version}</span>}
                {ok && upd && <span className="ag2-new">有新版 {upd.latest}</span>}
                {ok && inf?.auth === 'missing' && <span className="ag2-warn">未登录</span>}
                {detecting && !inf && <span className="ag2-ver">检测中…</span>}
                <span className="ag2-sp" />
                <svg className="ag2-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><polyline points="9 6 15 12 9 18" /></svg>
              </button>
              {ok
                ? <EnableToggle id={b.id} disabled={isDisabled(b.id)} onToggle={toggleDisabled} />
                : inf?.installCmd ? <CliCopyBtn text={inf.installCmd} label="复制安装命令" /> : null}
            </div>
            {open && (
              <div className="ag2-detail">
                {ok && (
                  <div className="ag2-kv">
                    <span className="ag2-k">模型</span>
                    <div className="ag2-v ag2-chips">
                      {(modelDrafts[b.id] ?? []).map((m, idx) => (
                        <span className="ag2-chip" key={m.id + idx} title={m.label && m.label !== m.id ? `${m.label} · ${m.id}` : m.id}>
                          <span className="ag2-chip-t">{m.id}</span>
                          <button type="button" className="ag2-chip-x" aria-label={`删除 ${m.id}`} onClick={() => removeModelRow(b.id, idx)}>×</button>
                        </span>
                      ))}
                      {addingModel === b.id ? (
                        <span className="ag2-addm">
                          <input autoFocus placeholder="模型 ID" spellCheck={false} value={newModel[b.id] ?? ''}
                            onChange={e => setNewModel(m => ({ ...m, [b.id]: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCustomModel(b.id) } if (e.key === 'Escape') setAddingModel(null) }}
                            onBlur={() => { if (!(newModel[b.id] ?? '').trim()) setAddingModel(null) }} />
                          <button type="button" className="set-btn" onMouseDown={e => e.preventDefault()} onClick={() => addCustomModel(b.id)}>添加</button>
                        </span>
                      ) : (
                        <button type="button" className="set-btn ag2-mini" onClick={() => setAddingModel(b.id)}>+ 自定义</button>
                      )}
                      {inf?.liveModels && (
                        <button type="button" className="set-btn ag2-mini" disabled={rs === 'loading'} onClick={() => void handleRefreshModels(b.id)}>{rs === 'loading' ? '刷新中…' : '刷新'}</button>
                      )}
                    </div>
                  </div>
                )}
                {refreshErr && <div className="ag2-err">{refreshErr}</div>}
                <div className="ag2-kv">
                  <span className="ag2-k">位置</span>
                  {editBin === b.id ? (
                    <div className="ag2-v ag2-edit">
                      <input autoFocus placeholder={b.defaultBin} spellCheck={false} value={binDrafts[b.id] ?? ''} onChange={e => setBinDrafts(d => ({ ...d, [b.id]: e.target.value }))} />
                      <button className="set-btn" onClick={() => browse(b.id)}>选择…</button>
                      <button className="set-btn primary" disabled={!!rowBusy[b.id]} onClick={() => { void apply(() => window.forge.setAgentBin(b.id, binDrafts[b.id] ?? ''), b.id); setEditBin(null) }}>保存</button>
                    </div>
                  ) : (
                    <>
                      <span className="ag2-v ag2-mono" title={inf?.binPath || b.defaultBin}>{inf?.binPath || (ok ? b.defaultBin : '没找到')}</span>
                      <button className="set-btn ag2-mini" onClick={() => setEditBin(b.id)}>{ok ? '更改…' : '已装在别处…'}</button>
                    </>
                  )}
                  {rowSaved[b.id] && <span className="agent-row-saved">已保存</span>}
                </div>
                {ok && (
                  <div className="ag2-kv">
                    <span className="ag2-k">时区</span>
                    {editTz === b.id ? (
                      <select className="agent-tz-select" autoFocus value={tzByProvider[b.id] ?? ''} onBlur={() => setEditTz(null)}
                        onChange={e => { changeTimezone(b.id, e.target.value); setEditTz(null) }}>
                        {TIMEZONE_OPTIONS.map(tz => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
                      </select>
                    ) : (
                      <>
                        <span className="ag2-v">{tzLabel(tzByProvider[b.id] ?? '')}</span>
                        <button className="set-btn ag2-mini" onClick={() => setEditTz(b.id)}>更改…</button>
                      </>
                    )}
                  </div>
                )}
                {ok && (
                  <div className="ag2-kv">
                    <span className="ag2-k">走代理</span>
                    <span className="ag2-v">{inf?.direct ? '直连' : '走代理'}</span>
                    <button className={`toggle${inf?.direct ? '' : ' on'}`} aria-label={`${b.name} 走代理`} aria-pressed={!inf?.direct} onClick={() => changeDirect(b.id, !inf?.direct)} />
                  </div>
                )}
                {ok && upd && (() => {
                  const cmd = upd.command ?? updateCommand({ id: b.id, npmPackage: upd.npmPackage, binPath: inf?.binPath })
                  return (
                    <div className="ag2-kv">
                      <span className="ag2-k">更新</span>
                      <code className="ag2-v ag2-mono" title={cmd}>{cmd}</code>
                      {typeof window.forge?.mainRunInTerminal === 'function' && (
                        <button type="button" className="set-btn ag2-mini primary" onClick={() => runUpdate(b.id, cmd)}>在终端执行</button>
                      )}
                      <CliCopyBtn text={cmd} label="复制" />
                    </div>
                  )
                })()}
                {ok && b.id === 'codex' && (
                  <div className="ag2-kv">
                    <span className="ag2-k">逐字输出</span>
                    <span className="ag2-v" />
                    <button className={`toggle${codexTransport === 'app-server' ? ' on' : ''}`} aria-label="codex 逐字输出" onClick={toggleCodexTransport} />
                  </div>
                )}
                {!ok && <CliGuide info={inf} />}
              </div>
            )}
          </div>
        )
      })}

      <div className="set-row" style={{ marginTop: 18 }}>
        <div className="info"><div className="t">自定义代理</div></div>
      </div>
      {config.custom.map(c => (
        <div className="agent-row" key={c.id}>
          <div className="agent-row-h">
            {badge(c.id)}
            <span className="agent-row-name">{c.displayName}</span>
            <div className="agent-row-actions">
              <EnableToggle id={c.id} disabled={isDisabled(c.id)} onToggle={toggleDisabled} />
              <button className="agent-del" disabled={!!rowBusy[c.id]} onClick={() => apply(() => window.forge.removeCustomAgent(c.id), c.id)}>删除</button>
            </div>
          </div>
          <div className="agent-row-bin"><code>{c.bin} {c.argsTemplate}</code></div>
        </div>
      ))}
      <div className="agent-add">
        <input placeholder="id (如 my-agent)" value={nc.id} onChange={e => setNc({ ...nc, id: e.target.value })} />
        <input placeholder="显示名" value={nc.displayName} onChange={e => setNc({ ...nc, displayName: e.target.value })} />
        <input placeholder="bin 绝对路径" value={nc.bin} onChange={e => setNc({ ...nc, bin: e.target.value })} />
        <button className="ghost" disabled={busy} onClick={async () => { const p = await pickPath('file', '选择 CLI 可执行文件'); if (p) setNc(s => ({ ...s, bin: p })) }}>选择…</button>
        <input placeholder="参数模板，如 chat --json {prompt}" value={nc.argsTemplate} onChange={e => setNc({ ...nc, argsTemplate: e.target.value })} />
        <button
          disabled={busy || !nc.id.trim() || !nc.bin.trim()}
          onClick={() => {
            const agent: CustomAgent = {
              id: nc.id.trim(), displayName: nc.displayName.trim() || nc.id.trim(),
              bin: nc.bin.trim(), argsTemplate: nc.argsTemplate.trim() || '{prompt}', models: [],
            }
            void apply(() => window.forge.addCustomAgent(agent)).then(() => setNc(EMPTY_CUSTOM))
          }}
        >添加</button>
      </div>
    </div>
  )
}
