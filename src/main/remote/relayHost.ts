import { isRelayReject, relayRejectText } from '@shared/remote/relayReject'
import { WebSocket } from 'ws'
import { HttpsProxyAgent } from 'https-proxy-agent'
import { pickProxy, proxyUsable } from './wsProxy'
import type { Identity } from '@shared/remote/e2e'
import { PING, PONG, hostClose, hostData, joinFrame, parseHostEnvelope, roomFor, asRelayStatus } from '@shared/remote/relayWire'
import type { MethodTable } from '../ipc/invokeCtx'
import { serveConnection, type Channel, type TokenAuth } from './serveConnection'
import { hostE2ELink, type E2ELink } from '@shared/remote/e2eChannel'

/**
 * daemon 通过**中转**对外服务。
 *
 * 局域网那条路是 `gateway.ts`(自己监听一个端口,客户端连过来)。这条路反过来:
 * daemon **主动拨号**到中转,占住自己的房间,然后客户端也拨到同一个房间。
 * 这就是"NAT 后面的笔记本也能被远程连上"的全部机制 —— 两端都是出站连接,
 * 不需要端口转发、不需要公网 IP、不需要任何路由器上的配置。
 *
 * ## 三层,各管各的
 *
 * ```
 * 一条 WebSocket 到中转
 *   └─ 按 cid 拆成 N 条逻辑连接        ← 这个文件
 *        └─ 每条外面套一层端到端加密    ← e2eChannel.ts
 *             └─ 里面跑同一套方法表协议  ← serveConnection.ts(和局域网**同一份**)
 * ```
 *
 * ★★最外层和最里层之间**没有任何耦合**:`serveConnection` 不知道有中转,也不知道有加密;
 *  中转不知道有加密,更不知道里面在跑什么。改中间任何一层,另外两层一行不用动。
 *
 * ## 断线重连
 *
 * daemon 是常驻的,中转重启 / 网络抖动都不该让它掉线一整晚,所以这里退避重连。
 * ★★重连时**所有逻辑连接一起作废**:它们的 cid 是上一条中转连接分配的,而且每条上面
 *  那把会话密钥也随之失效。不清干净的话,重连之后中转分配的新 cid 会撞上旧表里的项,
 *  于是新客户端的帧被喂进一把旧密钥 —— 解不开、静默丢,表现是"重连之后手机再也连不上,
 *  但电脑上什么错都没有"。
 */

/** 现在挂在这个房间里的一台设备。★`cid` 是中转分配的编号,踢人时按它点名。 */
export type RelayDevice = { cid: string; label: string; since: number; deviceId?: string }

/** 官方中转今天这台用了多少(中转在 join 时推一帧 status:'quota')。 */
export type RelayUsage = { used: number; limit: number; resetAt?: number }

export type RelayHostStatus =
  | { status: 'off' }
  | { status: 'connecting'; attempt: number }
  /** 连上中转、占住房间了。`peers` = 现在挂着几个客户端,`devices` = 分别是谁。 */
  | { status: 'online'; peers: number; devices: RelayDevice[]; usage?: RelayUsage }
  | { status: 'retrying'; attempt: number; error: string; nextInMs: number; code?: number; usage?: RelayUsage }
  /** 重试也没用的那类(房间被别人占了 / 地址根本不对)。 */
  | { status: 'failed'; error: string }

export type RelayHostOpts = {
  /** 中转地址,`ws://` 或 `wss://`。 */
  relayUrl: string
  /** 这台机器的长期身份。房间号从它的公钥算出来。 */
  identity: Identity
  /** 已经筛过的方法表(见 channelRouting.daemonTable) */
  table: MethodTable
  addSink: (sink: (channel: string, payload: unknown) => void) => () => void
  version: string
  /**
   * 访问令牌。
   * ★★中转这条路上**仍然要令牌**,尽管已经端到端加密了。加密回答的是"谁能听",
   *  令牌回答的是"谁能用" —— 一个知道公钥的人握不了手,但一个**拿到过配对码**又不该
   *  再被信任的设备(旧手机、离职同事)必须能被单独踢掉,而换令牌就是那个开关。
   *  换身份太重(所有设备都要重扫)。
   * ★桌面端按设备发(TokenAuth):「移除」一台只撤它那把,别人不受影响。
   */
  token?: string | TokenAuth
  /**
   * 「app 自身的网络」那个代理(设置 → 网络 的 appProxy)。空着就退到 `https_proxy` 等环境变量。
   *
   * ★★2026-08-31:漏了它的后果是**永远转圈**。`ws` 不认环境变量,不给 agent 就直连;
   *  而直连一个够不着的地址不会报错、不会关闭,就是不回 —— 界面上只能显示「正在连中转」,
   *  和「地址写错」「服务没起来」长得一模一样。理由完整版在 `wsProxy.ts`。
   */
  proxy?: string
  /** 心跳间隔;0 = 不发(测试用)。 */
  pingMs?: number
  onLog?: (msg: string) => void
  onStatus?: (s: RelayHostStatus) => void
  /** 退避参数;false = 不自动重连(测试用) */
  backoff?: { baseMs: number; maxMs: number } | false
}

export type RelayHostHandle = {
  status: () => RelayHostStatus
  /** 房间号 —— 设置界面上那个二维码要用它。 */
  room: string
  /** 点名踢掉一台设备(按 cid)。回 false = 没有这条连接。 */
  kick: (cid: string) => boolean
  close: () => Promise<void>
}

export function startRelayHost(opts: RelayHostOpts): RelayHostHandle {
  const log = opts.onLog ?? (() => {})
  const backoff = opts.backoff === false ? null : opts.backoff ?? { baseMs: 1_000, maxMs: 30_000 }
  const methods = Object.keys(opts.table)
  const room = roomFor(opts.identity.publicKey)

  let ws: WebSocket | null = null
  let state: RelayHostStatus = { status: 'off' }
  let attempt = 1
  let disposed = false
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * ★★心跳。防的是**这条 socket 死了但没人知道**:笔记本合盖、切网、拔网线造出来的
   *  「僵尸」不会触发 close 事件,而同一个房间只准一个 host ⇒ 真主机回来时看到的是
   *  「这个房间已经有一台主机连着了」,而那台就是它自己(2026-09-09 用户真踩到,
   *  卡了半天最后靠 Cloudflare 自己收掉才好)。
   *
   * ★★**必须能容忍「永远收不到 pong」** —— 老中转不认这一帧,它会被
   *  `parseHostEnvelope` 拒掉然后静默丢弃。所以判据是「**曾经**收到过 pong,然后开始丢」,
   *  而不是「没收到 pong」。写成后者的话,连老中转会变成无限重连。
   */
  let beat: ReturnType<typeof setInterval> | null = null
  /** 这个中转认不认心跳。收到过一次 pong 就算认 —— 认了之后才敢拿丢 pong 当断线判据。 */
  let pongSeen = false
  /** 连着丢了几次 pong。收到 pong 清零。 */
  let missed = 0
  const pingMs = opts.pingMs ?? 30_000
  /** 连丢几次算死。2 次 = 最长 ~90 秒发现,比内核 TCP keepalive 的十几分钟好一个量级。 */
  const MISS_LIMIT = 2

  const stopBeat = () => { if (beat) { clearInterval(beat); beat = null } }

  /** cid → 那条逻辑连接的加密层。**这张表的生命周期跟着中转连接走**,重连就清空。 */
  const links = new Map<string, E2ELink>()
  /**
   * 每条逻辑连接是**谁**。★名字来自对方自报(`identify` 帧),握手前只有一个兜底名 ——
   *  所以这里的 `label` 会在几百毫秒内从「远程客户端」变成「zghua 的 iPhone」。
   * ★★这张表是「踢掉某一台」唯一的依据:cid 是中转分配的数字,对人没有意义。
   */
  const peers = new Map<string, RelayDevice>()
  const snapshot = (): RelayDevice[] => [...peers.values()].sort((a, b) => a.since - b.since)
  /** 状态里那两个字段永远一起更新 —— 分开写迟早出现「2 台设备」配一个空列表。 */
  let usage: RelayUsage | undefined
  const pushOnline = () => { if (state.status === 'online') setState({ status: 'online', peers: links.size, devices: snapshot(), usage }) }

  const setState = (s: RelayHostStatus) => {
    state = s
    opts.onStatus?.(s)
  }

  /** 把所有逻辑连接干掉。★重连、关闭、中转说 host 掉线 —— 三条路都走这里。 */
  const dropAllLinks = (why: string) => {
    if (links.size) log(`${why}:丢掉 ${links.size} 条逻辑连接`)
    for (const l of [...links.values()]) {
      try { l.closed() } catch { /* 上层的清理抛了,不该拦住其余的 */ }
    }
    links.clear()
    peers.clear()
  }

  const sendToRelay = (text: string) => {
    try {
      if (ws?.readyState === WebSocket.OPEN) ws.send(text)
    } catch { /* 中转那条断了,close 事件会来收拾 */ }
  }

  /** 一个新客户端进来了:建加密层 → 握完手 → 把 Channel 交给方法表那一层。 */
  const openLink = (cid: string) => {
    // ★同一个 cid 又来一次 open:中转不该这么做,但它是**不可信**的。
    //  照单全收会把上一条的加密状态留在表里被覆盖,而上一条的 closed() 永远不会被调 ——
    //  它挂着的那路广播 sink 就永远摘不掉,daemon 会一直往一条死连接上推事件。
    const existing = links.get(cid)
    if (existing) {
      log(`中转对同一个 cid ${cid} 发了两次 open,先清掉旧的`)
      try { existing.closed() } catch { /* 同上 */ }
    }
    const link = hostE2ELink(
      opts.identity,
      {
        sendRaw: (text) => sendToRelay(hostData(cid, text)),
        closeRaw: (code, reason) => {
          log(`关掉逻辑连接 ${cid}(${code} ${reason})`)
          sendToRelay(hostClose(cid))
          const l = links.get(cid)
          links.delete(cid)
          try { l?.closed() } catch { /* 同上 */ }
          peers.delete(cid)
          pushOnline()
        },
        onLog: log,
      },
      (ch: Channel) => {
        // 握完手了。从这里往下,和局域网那条路**跑的是同一份代码**。
        serveConnection(ch, {
          table: opts.table,
          methods,
          addSink: opts.addSink,
          version: opts.version,
          token: opts.token,
          onLog: log,
          // 「这条连接是谁」—— 名字只在 serveConnection 的闭包里,不报上来的话
          // 界面只能说「连着 2 台设备」,说不出是哪两台(用户原话)。
          onPeer: (info) => {
            const prev = peers.get(cid)
            peers.set(cid, { cid, label: info.label, since: prev?.since ?? Date.now(), deviceId: info.deviceId })
            pushOnline()
          },
        })
      },
    )
    links.set(cid, link)
    // ★先占个位:握手 + identify 要几百毫秒,这期间界面也该看得见「有一台正在连」。
    if (!peers.has(cid)) peers.set(cid, { cid, label: '正在连接…', since: Date.now() })
    pushOnline()
  }

  const closeLink = (cid: string) => {
    const l = links.get(cid)
    if (!l) return
    links.delete(cid)
    peers.delete(cid)
    try { l.closed() } catch { /* 同上 */ }
    pushOnline()
  }

  const scheduleRetry = (why: string, code?: number) => {
    dropAllLinks('中转连接断了')
    if (disposed || !backoff) {
      setState({ status: 'off' })
      return
    }
    const delay = Math.min(backoff.maxMs, backoff.baseMs * 2 ** (attempt - 1))
    setState({ status: 'retrying', attempt, error: why, nextInMs: delay, ...(code ? { code } : {}), ...(usage ? { usage } : {}) })
    retryTimer = setTimeout(() => { attempt++; connect() }, delay)
  }

  /** 重试也没用的失败。★别用退避把同一个错误刷一整晚。 */
  const fail = (why: string) => {
    disposed = true
    dropAllLinks('中转拒绝了我们')
    try { ws?.close() } catch { /* 已关 */ }
    setState({ status: 'failed', error: why })
  }

  /**
   * 拨号选项。**只在这一处决定要不要套代理**,而且不管走不走都留一行日志 ——
   * 「有没有过代理」是这条链路最容易猜错、也最难从现象反推的一件事。
   */
  function wsOptions(): { agent?: HttpsProxyAgent<string> } {
    const pick = pickProxy(opts.proxy, process.env)
    if (!pick.use) { log(`直连中转(${pick.why})`); return {} }
    const usable = proxyUsable(opts.relayUrl, pick.url)
    if (!usable.ok) { log(usable.why); return {} }
    log(`经代理连中转:${pick.url}(来自${pick.from === 'setting' ? '设置' : '环境变量'})`)
    try {
      return { agent: new HttpsProxyAgent(pick.url) }
    } catch (e) {
      // 代理地址畸形是同步抛的。★不能让它把整条中转打死 —— 退回直连并说清楚,
      //  总好过连 retrying 都进不去。
      log(`代理地址用不了(${e instanceof Error ? e.message : String(e)}),改直连`)
      return {}
    }
  }

  function connect() {
    if (disposed) return
    setState({ status: 'connecting', attempt })
    let sock: WebSocket
    try {
      // ★和 `remoteClient` 同一条:**把拨的是谁写进日志**。只写代理地址不写目标,
      //  「中转地址填错了」在日志里就一点痕迹都没有。
      log(`拨 ${opts.relayUrl}(中转)`)
      sock = new WebSocket(opts.relayUrl, wsOptions())
    } catch (e) {
      // 畸形 URL 是**同步抛**的。不接住的话整个 start 当场炸,连一次 retrying 都进不去,
      // 界面永远停在「连接中」。
      return scheduleRetry(e instanceof Error ? e.message : String(e))
    }
    ws = sock

    sock.on('open', () => {
      log(`连上中转 ${opts.relayUrl},认领房间`)
      sendToRelay(JSON.stringify(joinFrame('host', room)))
      missed = 0
      stopBeat()
      if (pingMs > 0) {
        beat = setInterval(() => {
          // ★先判再发:判的是**上一轮**发出去的那些有没有回音。
          if (pongSeen && missed >= MISS_LIMIT) {
            log(`中转连着 ${missed} 次没回心跳,当它已经死了,重连`)
            stopBeat()
            // 主动关掉 ⇒ 'close' 事件 ⇒ 正常退避重连。也让中转那边尽快释放房间。
            try { sock.close(4000, 'heartbeat timeout') } catch { /* 已关 */ }
            return
          }
          missed++
          sendToRelay(PING)
        }, pingMs)
        beat.unref?.()
      }
    })

    sock.on('message', (raw: unknown, isBinary: boolean) => {
      // 中转的协议是文本的。二进制帧一律无视 —— 放行等于多开一条没人测过的路径。
      if (isBinary) return
      const text = String(raw)
      // ★心跳先判。它不是状态帧也不是信封,落到下面只会被当成「看不懂的帧」记一行日志。
      if (text === PONG) { pongSeen = true; missed = 0; return }

      const st = asRelayStatus(text)
      if (st) {
        if (st.status === 'error') {
          // ★"房间已经有一台主机连着了"是**重试也没用**的:要么是自己上一条僵尸连接,
          //  要么真有人占了房间。两种都不该拿退避刷一整晚。
          // ★★僵尸那一种现在**两头都有兜底**:这一侧的心跳会让死连接自己断掉(见 `beat`),
          //  中转那一侧的回收见 `worker.ts` 的 alarm。但**两头都得是新版本** ——
          //  对面还是老版中转时,唯一的出路仍然是人工:设置 → 手机 里把它踢掉,或重新部署中转。
          return fail(st.error || '中转拒绝了这次连接')
        }
        if (st.status === 'quota') {
          if (st.used != null && st.limit != null) usage = { used: st.used, limit: st.limit, resetAt: st.resetAt }
          pushOnline()
          return
        }
        if (st.status === 'waiting' || st.status === 'peer-online') {
          attempt = 1
          setState({ status: 'online', peers: links.size, devices: snapshot(), usage })
        }
        // `peer-offline` 不改状态:房间还占着,只是眼下没人连。逐条连接的生死由
        // 下面的 open/close 信封管,这条状态帧只是个粗粒度提示。
        return
      }

      const env = parseHostEnvelope(text)
      // ★信封坏了只丢这一帧。中转是不可信的,但也可能只是版本不一致 ——
      //  为一帧看不懂的东西把整条中转连接断掉,会连带所有客户端一起下线。
      if (!env) return log('丢弃一条看不懂的中转帧')
      if (env.t === 'open') return openLink(env.cid)
      if (env.t === 'close') return closeLink(env.cid)
      const link = links.get(env.cid)
      // ★★没有这条 cid 的加密层就丢。中转可以在我们已经 close 掉之后再送几帧过来
      //  (它那边的时序),而**凭空建一条**是绝对不行的:那等于让中转决定谁能跟我们握手,
      //  绕过 `open` 这唯一的入口。
      if (!link) return
      link.receive(env.d)
    })

    sock.on('close', (code: number, reason: Buffer) => {
      stopBeat()
      if (disposed) { dropAllLinks('已停止'); return }
      // ★官方中转的额度拒绝只给 close code(44xx),不发 error 帧 —— 照常退避重连,
      //  但把 code 带出去,界面据此说人话(「今天额度用完了」),而不是笼统的「断了」。
      const why = String(reason ?? '') || '和中转的连接断了'
      scheduleRetry(isRelayReject(code) ? relayRejectText(code) : why, isRelayReject(code) ? code : undefined)
    })
    // ★必须接住。不接的话 'error' 会变成 uncaught exception 把整个主进程带走。
    //  清理放在 'close' 里做 —— `ws` 在 error 之后总会再发 close。
    sock.on('error', (e: Error) => log(`中转连接出错:${e.message}`))
  }

  connect()

  return {
    status: () => state,
    room,
    /**
     * 点名踢掉一台设备。
     *
     * ★用户原话:「能不能剔除掉某台设备,如果我发现有僵尸连接,我能不能踢掉」。
     *  心跳(见 `beat`)管的是**我们自己这条**到中转的连接;客户端那一侧的僵尸
     *  ——尤其是老版本的 app,它不发心跳,中转也不敢收——只能人工点掉。
     * ★踢掉 = 关掉那条**逻辑连接**(中转会用 4410 关掉客户端那一头),
     *  不动中转连接本身,别的设备不受影响。
     * ★对方会自己退避重连,所以这也是「重连某一台」的做法。
     */
    kick(cid: string) {
      if (!links.has(cid)) return false
      log(`人工踢掉设备 ${cid}`)
      // ★两步都要:先让中转把对面那一头关掉(它会用 4410),再清掉我们这一侧的状态。
      //  只做前一步的话,`links`/`peers` 里会留一条永远不会再被 close 事件收掉的记录 ——
      //  正好又是一个僵尸,只不过换成我们自己这边的。
      try { sendToRelay(hostClose(cid)) } catch { /* 中转那条断了,下面照样清 */ }
      closeLink(cid)
      return true
    },
    async close() {
      disposed = true
      if (retryTimer) clearTimeout(retryTimer)
      stopBeat()
      dropAllLinks('已停止')
      try { ws?.close(1001, 'going away') } catch { /* 已关 */ }
      ws = null
      setState({ status: 'off' })
    },
  }
}
