import { Fragment, useCallback, useEffect, useState } from 'react'
import { diagnoseHops } from '@shared/remote/hopDiagnosis'
import { describeHostState, type HostDisplay, type HostInput, type HostStatusView, type RemoteHostView } from '@shared/remote/hostView'
import './hostspane.css'
import { parsePairingLink } from '@shared/remote/pairingLink'
import { HOST_ICONS, currentHostIcon } from '@shared/hostIcons'
import { DOCS_REMOTE } from '@shared/links'
import { isOfficialRelay } from '@shared/remote/relayHistory'

/** wss://myflowforge-relay.x.workers.dev/ → myflowforge-relay.x.workers.dev */
const relayHost = (u: string) => u.replace(/^wss?:\/\//, '').replace(/\/.*$/, '')

/**
 * 「怎么配？」→ 官网文档。★用系统浏览器开(`openExternal` 走 CLIENT_ONLY,永远开在**有人看着的
 *  那块屏幕**上;连着远程主机时也不会跑到那台机器上去开浏览器)。
 *
 * ★★为什么摆在这儿:远程主机是这个 app 里**配置步骤最多、最容易卡住**的一块 —— 要么去那台机器上
 *  开 daemon,要么拿配对码,还牵扯中转。而用户卡住的那一刻恰恰是这一页空着的时候,
 *  正是最没有线索、最该有个出口的时候。
 */
function DocsLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <button type="button" className="doc-link" onClick={() => { void window.forge?.openExternal?.(href) }}>
      {children}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M7 17 17 7M8 7h9v9" />
      </svg>
    </button>
  )
}

const EMPTY: HostInput = { label: '', kind: 'ssh', address: '6767', sshTarget: '', icon: '', display: 'both', token: '', pubKey: '', relay: '' }

/**
 * 远程主机 —— **这台电脑连出去**。
 *
 * ★★2026-09-02:手机那一整节(让手机连进来 / 二维码 / 中转)**搬到了 `PhonePane`**。
 *  用户原话:「一部分是本机 daemon 启动让手机来连,还有一部分是本机去连别的 daemon,
 *  这部分要分开,不然看起来很乱」。对的,而且不只是「加个隔断」的事:
 *  这两件事**除了「主机」这个词之外毫无关系** —— 不共用数据、不共用状态、不共用代码路径
 *  (一个是 `daemon/config` + `relayController`,一个是 `hostStore`)。
 *  原来那句「两者共用同一套概念(地址/令牌/谁连着谁)」的注释是不成立的。
 *  ★而且设置面板的惯例本来就是**一个话题一页**(23 个分页里连「Hook 库」「Skill」都各占一页),
 *   「主机」是唯一一个扛着两个不相干话题的页。
 */
/**
 * 保存前的校验。★**返回一句话,而不是把按钮置灰。**
 *
 * 第一版是「名称为空就 disabled」——用户填完地址点保存,按钮毫无反应也没有任何解释,
 * 看起来就是按钮坏了。真机验收时正是卡在这一步:主机一台都没存进去,后面全部步骤都白做,
 * 而现象却是「没有状态条」,完全指不到原因。
 */
function validate(d: HostInput): string {
  if (!d.label.trim()) return '给这台主机起个名字(随便什么,你自己认得就行)'
  if (d.kind === 'ssh') {
    const t = d.sshTarget.trim()
    if (!t) return 'SSH 目标不能为空,形如 用户名@1.2.3.4'
    // ★真机验收就栽在这儿:把 ws://127.0.0.1 填进了 SSH 目标,ssh 真的去连了一台叫
    //   「ws://127.0.0.1」的机器。只查非空是不够的 —— 这个值一眼就能看出填错了框。
    if (/:\/\//.test(t)) return 'SSH 目标不要写 ws:// —— 那是「直接连接」用的。把上面的连接方式改成「直接连接」,或者这里填 用户名@1.2.3.4'
    if (t.includes('/')) return 'SSH 目标里不该有斜杠,形如 用户名@1.2.3.4'
    if (!d.address.trim()) return '远端 daemon 端口不能为空,默认是 6767'
    if (!/^\d+$/.test(d.address.trim())) return '远端 daemon 端口只填数字(daemon 在它自己机器上监听的那个端口)'
    return ''
  }
  const a = d.address.trim()
  if (!a) return '地址不能为空,形如 ws://192.168.1.20:6767'
  if (a.includes('@')) return '这看起来是 SSH 目标 —— 把上面的连接方式改成「通过 SSH 连接」,或者这里填 ws://主机:端口'
  try {
    const u = new URL(normalizeAddress(a))
    if (!u.hostname) return '地址里没有主机名,形如 ws://192.168.1.20:6767'
  } catch { return '地址看不懂,形如 ws://192.168.1.20:6767' }
  return ''
}

/** 直连地址容错:很多人会直接写 `127.0.0.1:6789`,不带 scheme 的话 WebSocket 会当场抛。 */
export function normalizeAddress(a: string): string {
  const v = a.trim()
  if (!v || /^wss?:\/\//i.test(v)) return v
  return `ws://${v}`
}

/**
 * 多主机(第二期 B)。
 *
 * 两条硬约束来自设计文档:
 * ① **断线态必须显式** —— 不能拿缓存假装在线。所以顶上那张状态卡永远说实话,
 *    包括「已断开,N 秒后重连」这种中间态。
 * ② 默认推荐 **SSH 隧道**:daemon 只绑回环,公网上不存在那个端口。直接填地址那条留给
 *    局域网 / Tailscale,并且必须配访问令牌。
 */
export function HostsPane({ hostChip, onHostChipChange, embedded }: {
  /** 底部栏那枚主机按钮的显示方式。★**一份、全局** —— 见下面那个 set-group 里的注释。 */
  hostChip: HostDisplay
  onHostChipChange: (v: HostDisplay) => void
  /** 嵌在「多设备」页里:外层已经有标题,这里不再包 set-group / 外框。 */
  embedded?: boolean
}) {
  const [hosts, setHosts] = useState<RemoteHostView[]>([])
  const [status, setStatus] = useState<HostStatusView | null>(null)
  const [draft, setDraft] = useState<HostInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [formErr, setFormErr] = useState('')
  /** 粘贴配对码那个框,和它下面那句反馈。★只在表单里活着,不进 draft。 */
  const [pairText, setPairText] = useState('')
  const [pairMsg, setPairMsg] = useState('')
  const [ioText, setIoText] = useState('')
  const [ioOpen, setIoOpen] = useState(false)
  const [sshOpen, setSshOpen] = useState(false)
  const [sshTarget, setSshTarget] = useState('')
  const [sshSteps, setSshSteps] = useState<{ label: string; state: 'ok' | 'bad' | 'run'; note?: string }[] | null>(null)

  /**
   * ★★开表单和关表单**只走这一个入口**。原来是四处各写一遍 `setFormErr(''); setDraft(...)`,
   *  而 `pairText` 谁都没清 ⇒ 存完一台之后再点「添加主机」,那个框里还是上一台的配对码;
   *  照着它再点一次「填进表单 → 保存」就又存了同一台机器一遍(用户报的「点击保存,又会存一条」)。
   */
  const openDraft = useCallback((d: HostInput | null) => {
    setFormErr('')
    setPairText('')
    setPairMsg('')
    setDraft(d)
  }, [])

  const reload = useCallback(async () => {
    setHosts(await window.forge.hostsList())
    setStatus(await window.forge.hostsStatus())
  }, [])

  useEffect(() => {
    // 同 RemoteBar:先订阅再拉快照,晚到的快照丢掉。否则刚点完「连接」,
    // 一个更旧的快照会把「已连接」盖回「未连接」。
    let pushed = false
    const off = window.forge.onHostStatus((s) => { pushed = true; setStatus(s) })
    void window.forge.hostsList().then(setHosts)
    void window.forge.hostsStatus().then((s) => { if (!pushed) setStatus(s) })
    return off
  }, [])

  /**
   * ★★正在编辑的那台主机**没了** ⇒ 关掉表单。
   *
   * 用户原话:「我正在编辑主机,然后再去把上面的主机列表里,点击删除,下面的编辑主机依然还在」。
   * 留着不只是难看:那张表单编辑的是一台**已经不存在**的主机,再点一次保存会把它**原地复活**
   * (`upsertHost` 拿着 draft 里的 id 找不到,就当新的追加进去)。
   *
   * ★写成「按列表核对」而不是「在删除按钮里顺手关掉」:主机也可能被**别处**删掉
   * (另一个窗口、导入一份新清单覆盖掉)。堵住删除那一个入口,下次换个入口又漏。
   * ★`draft.id` 为空 = 正在新建,它本来就不在列表里,不能被这条误伤。
   */
  useEffect(() => {
    if (!draft?.id) return
    if (hosts.some((h) => h.id === draft.id)) return
    openDraft(null)
  }, [hosts, draft, openDraft])

  /** 存一台、连上它。★返回新存的 id:按「不在旧列表里」找,upsert 只回整张表。 */
  const saveAndConnect = async (h: HostInput) => {
    const before = new Set(hosts.map((x) => x.id))
    const list = await window.forge.hostsUpsert(h)
    setHosts(list)
    const added = h.id ? list.find((x) => x.id === h.id) : list.find((x) => !before.has(x.id))
    if (added) await window.forge.hostsConnect(added.id)
  }

  const addByCode = async () => {
    const r = parsePairingLink(pairText)
    if (!r.ok) { setPairMsg(r.error); return }
    const v = r.value
    // 同一台(同一把公钥)已经在单子里了:不再存第二条,直接连它。
    const same = v.pubKey ? hosts.find((h) => h.pubKey && h.pubKey === v.pubKey) : undefined
    await run(async () => {
      await saveAndConnect({
        ...EMPTY,
        ...(same ? { id: same.id, icon: same.icon, display: same.display } : {}),
        label: same?.label || v.label || v.address,
        kind: 'direct',
        address: v.address.startsWith('ws') ? v.address : `ws://${v.address}`,
        token: v.token,
        pubKey: v.pubKey ?? '',
        relay: v.relay ?? '',
      })
      setPairText('')
    })
  }

  const addBySsh = async () => {
    const target = sshTarget.trim()
    if (!target) return
    setBusy(true)
    setSshSteps([{ label: '登录', state: 'run' }])
    try {
      const p = await window.forge.hostsSshProbe(target)
      if (!p.ok) {
        setSshSteps(p.step === 'login'
          ? [{ label: '登录', state: 'bad', note: p.error }]
          : [{ label: '登录', state: 'ok' }, { label: '找到 myFlowForge', state: 'bad', note: p.error }])
        return
      }
      setSshSteps([{ label: '登录', state: 'ok' }, { label: '找到 myFlowForge', state: 'ok' }, { label: '连接', state: 'run' }])
      const name = target.replace(/^.*@/, '').replace(/:\d+$/, '')
      await saveAndConnect({ ...EMPTY, label: name, kind: 'ssh', sshTarget: target, address: String(p.port) })
      setSshSteps([{ label: '登录', state: 'ok' }, { label: '找到 myFlowForge', state: 'ok' }, { label: '连接', state: 'ok' }])
      setTimeout(() => { setSshOpen(false); setSshSteps(null); setSshTarget('') }, 900)
    } catch (e) {
      setSshSteps((prev) => [...(prev ?? []).filter((x) => x.state === 'ok'), { label: '连接', state: 'bad', note: e instanceof Error ? e.message : String(e) }])
    } finally {
      setBusy(false)
      await reload()
    }
  }

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false); await reload() }
  }

  // ★★`hostId` 说的是**「选中的是哪台」**,不是「连上了没有」。两者当成一回事,就会出现
  //  「行上写着『当前』、按钮写着『断开』,而它其实正在重连甚至已经放弃」——
  //  用户 2026-09-17 原话:「我也不知道是不是还在重连,还是已经不连了」。
  const connectedId = status?.hostId ?? null
  /** 真的连上了才算 `ready`。断线态必须**显式**,不能拿「选中」冒充「在线」。 */
  const liveState = status?.state ?? null
  const isReady = liveState?.status === 'ready'

  return (
    <div className={embedded ? 'dv-hosts' : 'hosts-pane'}>
      {/* ★★2026-09-02:这里原来有一张「你在哪台机器上干活」的状态卡(本机 / 灰点 / 回到本机),
          **已删**。用户原话:「特别是顶部的本机,这个有展示的必要么?」——没有。
          `shell/StatusBar.tsx` 上已经挂着 `HostSwitcher`(2026-09-04 从标题栏搬到了底部状态栏),
          它做的是同一件事而且做得更好:
          **一直在视野里**(不用打开设置)、点开就是切换菜单、而且**没配过远程主机的人根本看不到它**。
          设置里再摆一张,是同一件事说第二遍;更糟的是它得配三句话解释「灰的是正常的」
          「手机连进来不会让它变色」—— 那三句话本身就是这张卡不该在这儿的证据:
          它在解释一个自己制造的困惑。 */}
      {err && <p className="set-desc" style={{ color: 'var(--err)' }}>{err}</p>}

      <div className={embedded ? '' : 'set-group'}>
        <div className="hosts-list">
          {hosts.map((h) => (
            <div key={h.id} className={`host-row ${connectedId === h.id ? 'active' : ''}`}>
              {/* ★图标在这一行里是**认人**用的,和底部那枚按钮、切换菜单里是同一枚
                  (三处都走 `currentHostIcon`)。原来这张列表是唯一不画它的地方 ——
                  于是「我给它选的图标到底存进去没有」在设置页里根本看不出来。 */}
              <div className="host-ico" aria-hidden="true">{currentHostIcon(h.icon)}</div>
              <div className="info">
                <div className="name">
                  {h.label || '(未命名)'}
                  {/* ★★中转必须排在最前面判。原来这儿只有 ssh / direct 两种,于是**一台走中转的
                      主机被标成「直接连接」** —— 用户当场问的「它这种是不是没走中转?我那边好像
                      还是本地」就是这么来的:配对码里明明带了中转地址,界面上却一个字都不提。
                      连接方式是**看不见**的属性,界面不说就没有第二个地方能说。 */}
                  <span className="host-tag">{h.relay ? (isOfficialRelay(h.relay) ? '官方中转' : '中转') : h.kind === 'ssh' ? 'SSH' : '局域网'}</span>
                  {connectedId === h.id && <span className="host-tag">当前</span>}
                </div>
                {/* ★★★选中这台时,把**真实状态**写出来。原来这一行什么都没有,于是断线、重连中、
                    已放弃三种情况在界面上长得一模一样。
                    ★文案走 `describeHostState` 那一份(设置屏 / 主机屏共用同一个实现)——
                     退避秒数、第几次重试、失败原因都只有那边会跟着协议改,各写一份必然漂移。 */}
                {/* ★★class 不用模板拼。`hostsClassNames.test.ts` 那条守卫只认字面量 ——
                    拼出来的名字它没法证明「每一个都真有 CSS」,所以一律判红,而它判得对:
                    本仓库栽过「CSS 假 class」那类静默失败(样式压根没生效,界面看着只是『淡了点』)。
                    显式映射既让守卫看得懂,也逼我把每个分支的样式都真的写出来。 */}
                {/* ★★★分段链路:A(这台)→ 中转 → B(对面)。用户 2026-09-17 提的 ——
                    「没连接成功,是 A 到中转服务器的问题 还是 中转服务器到 B 的问题」。
                    ★这**不用猜**:中转协议本来就把答案发过来了(没 socket / waiting / peer-online),
                     之前那些信息全被压成一句「连不上」。判据在 `hopDiagnosis`(纯函数 + 测试),
                     这里只负责画 —— 界面上再判一遍就等于有了第二份判据,两份迟早会不一致。
                    ★只在**走中转**且选中这台时画:直连只有一跳,画出来是废话。 */}
                {connectedId === h.id && status?.hops?.viaRelay && (() => {
                  const hops = diagnoseHops(status.hops!)
                  // 节点 = 第一跳的起点 + 每一跳的终点。一个节点「到达了」,当且仅当它前面每一跳都通。
                  const nodes = [hops[0]!.from, ...hops.map((x) => x.to)]
                  const nodeState = (idx: number): 'ok' | 'bad' | 'unknown' => {
                    if (idx === 0) return 'ok'
                    const prev = hops[idx - 1]!
                    return prev.state === 'ok' ? 'ok' : prev.state === 'bad' ? 'bad' : 'unknown'
                  }
                  const broken = hops.find((x) => x.hint)
                  return (
                    <>
                      <div className="host-chain" title={broken?.hint}>
                        {nodes.map((name, i) => {
                          const seg = hops[i - 1]
                          const st = nodeState(i)
                          return (
                            <Fragment key={name + i}>
                              {seg && (
                                <span className={seg.state === 'ok' ? 'chain-seg s-ok' : seg.state === 'bad' ? 'chain-seg s-bad' : 'chain-seg s-unknown'}>
                                  <span className="chain-line" />
                                  {/* ★推算值只标一个 `~` + tooltip。原来这件事占了整整一行
                                      (「后一段时延为推算值(端到端 − 到中转)」),而它一秒钟就读完、
                                      之后永远是噪音 —— 标注的义务不等于每次都占一行。 */}
                                  {seg.rttMs != null && (
                                    <span className="chain-rtt" title={seg.derived ? '推算值:端到端 − 到中转,不是实测' : undefined}>
                                      {seg.derived ? '~' : ''}{seg.rttMs}ms
                                    </span>
                                  )}
                                  {seg.note && <span className="chain-note">{seg.note}</span>}
                                </span>
                              )}
                              <span className="chain-node">
                                <span className={st === 'ok' ? 'chain-dot s-ok' : st === 'bad' ? 'chain-dot s-bad' : 'chain-dot s-unknown'} />
                                {name}
                              </span>
                            </Fragment>
                          )
                        })}
                      </div>
                      {/* ★长句**最多出现一次**:下面那行 host-state 已经在说「断了 / 几秒后重连 / 为什么」,
                          这时候再补一句「那台电脑上的 myFlowForge 没开…」就是两句话抢同一件事。
                          没有 host-state 时(已连上但某一跳不通)才补,否则只挂在 title 上。 */}
                      {broken?.hint && (!liveState || liveState.status === 'ready') && (
                        <div className="host-chain-hint">{broken.hint}</div>
                      )}
                    </>
                  )
                })()}
                {connectedId === h.id && liveState && liveState.status !== 'ready' && (
                  <div className={liveState.status === 'failed' ? 'host-state s-failed'
                    : liveState.status === 'closed' ? 'host-state s-closed' : 'host-state'}>
                    {describeHostState(liveState).text}
                    {liveState.status === 'failed' && (
                      <button className="set-btn" disabled={busy}
                        onClick={() => run(() => window.forge.hostsConnect(h.id))}>重新连接</button>
                    )}
                  </div>
                )}
                <div className="addr">
                  {h.relay
                    // 走中转时**拨的是中转**,`address` 只是「这台机器以后出现在局域网里时的地址」
                    // 的一份记录 —— 把它当成连接目标显示出来,就是在说一件不成立的事。
                    ? relayHost(h.relay)
                    : h.kind === 'ssh' ? `${h.sshTarget || '未填 SSH 目标'} · 远端端口 ${h.address || '6767'}` : (h.address || '未填地址')}
                </div>
              </div>
              <div className="acts">
                {/* ★按钮跟着**真实状态**走,不跟着「选中」走:没连上却写「断开」,是在告诉人一件不成立的事。 */}
                {connectedId === h.id && isReady
                  ? <button className="set-btn" disabled={busy} onClick={() => run(() => window.forge.hostsDisconnect())}>断开</button>
                  : <button className="set-btn primary" disabled={busy} onClick={() => run(() => window.forge.hostsConnect(h.id))}>连接</button>}
                <button className="set-btn" disabled={busy} onClick={() => openDraft({ ...h })}>改名</button>
                <button className="set-btn danger" disabled={busy} onClick={() => run(() => window.forge.hostsRemove(h.id))}>删除</button>
              </div>
            </div>
          ))}
        </div>

        {/* ★★添加只剩两条路(2026-12-22 简化):粘对方的连接码,或者给一个 user@host 走 SSH。
            原来那张表单(连接方式下拉 / 地址 / 端口 / 访问令牌)整张去掉:那些全在连接码里,
            手填的那条还拿不到公钥 —— 配出来是明文。 */}
        <div className="dv-add">
          <input
            value={pairText}
            placeholder="粘贴对方的连接码"
            spellCheck={false}
            onChange={(e) => { setPairText(e.target.value); setPairMsg('') }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addByCode() } }}
          />
          <button className="set-btn primary" disabled={busy || !pairText.trim()} onClick={() => void addByCode()}>添加</button>
        </div>
        {pairMsg && <p className="hosts-formerr">{pairMsg}</p>}
        {sshOpen ? (
          <div className="dv-ssh">
            <div className="dv-add">
              <input
                autoFocus
                value={sshTarget}
                placeholder="用户名@地址"
                spellCheck={false}
                onChange={(e) => { setSshTarget(e.target.value); setSshSteps(null) }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void addBySsh() } }}
              />
              <button className="set-btn primary" disabled={busy || !sshTarget.trim()} onClick={() => void addBySsh()}>连接</button>
              <button className="set-btn" onClick={() => { setSshOpen(false); setSshSteps(null); setSshTarget('') }}>取消</button>
            </div>
            {sshSteps && (
              <ul className="dv-steps">
                {sshSteps.map((x) => (
                  <li key={x.label} className={`dv-step ${x.state}`}>
                    <span className="dv-step-i">{x.state === 'ok' ? '✓' : x.state === 'bad' ? '✕' : '…'}</span>
                    {x.label}{x.note ? <span className="dv-step-n">{x.note}</span> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div className="bot-actions"><button className="set-btn" onClick={() => setSshOpen(true)}>用 SSH 添加…</button></div>
        )}
      </div>

      {draft && (
        <div className="set-group">
          <h4>改名</h4>
          <div className="hosts-form">
            <div className="proj-field full">
              <label>名称</label>
              <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            </div>
            <div className="proj-field">
              <label>图标</label>
              <div className="set-icons" role="radiogroup" aria-label="主机图标">
                {HOST_ICONS.map((o) => {
                  const on = currentHostIcon(draft.icon) === o.icon
                  return (
                    <button type="button" key={o.icon} role="radio" aria-checked={on} aria-label={o.label} title={o.label}
                      className={`set-icon${on ? ' on' : ''}`} onClick={() => setDraft({ ...draft, icon: o.icon })}>
                      {o.icon}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          {formErr && <p className="hosts-formerr">{formErr}</p>}
          <div className="bot-actions">
            <button className="set-btn primary" disabled={busy} onClick={() => {
              if (!draft.label.trim()) { setFormErr('名字不能为空'); return }
              void run(async () => { await window.forge.hostsUpsert(draft); openDraft(null) })
            }}>保存</button>
            <button className="set-btn" disabled={busy} onClick={() => openDraft(null)}>取消</button>
          </div>
        </div>
      )}

    </div>
  )
}
