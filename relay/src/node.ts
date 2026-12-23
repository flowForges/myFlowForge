import type { IncomingMessage } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { RELAY_CLOSE_CODES, createRelayCore, parseJoin, type QuotaConfig, type RelaySocket, type Role } from './core.js'

/**
 * 这条连接的来源 IP。
 * ★★只有 `trustProxy` 时才看头:直接暴露在公网上时,`X-Forwarded-For` 谁都能伪造,
 *  信了它按 IP 的限制就等于没有。套了 Caddy / nginx 时 socket 地址永远是反代自己(127.0.0.1),
 *  这时**必须**开 `TRUST_PROXY=1`,否则所有人共用一个 IP 名额。
 * ★XFF 取**最右边**那个:反代是往后追加的,最右边是它亲眼看到的对端;左边的都可能是客户端自己写的。
 */
export function clientIp(req: IncomingMessage, trustProxy: boolean): string | undefined {
  const norm = (ip: string | undefined) => {
    const v = ip?.trim()
    if (!v) return undefined
    return v.startsWith('::ffff:') ? v.slice(7) : v
  }
  if (trustProxy) {
    const cf = req.headers['cf-connecting-ip']
    if (typeof cf === 'string' && cf.trim()) return norm(cf)
    const xff = req.headers['x-forwarded-for']
    const raw = Array.isArray(xff) ? xff.join(',') : xff
    if (raw) {
      const parts = raw.split(',').map((p) => p.trim()).filter(Boolean)
      if (parts.length) return norm(parts[parts.length - 1])
    }
  }
  return norm(req.socket.remoteAddress)
}

/**
 * Node / Docker 适配器(设计文档第八节的 `node.ts`)。
 *
 * 给有 VPS 的人用,`docker run` 一条命令。撮合逻辑和 Cloudflare Worker 版**是同一份**
 * (`core.ts`),这里只负责把 `ws` 的 API 接上去。
 *
 * ⚠️ 文档里的提醒照抄一遍:**别把自己的小带宽 VPS 当公共中转。**
 * 中转是全流量转发。放 Cloudflare 上带宽是 Cloudflare 出的;VPS 应该留着跑 daemon。
 */

export type RelayOptions = {
  port: number
  host?: string
  /** 一条连接在说出 join 之前最多能赖多久。默认 10 秒。 */
  joinTimeoutMs?: number
  /** 单帧字节上限。默认 32 MiB,和 Cloudflare 的上限对齐。 */
  maxFrameBytes?: number
  /**
   * 心跳间隔。★这不是可有可无的优化 —— `core.ts` 里「同一个房间只准一个 host」是刻意的
   *  (理由见那儿),代价是一条**死掉但 TCP 还没超时**的 host 连接会把真 daemon 挡在门外。
   *  内核默认的 TCP keepalive 要十几分钟才发现;笔记本合盖、切网、拔网线全都会造出这种僵尸。
   *  这里每 `pingMs` 打一次 ping,连着两次没有 pong 就断 —— 把那十几分钟压到 ~1 分钟。
   *  0 = 关掉(测试里用)。
   */
  pingMs?: number
  /**
   * 挂到一个已有的 http server 上,而不是自己 listen。
   * ★可执行入口(`main.ts`)用它,好让 `/healthz` 和 WebSocket 共用一个端口 ——
   *  分两个端口只会让 Docker / 反代的配置多一行,换不来任何东西。
   * ★给了 `server` 就**不要**再传 `port`/`host` 去 listen:由调用方去 listen。
   */
  server?: import('node:http').Server
  /** 配额。不给 = 不限(改这一刀之前的行为)。可执行入口用 `quotaFromEnv(process.env)`。 */
  quota?: Partial<QuotaConfig>
  /** 信不信反代给的 `X-Forwarded-For` / `CF-Connecting-IP`。见 `clientIp`。 */
  trustProxy?: boolean
  /** 时钟,测试用。 */
  now?: () => number
  onLog?: (msg: string) => void
}

export type RelayHandle = {
  port: number
  stats: () => { rooms: number; connections: number }
  /** 今天的总量和各项上限。只有聚合数字。 */
  usage: ReturnType<typeof createRelayCore>['usage']
  close: () => Promise<void>
}

export async function startRelay(opts: RelayOptions): Promise<RelayHandle> {
  const log = opts.onLog ?? (() => {})
  const joinTimeoutMs = opts.joinTimeoutMs ?? 10_000
  const maxFrameBytes = opts.maxFrameBytes ?? 32 * 1024 * 1024
  const pingMs = opts.pingMs ?? 30_000
  const core = createRelayCore({ quota: opts.quota, now: opts.now })
  const trustProxy = opts.trustProxy ?? false
  /** 上一轮 ping 之后有没有收到过 pong。挂在 socket 上,免得再开一张表。 */
  const alive = new WeakMap<WebSocket, boolean>()

  const wss = opts.server
    ? new WebSocketServer({ server: opts.server, maxPayload: maxFrameBytes })
    : new WebSocketServer({ host: opts.host ?? '0.0.0.0', port: opts.port, maxPayload: maxFrameBytes })
  // ★挂在别人的 server 上时不会有 'listening' —— 那是调用方 listen 之后的事。
  if (!opts.server) {
    await new Promise<void>((res, rej) => {
      wss.once('listening', res)
      wss.once('error', rej)
    })
  }

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    const ip = clientIp(req, trustProxy)
    const sock: RelaySocket = {
      send: (d) => {
        // 对面可能已经断了。中转绝不能因为一条连接挂了就崩 —— 它服务的是别人的所有会话。
        try {
          if (ws.readyState === ws.OPEN) ws.send(d)
        } catch {
          /* 那条连接的事,不影响别人 */
        }
      },
      close: (code, reason) => {
        try {
          ws.close(code ?? 1000, reason ?? '')
        } catch {
          /* 已经关了 */
        }
      },
    }

    alive.set(ws, true)
    ws.on('pong', () => alive.set(ws, true))

    // ★客户端的 cid 由中转在 join 时分配,之后每一帧转发都要用它 —— 记在这条连接上。
    let joined: { room: string; role: Role; cid?: string } | null = null

    // ★没说 join 就一直连着的,踢掉。不然任何人都能靠攒空连接把中转的文件描述符耗光。
    const timer = setTimeout(() => {
      if (!joined) {
        log('踢掉一条迟迟不 join 的连接')
        sock.close(RELAY_CLOSE_CODES.join_timeout, 'join timeout')
      }
    }, joinTimeoutMs)

    ws.on('message', (raw: unknown, isBinary: boolean) => {
      // ★二进制帧一律拒。协议是文本的;放行二进制等于多开一条没人测过的路径。
      if (isBinary) return sock.close(RELAY_CLOSE_CODES.bad_join, 'binary not supported')
      const data = String(raw)

      if (!joined) {
        const frame = parseJoin(data)
        if (!frame) {
          log('第一帧不是合法的 join,关掉')
          return sock.close(RELAY_CLOSE_CODES.bad_join, 'bad join')
        }
        const res = core.join(sock, frame, { ip })
        if (!res.ok) {
          // ★日志里**不写房间号也不写 IP**,只写被拒的原因。
          if (res.code !== RELAY_CLOSE_CODES.room_busy) log(`拒绝 join:${res.reason} role=${frame.role}`)
          return sock.close(res.code, res.reason)
        }
        joined = { room: frame.room, role: frame.role, cid: res.cid }
        clearTimeout(timer)
        log(`join role=${frame.role}`)
        return
      }
      // ★★join 之后这里**不看内容**,原样搬。中转是哑管道 —— 这一行是整个安全模型的落点。
      core.relay(sock, joined.room, joined.role, data, joined.cid)
    })

    ws.on('close', () => {
      clearTimeout(timer)
      if (joined) core.leave(sock, joined.room, joined.role, joined.cid)
    })
    // ★错误事件**必须接住**。不接的话 'error' 会变成 uncaught exception 把整个中转带走 ——
    //  一条连接的问题干掉所有人的会话。这一点是这个监听器存在的主要理由。
    //
    // ★这里的 leave 是 close 的**冗余兜底**,而且测试钉不住它:`ws` 在 error 之后总会再发 close,
    //  所以把它删掉没有任何可观察的差别(变异测试确认过,这是个等价变异)。留着的理由是
    //  `core.leave` 本身幂等,多调一次没代价,而万一某条错误路径真的不发 close,
    //  代价是一个永远回收不掉的房间 —— 一台长跑几个月的公网中转经不起这个。
    ws.on('error', () => {
      clearTimeout(timer)
      if (joined) core.leave(sock, joined.room, joined.role, joined.cid)
    })
  })

  // ★`unref()`:心跳不该成为「进程为什么不退出」的原因。中转是长跑进程,但测试里
  //  起完就关,一个还在跑的 interval 会让 vitest 挂在那儿等。
  const heartbeat = pingMs > 0
    ? setInterval(() => {
        for (const c of wss.clients) {
          if (alive.get(c) === false) { try { c.terminate() } catch { /* 已关 */ } ; continue }
          alive.set(c, false)
          try { c.ping() } catch { /* 已关 */ }
        }
      }, pingMs).unref()
    : null

  // 挂在别人的 server 上时 `wss.address()` 是 null(还没 listen),回落到传进来的端口。
  const addr = wss.address() as { port: number } | null
  const port = addr?.port ?? opts.port
  if (!opts.server) log(`中转在 ws://${opts.host ?? '0.0.0.0'}:${port}`)

  return {
    port,
    stats: core.stats,
    usage: core.usage,
    close: () =>
      new Promise<void>((res) => {
        if (heartbeat) clearInterval(heartbeat)
        for (const c of wss.clients) {
          try {
            c.terminate()
          } catch {
            /* 无所谓 */
          }
        }
        // ★挂在别人的 server 上时,关掉的只是 WebSocket 那一层;http server 归调用方关。
        wss.close(() => res())
      }),
  }
}
