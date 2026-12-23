# myFlowForge 中转

把 NAT 后面的电脑和你的手机接起来的那个东西。**两百多行,二十分钟能读完 —— 请在部署前读一遍。**

## 它是什么

一个哑管道。一台 daemon（host）和若干客户端靠**同一个房间号**在这里碰头，之后它做的
全部事情是：把 A 说的话原样念给 B 听。

房间号 = `base64(daemon 的长期公钥)`。两端各自算得出，**不需要在这里注册任何东西** ——
这就是"部署完就能用"的全部依据。

## 它做不到什么

- **读不到内容。** 两端之间是端到端加密的（`src/shared/remote/e2e.ts`，主仓）。
  流过这里的每一个字节都是密文，中转没有密钥，永远不会有。
- **冒充不了 daemon。** 客户端认的是配对时从电脑屏幕上搬过来的那把公钥；握手要用长期私钥
  签名。占了房间也签不出来。
- **改不了一个字节而不被发现。** 密文带认证标签，改一位就解不开。

它唯一能做的坏事是**丢包**。那是拒绝服务，不是泄密。这就是"中转不可信"的确切含义 ——
也是为什么你可以放心把它部署在别人的机器上。

## 它故意不做什么

- 不落盘、不记内容、不做统计。`/healthz` 只报数字，**不含房间号**（那是可关联的信息）。
  配额的账本也只在内存里，日志里不写房间号、不写 IP。
- 不做鉴权。谁都能连，连上也拿不到任何东西（见上）。加鉴权只会给自建多一道坎，
  换不来任何安全性。
- 不依赖主仓的任何代码。它要能被单独 clone 出去部署。

## 跑起来

### Docker（推荐给有 VPS 的人）

```bash
docker build -t myflowforge-relay .
docker run -d --restart=always -p 8787:8787 --name relay myflowforge-relay
```

然后在 app 里填 `ws://你的服务器:8787`。**生产上请套一层 TLS**（Caddy / nginx 反代到
`wss://`）—— 不是为了内容（内容本来就是密文），而是为了别让沿途的人知道你在跟谁通信。

### 直接跑

```bash
npm install && npm run build && npm start
```

环境变量：`PORT`（默认 8787）、`HOST`（默认 0.0.0.0），以及下面「作为公共中转」那一组。

### Cloudflare Workers（不想管服务器就选这个）

```bash
npm install
npx wrangler deploy
```

然后在 app 里填 `wss://myflowforge-relay.<你的账号>.workers.dev/`。

**为什么推荐它**：中转是全流量转发，而这里的带宽是 Cloudflare 出的；你那台 VPS 应该留着跑 daemon。

★**一个 Worker 只有一个 Durable Object 实例**，所有房间都在它里面（和 Node 版完全一样，
撮合核心本来就是多房间的）。按房间分实例需要在 WebSocket 升级**之前**就知道房间号，
也就只能放进 URL —— 而房间号是 daemon 的公钥，**放进 URL 等于写进 Cloudflare 的日志**。
这份东西连 `/healthz` 都不报房间号，不会为了扩展性把它交出去。
代价是单实例的吞吐上限：自建（自己那几台设备）远远够用，要做公共服务请另想办法。

★★**Worker 那条路没有自动化测试**：跑它要 miniflare / wrangler 的运行时。
能测的部分（撮合、hibernation 醒来后的重建、cid 分配）都在 `core.ts` 里，那边是全覆盖的；
`worker.ts` 只剩「把 Cloudflare 的 API 接上去」这一层，**必须真部署一次才算验过**。

## ⚠️ 别把自己的小带宽 VPS 当公共中转

中转是**全流量转发**：两端之间的每一个字节都从这里过一遍。你的带宽会被所有用它的人一起
花掉。放 Cloudflare 上带宽是 Cloudflare 出的；VPS 应该留着跑 daemon。

## 作为公共中转

真要拿一台小 VPS 给别人用（比如首尔那台、每月 1.5 TB），**配额默认就是开着的**。
全部在内存里记账，UTC 零点清零，不落盘。所有数值 `0` = 不限；字节数可以写 `300M` / `40G`（1024 进制）。

| 环境变量 | 默认 | 是什么 |
|---|---|---|
| `QUOTA_ROOM_BYTES_PER_DAY` | `300M` | 每个房间每天转发的字节，两个方向合计。超了整间关掉，当天再进也被拒 |
| `QUOTA_MAX_MSG_BYTES` | `12M` | 单条消息上限。超了丢掉并关掉发的那一条 |
| `QUOTA_MSG_PER_SEC` | `200` | 每条连接每秒的消息数（令牌桶，能攒 2 秒的量） |
| `QUOTA_IP_MAX_ROOMS` | `4` | 同一个 IP 同时开着的不同房间数 |
| `QUOTA_IP_NEW_ROOMS_PER_DAY` | `12` | 同一个 IP 每天进入的不同房间数 |
| `QUOTA_GLOBAL_BYTES_PER_DAY` | `40G` | 整台中转每天的总量。超了**只拒新房间**，已经开着的房间照常（直到它自己的配额） |
| `RELAY_PAUSED` | 关 | `1` = 急停：拒绝一切新连接，已经连着的不动 |
| `QUOTA_DISABLED` | 关 | `1` = 上面全部不限，回到原来的行为（自己那几台设备用的话就开它）。`RELAY_PAUSED` 不受影响 |
| `TRUST_PROXY` | 关 | `1` = 按 `CF-Connecting-IP` / `X-Forwarded-For`（取最右边）认 IP |

★**套了 Caddy / nginx 就必须开 `TRUST_PROXY=1`**，否则所有人在中转眼里都是 `127.0.0.1`，
共用 4 个房间名额。反过来，**直接暴露在公网上时千万别开** —— 那两个头谁都能伪造。

被拒时中转用**关闭码**告诉对面原因（`core.ts` 里的 `RELAY_CLOSE_CODES`，reason 字符串就是 key）：

| 码 | reason | 什么情况 |
|---|---|---|
| 4421 | `room_quota` | 这个房间今天的量用完了 |
| 4422 | `ip_rooms` | 同一个 IP 同时开的房间太多 |
| 4423 | `global_quota` | 整台中转今天的量用完了（只拦新房间） |
| 4424 | `msg_too_large` | 单条消息太大 |
| 4425 | `rate_limited` | 发得太快 |
| 4426 | `paused` | 运营者暂停了中转 |
| 4427 | `ip_daily_rooms` | 同一个 IP 今天进过的房间太多 |

★配额拒绝**只给关闭码，不发 `error` 状态帧**：老版本的 app 收到 `error` 会停在「失败」、不再重试，
而配额零点就恢复 —— 只给关闭码的话老 app 当成普通断线按退避重连，零点一过自己就回来了。

用量：开了房间配额时，join 那一刻中转会先发一帧
`{"t":"relay","status":"quota","used":<今天已用字节>,"limit":<上限>,"resetAt":<下次清零的毫秒时间戳>}`，
app 拿它画用量条。老版本 app 不认识这个 `status`，会直接跳过。
`/healthz` 多了一块 `quota`：今天的总量、各项上限 —— **只有聚合数字**，没有任何一个房间的用量。

★**Cloudflare Worker 版**读同一组变量（`wrangler.toml` 的 `[vars]`），但按天的那几本账只在 DO 的内存里，
DO 一休眠就清零 —— 单条大小、频率、暂停、IP 并发是准的，按天计量是尽力而为。IP 直接取 CF 写的
`CF-Connecting-IP`，不需要 `TRUST_PROXY`。它的 `/healthz` 仍然只回 `ok`（报数字就得唤醒 DO）。

## 有公网 IP 的话，你根本不需要它

daemon 直接监听端口，手机和笔记本**直连**就行 —— 走的是同一套端到端加密，
安全性完全等同，少一跳。Tailscale / ZeroTier / frp 内网穿透同理。
中转是给"没有任何一条上述路子"的人准备的，不是默认答案。

## 代码在哪

| 文件 | 是什么 |
|---|---|
| `src/core.ts` | 撮合逻辑。**两个适配器共用这一份。** 没有一行密码学代码，也永远不该有 |
| `src/node.ts` | Node / Docker 适配器（`ws`） |
| `src/worker.ts` | Cloudflare Workers + Durable Object 适配器。★开了 hibernation，所以醒来时要靠 `core.restore()` 把房间重建回去 —— 不重建的症状是「挂了一晚上之后再也收不到东西，而两边都显示连着」 |
| `wrangler.toml` | Worker 部署配置。★必须用 `new_sqlite_classes` 迁移，否则 hibernation 走不通 |
| `src/main.ts` | 可执行入口 |
| `src/core.test.ts` | 撮合逻辑的单测 |
| `src/e2e.integration.test.ts` | **真 WebSocket + 真加密 + 真中转**，证明中转全程只见到密文 |
