/**
 * 中转的撮合核心。**两个适配器共用这一份**(设计文档第八节):
 * `worker.ts`(Cloudflare Workers + Durable Object)和 `node.ts`(任何 VPS / Docker)。
 *
 * ★★**这里没有一行密码学代码,而且永远不该有。**
 *  中转是不可信的哑管道(决策 5):它按房间号把两条连接接起来,然后**原样搬字节**。
 *  它读不懂内容,也没有任何密钥。这不是偷懒 —— 这是它能被放心部署在别人机器上的**唯一理由**。
 *  哪天有人想在这里加一句「解开看看再转发」,那就是把整个安全模型推翻了。
 *
 * ## 房间号就是 daemon 的公钥
 *
 * 不需要额外的注册流程:配对链接里已经有 daemon 公钥,客户端天然知道该进哪个房间。
 * 别人知道公钥也没用 —— 他进得了房间,但握手过不去(没有私钥),连一条命令都发不出。
 *
 * ## 为什么必须有状态(Durable Object)
 *
 * 普通 Worker 是无状态的,撮合不了两条 WebSocket。DO 就是那个「会合点」。
 */

/** 适配器要提供的最小连接抽象。故意不依赖任何具体 WebSocket 实现。 */
export type RelaySocket = {
  /** 把一帧原样发给这条连接。**中转不看内容**,所以类型是不透明的。 */
  send(data: string): void
  close(code?: number, reason?: string): void
}

export type Role = 'host' | 'client'

/** 加入房间时的第一帧。**这是中转唯一会解析的东西。** */
export type JoinFrame = { t: 'join'; role: Role; room: string }

/** 中转发回去的状态帧。也是它唯一会自己生成的东西。 */
export type RelayStatus =
  | { t: 'relay'; status: 'waiting' }
  | { t: 'relay'; status: 'peer-online' }
  | { t: 'relay'; status: 'peer-offline' }
  | { t: 'relay'; status: 'error'; error: string }
  /**
   * 用量帧:这个房间今天(UTC)已经转发了多少字节、上限多少。
   * ★★形状故意是 `t:'relay'` + 一个新的 `status` —— 老版本的三个端(`remoteClient.ts`、
   *  `hostClient.ts`、`relayHost.ts`)都走 `asRelayStatus`,认得 `t:'relay'`,对不认识的
   *  `status` 一律落到最后的 `return` 静默跳过。换成一个新的 `t`(比如 `t:'quota'`)反而危险:
   *  客户端会把它当成密文塞进解密层。
   * ★join 时发、而且**在 waiting / peer-online 之前**发:`remoteClient` 会把最后一条状态记进
   *  `hops.relayStatus` 拿去做诊断,用量帧排在后面就会把真状态盖掉。
   */
  | { t: 'relay'; status: 'quota'; used: number; limit: number; resetAt: number }

/**
 * 中转自己用的 WebSocket 关闭码。**app 那边照抄这张表就能把拒绝原因翻译成人话。**
 *
 * ★★避开了仓库里已经在用的:4400(坏 join / 二进制)、4401(daemon 鉴权失败)、
 *  4403(daemon 说 token 不对)、4408(join / 心跳超时)、4409(房间被占)、4410(host 关掉逻辑连接)、
 *  4499(e2e 计数器用完)。**4401 / 4403 尤其不能复用** —— 客户端看到它们会直接报「token 不对」,
 *  而那跟配额毫无关系。
 * ★配额那几个码的 reason 字符串 = 这张表的 key,同样是机读的。老的四个(4400/4408/4409/4410)
 *  保留原来的 reason 文案(`bad join` / `room busy` …),只是把码收进来,app 认码就行。
 */
export const RELAY_CLOSE_CODES = {
  bad_join: 4400,
  join_timeout: 4408,
  room_busy: 4409,
  closed_by_host: 4410,
  /** 这个房间今天的转发字节用完了(UTC 零点重置) */
  room_quota: 4421,
  /** 同一个 IP 同时开着的房间数到上限 */
  ip_rooms: 4422,
  /** 整台中转今天的总流量用完了,不再接新房间(已经开着的房间照常) */
  global_quota: 4423,
  /** 单条消息太大 */
  msg_too_large: 4424,
  /** 一条连接发得太快 */
  rate_limited: 4425,
  /** 运营者把中转暂停了(RELAY_PAUSED=1) */
  paused: 4426,
  /** 同一个 IP 今天进过的不同房间数到上限 */
  ip_daily_rooms: 4427,
} as const

export type CloseReason = keyof typeof RELAY_CLOSE_CODES

/**
 * 配额。**全部 0 = 不限**(也就是改这一刀之前的行为)。
 * ★字节数按**字符数**算:流过中转的是 JSON 信封 + base64 密文,全是 ASCII,字符数就是字节数;
 *  省掉一次逐帧的 UTF-8 编码。
 */
export type QuotaConfig = {
  /** 每个房间每天(UTC)转发的字节,两个方向合计 */
  roomBytesPerDay: number
  /** 单条消息的字节上限 */
  maxMsgBytes: number
  /** 每条连接每秒的消息数(令牌桶,桶容量 = 2 秒的量) */
  msgPerSec: number
  /** 同一个 IP 同时开着的不同房间数 */
  ipMaxRooms: number
  /** 同一个 IP 每天进入的不同房间数 */
  ipNewRoomsPerDay: number
  /** 整台中转每天转发的字节 */
  globalBytesPerDay: number
  /** 暂停:拒绝一切新的 join,已经连着的不动 */
  paused: boolean
}

const MiB = 1024 * 1024
const GiB = 1024 * MiB

export const QUOTA_UNLIMITED: QuotaConfig = {
  roomBytesPerDay: 0,
  maxMsgBytes: 0,
  msgPerSec: 0,
  ipMaxRooms: 0,
  ipNewRoomsPerDay: 0,
  globalBytesPerDay: 0,
  paused: false,
}

/** 公共中转的默认值。按「首尔小 VPS、每月 1.5 TB」定的:40 GiB/天 × 30 ≈ 1.2 TB。 */
export const QUOTA_DEFAULTS: QuotaConfig = {
  roomBytesPerDay: 300 * MiB,
  // ★12M 不是 1M:手机发图片 / 文件单条最多约 6MB base64,加密后更大;1M 会把发图整个掐断。
  maxMsgBytes: 12 * MiB,
  msgPerSec: 200,
  ipMaxRooms: 4,
  ipNewRoomsPerDay: 12,
  globalBytesPerDay: 40 * GiB,
  paused: false,
}

/** `300M` / `40G` / `1048576` → 字节数。后缀是 1024 进制。解析不了返回 null。 */
export function parseSize(v: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*([kmgt]?)i?b?\s*$/i.exec(v)
  if (!m) return null
  const mul = { '': 1, k: 1024, m: MiB, g: GiB, t: 1024 * GiB }[m[2].toLowerCase() as '' | 'k' | 'm' | 'g' | 't']
  return Math.floor(Number(m[1]) * mul)
}

const truthy = (v: string | undefined) => v === '1' || v === 'true' || v === 'yes'

/**
 * 从环境变量读配额。**Node 和 Worker 共用这一份**,名字和默认值只在这里定义。
 * ★`QUOTA_DISABLED=1` = 全部不限(自建的人想要回原来的行为);`RELAY_PAUSED` 是急停,
 *  不受它影响。
 */
export function quotaFromEnv(env: Record<string, string | undefined>): QuotaConfig {
  const paused = truthy(env.RELAY_PAUSED)
  if (truthy(env.QUOTA_DISABLED)) return { ...QUOTA_UNLIMITED, paused }
  const size = (k: string, d: number) => (env[k] === undefined || env[k] === '' ? d : parseSize(env[k]!) ?? d)
  const int = (k: string, d: number) => {
    const n = Number(env[k])
    return env[k] === undefined || env[k] === '' || !Number.isFinite(n) || n < 0 ? d : Math.floor(n)
  }
  return {
    roomBytesPerDay: size('QUOTA_ROOM_BYTES_PER_DAY', QUOTA_DEFAULTS.roomBytesPerDay),
    maxMsgBytes: size('QUOTA_MAX_MSG_BYTES', QUOTA_DEFAULTS.maxMsgBytes),
    msgPerSec: int('QUOTA_MSG_PER_SEC', QUOTA_DEFAULTS.msgPerSec),
    ipMaxRooms: int('QUOTA_IP_MAX_ROOMS', QUOTA_DEFAULTS.ipMaxRooms),
    ipNewRoomsPerDay: int('QUOTA_IP_NEW_ROOMS_PER_DAY', QUOTA_DEFAULTS.ipNewRoomsPerDay),
    globalBytesPerDay: size('QUOTA_GLOBAL_BYTES_PER_DAY', QUOTA_DEFAULTS.globalBytesPerDay),
    paused,
  }
}

export type CoreOptions = {
  /** 不给 = 不限(改这一刀之前的行为)。 */
  quota?: Partial<QuotaConfig>
  /** 时钟。★注入进来,单测才能跨 UTC 零点、才能测令牌桶。 */
  now?: () => number
}

export type JoinContext = {
  /** 这条连接的来源 IP。不给 = 不做按 IP 的限制。 */
  ip?: string
}

export type JoinResult =
  | { ok: false; code: number; reason: string }
  | { ok: true; cid?: string }

const DAY_MS = 86_400_000

/**
 * ## 为什么 host 那一侧要带 `cid`
 *
 * ★★2026-08-29:这一层原来是**广播** —— host 发的东西给房间里所有客户端。
 *  它在「只有一个客户端」时看起来是对的,多一个就**静默地坏掉**:
 *  daemon 跟中转只有一条 socket,手机和笔记本的 `hs-init` 前后脚到达同一条流上,
 *  daemon 无从分辨这两帧属于两次不同的握手 —— 两把会话密钥会串在一起,
 *  而现象是「第二台设备连上就一直转圈」,没有任何一条错误信息。
 *  当时 `MAX_CLIENTS_PER_ROOM = 4` 等于在宣传一个不存在的能力。
 *
 * 修法是给 host 那一侧套一层**最薄的信封**:每条逻辑连接一个 `cid`(中转分配)。
 * ★客户端那一侧**仍然不套信封** —— 它跟中转是一对一的,`join` 之后就是原样的字节流。
 *  所以手机端的改动只有一句开场白,而 daemon 那边多一个拆信封的循环。
 * ★★中转拆的**只有信封**,`d` 里的一个字节都不看。这一点没有变,也不许变。
 */

/** relay → host / host → relay 的信封。`d` 是**不透明**的。 */
export type HostEnvelope =
  | { t: 'open'; cid: string }
  | { t: 'close'; cid: string }
  | { t: 'data'; cid: string; d: string }

/** cid 的形状:中转自己分配,但 host 发回来的要卡一遍(它来自网络)。 */
const CID_RE = /^[0-9]{1,16}$/

/** 解 host 发来的信封。**任何不对的地方都返回 null。** */
export function parseHostEnvelope(raw: string): HostEnvelope | null {
  let o: unknown
  try {
    o = JSON.parse(raw)
  } catch {
    return null
  }
  if (!o || typeof o !== 'object') return null
  const f = o as Record<string, unknown>
  if (typeof f.cid !== 'string' || !CID_RE.test(f.cid)) return null
  if (f.t === 'close') return { t: 'close', cid: f.cid }
  if (f.t === 'data' && typeof f.d === 'string') return { t: 'data', cid: f.cid, d: f.d }
  return null
}

/** 房间号的合法性。**必须卡死** —— 它来自网络,会被当 Map 的 key。 */
const ROOM_RE = /^[A-Za-z0-9+/=_-]{20,128}$/

export function isValidRoom(room: string): boolean {
  return ROOM_RE.test(room)
}

/**
 * 解 join 帧。**任何不对的地方都返回 null**,由适配器负责关掉那条连接。
 * 中转面向公网,这是它的第一道门,也是唯一一道 —— 后面全是不看内容的转发。
 */
export function parseJoin(raw: string): JoinFrame | null {
  let o: unknown
  try {
    o = JSON.parse(raw)
  } catch {
    return null
  }
  if (!o || typeof o !== 'object') return null
  const f = o as Record<string, unknown>
  if (f.t !== 'join') return null
  if (f.role !== 'host' && f.role !== 'client') return null
  if (typeof f.room !== 'string' || !isValidRoom(f.room)) return null
  return { t: 'join', role: f.role, room: f.room }
}

/** 一个房间同时最多几个客户端。手机 + 笔记本 + 备用,给到 4 够了。 */
export const MAX_CLIENTS_PER_ROOM = 4

type Room = {
  host: RelaySocket | null
  /** cid → 那条客户端连接。★用 Map 不用 Set:host 要能点名回给某一个。 */
  clients: Map<string, RelaySocket>
  /** 下一个 cid。★只增不减 —— 复用编号会让 host 那边一条刚断的连接的迟到数据落到新连接上。 */
  nextCid: number
}

/**
 * 心跳的两个字面量。Cloudflare 的 `setWebSocketAutoResponse` 要求**逐字匹配**,
 * 而它能在**不唤醒 Durable Object** 的前提下替我们回这一帧(省钱,也更准)。
 * ★★**故意不叫 `ping`**:中转对客户端帧的承诺是「原样搬」,而 `ping` 这种四字母词
 *  一个客户端完全可能真的发出来 —— 仓库里就有一条老测试拿它当样本数据。
 *  截住一个可能是真内容的字符串,是在哑管道上开一个静默的洞。
 * ★两种角色**一视同仁**:Cloudflare 的自动应答是按 socket 配的,分不了角色。
 *  只对 host 生效的话,两个适配器行为就不一样了 —— 而 `core.ts` 存在的全部意义就是它们一样。
 */
export const PING = 'relay-ping'
export const PONG = 'relay-pong'

export type RelayCore = ReturnType<typeof createRelayCore>

/**
 * 撮合核心。**没有 I/O,没有定时器,没有全局状态** —— 全部靠适配器喂进来,
 * 所以它在 Node 和 Durable Object 里行为完全一致,也因此能被完整地单测。
 */
export function createRelayCore(opts: CoreOptions = {}) {
  const rooms = new Map<string, Room>()
  const q: QuotaConfig = { ...QUOTA_UNLIMITED, ...opts.quota }
  const now = opts.now ?? Date.now

  // ── 配额的账本。**全在内存里,不落盘**;UTC 零点整本清掉。 ──────────────
  // ★★这里会出现房间号(Map 的 key),但**它们只在内存里**:不打日志、`usage()` 只报总数。
  let day = Math.floor(now() / DAY_MS)
  /** 房间 → 今天转发了多少字节。★独立于 `rooms`:房间被回收、重连之后用量不能清零。 */
  let roomBytes = new Map<string, number>()
  let globalBytes = 0
  /** IP → 今天进过的房间。 */
  let ipDay = new Map<string, Set<string>>()
  /** IP → (房间 → 这个 IP 在里面开着几条连接)。按连接计数,leave 时减。 */
  const ipActive = new Map<string, Map<string, number>>()
  /** 连接 → 它登记在哪个 IP / 房间下。leave 靠它把 `ipActive` 减回去,而且要幂等。 */
  const sockIp = new WeakMap<RelaySocket, { ip: string; room: string }>()
  /** 每条连接一个令牌桶。★WeakMap:连接没了桶跟着没,不用另外清。 */
  const buckets = new WeakMap<RelaySocket, { tokens: number; at: number }>()

  const rollover = () => {
    const d = Math.floor(now() / DAY_MS)
    if (d === day) return
    day = d
    roomBytes = new Map()
    globalBytes = 0
    ipDay = new Map()
  }

  const trackIp = (sock: RelaySocket, ip: string | undefined, room: string) => {
    if (!ip) return
    let m = ipActive.get(ip)
    if (!m) ipActive.set(ip, (m = new Map()))
    m.set(room, (m.get(room) ?? 0) + 1)
    sockIp.set(sock, { ip, room })
  }
  const untrackIp = (sock: RelaySocket) => {
    const t = sockIp.get(sock)
    if (!t) return
    sockIp.delete(sock)
    const m = ipActive.get(t.ip)
    if (!m) return
    const n = (m.get(t.room) ?? 1) - 1
    if (n > 0) m.set(t.room, n)
    else m.delete(t.room)
    if (m.size === 0) ipActive.delete(t.ip)
  }

  /** 令牌桶。桶容量 = 2 秒的量,容得下一阵突发(比如终端刷屏),压得住持续灌。 */
  const takeToken = (sock: RelaySocket): boolean => {
    if (q.msgPerSec <= 0) return true
    const cap = q.msgPerSec * 2
    const t = now()
    let b = buckets.get(sock)
    if (!b) buckets.set(sock, (b = { tokens: cap, at: t }))
    b.tokens = Math.min(cap, b.tokens + ((t - b.at) / 1000) * q.msgPerSec)
    b.at = t
    if (b.tokens < 1) return false
    b.tokens -= 1
    return true
  }

  const quotaFrame = (roomId: string) =>
    JSON.stringify({
      t: 'relay',
      status: 'quota',
      used: roomBytes.get(roomId) ?? 0,
      limit: q.roomBytesPerDay,
      resetAt: (day + 1) * DAY_MS,
    } satisfies RelayStatus)

  /**
   * 配额拒绝:**只用关闭码**(reason = 码表的 key),不发 error 状态帧。
   * ★★故意的:老版本的三个端收到 `status:'error'` 都会进 `failed`、**不再重试**(那是给「房间被占」
   *  设计的)。配额是会在 UTC 零点自己恢复的,老 daemon 要是因此永久停在 failed,
   *  第二天就得有人手动去重启它。只给关闭码的话,老端把它当普通断线、按退避(≤30 秒)重连,
   *  每次 join 被便宜地拒掉,零点一过自己就回来了;新端读关闭码显示原因。
   * ★`_why` 只是给读代码的人看的人话,不上线。
   */
  const reject = (_sock: RelaySocket, reason: CloseReason, _why: string): JoinResult =>
    ({ ok: false, code: RELAY_CLOSE_CODES[reason], reason })

  /** 配额相关的准入检查。过了返回 null。**一律在 `roomOf` 之前做** —— 被拒的不许造出空房间。 */
  const admit = (sock: RelaySocket, roomId: string, ip: string | undefined): JoinResult | null => {
    if (q.paused) return reject(sock, 'paused', '中转暂停服务中')
    rollover()
    if (q.roomBytesPerDay > 0 && (roomBytes.get(roomId) ?? 0) >= q.roomBytesPerDay) {
      return reject(sock, 'room_quota', '这个房间今天的中转流量用完了(UTC 零点重置)')
    }
    const live = rooms.get(roomId)
    const isNewRoom = !live || (!live.host && live.clients.size === 0)
    // ★总量用完只拦**新房间**:已经在用的房间(比如手机断线重连回一个 host 还在的房间)照常。
    if (q.globalBytesPerDay > 0 && isNewRoom && globalBytes >= q.globalBytesPerDay) {
      return reject(sock, 'global_quota', '这台中转今天的总流量用完了(UTC 零点重置)')
    }
    if (ip) {
      const active = ipActive.get(ip)
      if (q.ipMaxRooms > 0 && !active?.has(roomId) && (active?.size ?? 0) >= q.ipMaxRooms) {
        return reject(sock, 'ip_rooms', '同一网络同时开着的房间太多了')
      }
      const seen = ipDay.get(ip)
      if (q.ipNewRoomsPerDay > 0 && !seen?.has(roomId) && (seen?.size ?? 0) >= q.ipNewRoomsPerDay) {
        return reject(sock, 'ip_daily_rooms', '同一网络今天进过的房间太多了(UTC 零点重置)')
      }
    }
    return null
  }

  /** 记一笔转发。★房间超额时这一帧丢掉、整间关掉:host 和所有客户端都收到 4421。 */
  const account = (roomId: string, room: Room, n: number): boolean => {
    rollover()
    const used = (roomBytes.get(roomId) ?? 0) + n
    if (q.roomBytesPerDay > 0 && used > q.roomBytesPerDay) {
      roomBytes.set(roomId, q.roomBytesPerDay)
      // ★只给关闭码,不发 error 帧 —— 理由同 `reject`。
      for (const s of [room.host, ...room.clients.values()]) s?.close(RELAY_CLOSE_CODES.room_quota, 'room_quota')
      return false
    }
    if (q.roomBytesPerDay > 0) roomBytes.set(roomId, used)
    globalBytes += n
    return true
  }

  const roomOf = (id: string): Room => {
    let r = rooms.get(id)
    if (!r) {
      r = { host: null, clients: new Map(), nextCid: 1 }
      rooms.set(id, r)
    }
    return r
  }

  /** 房间空了就删掉,否则一个公网中转跑几个月会攒出一堆空壳。 */
  const gcRoom = (id: string) => {
    const r = rooms.get(id)
    if (r && !r.host && r.clients.size === 0) rooms.delete(id)
  }

  const status = (s: RelayStatus) => JSON.stringify(s)

  return {
    /** 只读:给适配器做健康检查 / 指标用。 */
    stats: () => ({
      rooms: rooms.size,
      connections: [...rooms.values()].reduce((n, r) => n + (r.host ? 1 : 0) + r.clients.size, 0),
    }),

    /**
     * 只读:今天的**总量**和各项上限,给 `/healthz` 用。
     * ★★只有聚合数字,**没有任何房间号或 IP** —— README 的承诺。
     */
    usage: () => {
      rollover()
      return {
        day: new Date(day * DAY_MS).toISOString().slice(0, 10),
        globalBytes,
        resetAt: (day + 1) * DAY_MS,
        paused: q.paused,
        limits: {
          roomBytesPerDay: q.roomBytesPerDay,
          maxMsgBytes: q.maxMsgBytes,
          msgPerSec: q.msgPerSec,
          ipMaxRooms: q.ipMaxRooms,
          ipNewRoomsPerDay: q.ipNewRoomsPerDay,
          globalBytesPerDay: q.globalBytesPerDay,
        },
      }
    },

    /**
     * **重建**一条已经存在的连接,不发任何帧、不分配新 cid。
     *
     * ★★这是给 Cloudflare 的 Durable Object 用的:开了 hibernation 之后,DO 在空闲时会被
     *  整个卸载,**内存里的 `rooms` 全没了**,而 WebSocket 连接**还活着** —— 下一帧到达时
     *  DO 被唤醒,拿到的是一个全新的 `createRelayCore()`。不重建的话,那一帧会落进一个
     *  空房间里被静默丢掉,**症状是「挂了一晚上之后手机再也收不到东西,而两边都显示连着」**。
     *
     * ★为什么不能直接调 `join()` 重建:它会发状态帧(对面会收到一串莫名其妙的 `peer-online`)、
     *  会给客户端**分配新的 cid**(host 那边记的还是旧的,于是每一帧都投递不到)。
     *  重建要的是「原样放回去」,和加入是两件事。
     *
     * ★`nextCid` 要推到所有已恢复 cid 之后 —— 否则下一个新客户端会拿到一个仍在用的编号,
     *  两条逻辑连接的数据就串了。
     */
    restore(sock: RelaySocket, roomId: string, role: Role, cid?: string, ip?: string): void {
      if (!isValidRoom(roomId)) return
      const room = roomOf(roomId)
      if (role === 'host') {
        // ★已经有 host 了就不覆盖:同一个房间只准一个,恢复期也不例外。
        if (!room.host) { room.host = sock; trackIp(sock, ip, roomId) }
        return
      }
      if (!cid) return
      room.clients.set(cid, sock)
      // ★恢复时不做准入检查(连接本来就在),但 IP 要记回去,否则醒来之后按 IP 的并发限制形同虚设。
      trackIp(sock, ip, roomId)
      const n = Number(cid)
      if (Number.isFinite(n) && n >= room.nextCid) room.nextCid = n + 1
    },

    /**
     * 一条连接声明自己要加入哪个房间。
     *
     * 拒绝时返回 `{ ok: false }`(适配器应当关掉它)。客户端接受时**带回一个 cid** ——
     * 适配器要把它记住,后面每一帧转发都要用。
     */
    join(sock: RelaySocket, frame: JoinFrame, ctx: JoinContext = {}): JoinResult {
      const denied = admit(sock, frame.room, ctx.ip)
      if (denied) return denied
      const room = roomOf(frame.room)
      const busy: JoinResult = { ok: false, code: RELAY_CLOSE_CODES.room_busy, reason: 'room busy' }
      /** 准入成功之后的登记。★在发任何状态帧**之前**先发用量帧(理由见 `RelayStatus` 的 quota)。 */
      const admitted = () => {
        trackIp(sock, ctx.ip, frame.room)
        if (ctx.ip) {
          let seen = ipDay.get(ctx.ip)
          if (!seen) ipDay.set(ctx.ip, (seen = new Set()))
          seen.add(frame.room)
        }
        if (q.roomBytesPerDay > 0) sock.send(quotaFrame(frame.room))
      }
      if (frame.role === 'host') {
        // ★★同一个房间只能有一个 host,**第二个来的直接拒**。
        //  换成「后来的赢」看起来更顺手(daemon 断线重连不用等旧 socket 超时),但那条路是错的:
        //  房间号是从 **公开的** 公钥算出来的,任何扫过一次配对码的人都拿得到 ——
        //  于是"后来的赢"等于给了每一个见过那个二维码的人一个把真 daemon 永久挤下线的开关。
        //  代价(僵尸 socket 占着房间)由适配器的 keepalive 解决:那是"怎么发现连接死了"的问题,
        //  不该用放宽准入来绕。
        if (room.host) {
          sock.send(status({ t: 'relay', status: 'error', error: '这个房间已经有一台主机连着了' }))
          gcRoom(frame.room)
          return busy
        }
        room.host = sock
        admitted()
        // 已经在等的客户端立刻知道主机上线了
        for (const c of room.clients.values()) c.send(status({ t: 'relay', status: 'peer-online' }))
        sock.send(status({ t: 'relay', status: room.clients.size ? 'peer-online' : 'waiting' }))
        // ★等在房间里的客户端,要**逐个**向新上线的 host 报到 —— 否则 host 手上没有它们的 cid,
        //  它们发的第一帧到达时 host 会看到一个自己从没 open 过的连接。
        for (const cid of room.clients.keys()) sock.send(JSON.stringify({ t: 'open', cid }))
        return { ok: true }
      }
      if (room.clients.size >= MAX_CLIENTS_PER_ROOM) {
        sock.send(status({ t: 'relay', status: 'error', error: '这个房间的客户端数已达上限' }))
        gcRoom(frame.room)
        return busy
      }
      const cid = String(room.nextCid++)
      room.clients.set(cid, sock)
      admitted()
      sock.send(status({ t: 'relay', status: room.host ? 'peer-online' : 'waiting' }))
      if (room.host) {
        room.host.send(status({ t: 'relay', status: 'peer-online' }))
        room.host.send(JSON.stringify({ t: 'open', cid }))
      }
      return { ok: true, cid }
    },

    /**
     * 转发一帧。**`d` 原样搬,不解析、不改写、不记录。**
     *
     * client 发的 → 套上它的 cid 交给 host
     * host 发的 → 拆开信封,只给信封点名的那一个客户端
     *
     * ★`cid` 是客户端那一侧的编号,由适配器在 join 时记下来再传回来。host 那一侧不传 ——
     *  它写在信封里。
     */
    relay(from: RelaySocket, roomId: string, role: Role, data: string, cid?: string): void {
      // ★★心跳:`"ping"` 原地回 `"pong"`,**绝不转发**。
      //
      //  为什么需要它:同一个房间只准一个 host(见 `join`),而一条**死了但没关**的 socket
      //  (笔记本合盖、切网、拔网线)会把房间**永久**占住 —— 真主机回来时只会看到
      //  「这个房间已经有一台主机连着了」,而它自己就是那台。2026-09-09 用户真踩到了。
      //  core.ts 原来那句注释说这个代价「由适配器的 keepalive 解决」,但那只在 `node.ts`
      //  里兑现了,`worker.ts`(Cloudflare)一行都没有 —— 而那正是他在用的那一版。
      //
      // ★放在最前面、在 `rooms.get` **之前**:房间可能已经没了(对面刚走),而心跳的意义
      //  恰恰是「这条 socket 还活着吗」,不该因为房间空了就不回。
      // ★★对**老中转**是安全的:host 发的 `"ping"` 过不了 `parseHostEnvelope`,老版本
      //  会静默丢掉(见下面 `if (!env) return`)—— 不会断连接、也不会被当数据转给谁。
      //  所以发心跳的一侧必须能容忍「永远收不到 pong」,判据见 `relayHost.ts`。
      //
      // ★配额的两道闸放在心跳**之前**:它们只看长度和频率,不看内容;心跳洪水也是洪水。
      if (q.maxMsgBytes > 0 && data.length > q.maxMsgBytes) {
        from.close(RELAY_CLOSE_CODES.msg_too_large, 'msg_too_large')
        return
      }
      if (!takeToken(from)) {
        from.close(RELAY_CLOSE_CODES.rate_limited, 'rate_limited')
        return
      }
      if (data === PING) { from.send(PONG); return }
      const room = rooms.get(roomId)
      if (!room) return
      if (role === 'client') {
        // ★客户端之间**永远不互相转发**。它们彼此没有会话密钥,转过去也只是垃圾;
        //  更要紧的是,那会让一个客户端能往另一个客户端灌东西。
        if (cid && room.host && account(roomId, room, data.length)) {
          room.host.send(JSON.stringify({ t: 'data', cid, d: data }))
        }
        return
      }
      const env = parseHostEnvelope(data)
      // ★信封坏了就丢这一帧,**不断 host** —— host 那条连接上驮着这个房间所有客户端,
      //  为一帧坏数据把它断掉是把别人的会话一起赔进去。
      if (!env) return
      const target = room.clients.get(env.cid)
      if (!target) return   // 客户端刚走、响应还在路上:正常时序,静默丢
      if (env.t === 'data') {
        if (account(roomId, room, data.length)) target.send(env.d)
        return
      }
      // host 主动关掉某一条
      room.clients.delete(env.cid)
      target.close(RELAY_CLOSE_CODES.closed_by_host, 'closed by host')
      if (room.clients.size === 0) room.host?.send(status({ t: 'relay', status: 'peer-offline' }))
    },

    /** 一条连接断了。客户端要带上它的 cid。 */
    leave(sock: RelaySocket, roomId: string, role: Role, cid?: string): void {
      // ★放在最前面:不管房间还在不在,这条连接占的 IP 名额都要还回去。幂等。
      untrackIp(sock)
      const room = rooms.get(roomId)
      if (!room) return
      if (role === 'host') {
        if (room.host !== sock) return
        room.host = null
        for (const c of room.clients.values()) c.send(status({ t: 'relay', status: 'peer-offline' }))
      } else {
        if (cid && room.clients.get(cid) === sock) {
          room.clients.delete(cid)
          // host 要知道这条逻辑连接没了,好把它那一侧的会话状态清掉。
          room.host?.send(JSON.stringify({ t: 'close', cid }))
        }
        // ★只有最后一个客户端走了才告诉 host。还剩人连着却报「对端离线」,
        //  会让 daemon 以为没人在看,进而停掉本该继续推的事件。
        if (room.clients.size === 0) room.host?.send(status({ t: 'relay', status: 'peer-offline' }))
      }
      gcRoom(roomId)
    },
  }
}
