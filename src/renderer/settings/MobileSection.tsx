import { useEffect, useState } from 'react'
import type { MobileStatus } from '../../main/host/appGateway'
import type { AuthorizedDevice } from '../../main/remote/deviceTokens'
import { buildPairingLink } from '@shared/remote/pairingLink'
import { isOfficialRelay } from '@shared/remote/relayHistory'
import { relayRejectText } from '@shared/remote/relayReject'
import { QrCode } from './QrCode'
import { RelayUrlPicker } from './RelayUrlPicker'

/**
 * 「多设备」页的两块:**让别的设备连我**(连接码 + 设备)和**中转**。
 *
 * ★★2026-12-22 简化(用户:「功能没问题,就是理解和配置成本太高了」)。原来要先懂
 *  「局域网」「外部中转」两个开关、端口、令牌、局域网可见,才拿得到一张码。现在:
 *  - 一张**连接码**:手机扫、电脑粘,同一份。里面装着地址、令牌、公钥、中转 —— 用户不再看见这些。
 *  - 点「生成连接码」时局域网网关自动打开(不在启动时开:那会让 macOS 防火墙在开机时弹窗)。
 *  - 走哪条路是**自动**的(router.ts / 手机的 routedClient.ts:先局域网,不通走中转)。
 *    这里那两枚「局域网 / 中转」标签是**状态**,不是选项。
 *  - 已连接 + 已授权两张表合成一张,动作只剩「移除」。
 *  - 端口、局域网可见、手抄地址、全部移除 → 高级。
 */

type RelayDetail = { status: string; error?: string; code?: number; usage?: { used: number; limit: number }; peers?: number; devices?: { cid: string; label: string; since: number; deviceId?: string }[] }
type RelayState = { publicKey: string; url: string; enabled: boolean; urlHistory: string[] }

/** 中转的状态,两块共用(连接码里要带中转;中转那一块要画下拉和用量)。 */
export function useRelay() {
  const [relay, setRelay] = useState<RelayState | null>(null)
  const [detail, setDetail] = useState<RelayDetail | null>(null)
  useEffect(() => {
    const take = (r: Awaited<ReturnType<NonNullable<typeof window.forge.relayStatus>>> | null) => {
      if (!r) return
      setRelay({ publicKey: r.publicKey ?? '', url: r.url ?? '', enabled: !!r.enabled, urlHistory: r.urlHistory ?? [] })
      setDetail((r.detail ?? null) as RelayDetail | null)
    }
    void window.forge.relayStatus?.().then(take)
    return window.forge.onRelayStatus?.(take)
  }, [])
  return { relay, detail }
}

export function ShareSection() {
  const [st, setSt] = useState<MobileStatus | null>(null)
  const { relay, detail: relayDetail } = useRelay()
  const [pair, setPair] = useState<{ id: string; token: string } | null>(null)
  const [authorized, setAuthorized] = useState<AuthorizedDevice[]>([])
  const [port, setPort] = useState('6789')
  const [lan, setLan] = useState(true)
  const [copied, setCopied] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (typeof window.forge?.mobileStatus !== 'function') return
    let pushed = false
    let seeded = false
    const off = window.forge.onMobileStatus?.((s) => { pushed = true; setSt(s) }) ?? (() => {})
    void window.forge.mobileStatus().then((s) => {
      if (!pushed) setSt(s)
      if (!seeded) { seeded = true; setPort(String(s.port)); setLan(s.host !== '127.0.0.1') }
    })
    return off
  }, [])

  useEffect(() => {
    if (typeof window.forge?.devicesList !== 'function') return
    void window.forge.devicesList().then(setAuthorized)
    return window.forge.onDevicesChanged?.(setAuthorized)
  }, [])

  const apply = async (next: { enabled: boolean; host: string; port: number }) => {
    setBusy(true)
    try { const s = await window.forge.mobileApply(next); setSt(s); return s } finally { setBusy(false) }
  }

  if (!st) return null
  const host = lan ? '0.0.0.0' : '127.0.0.1'
  const portNum = Number(port) || 6789
  const relayOn = !!relay?.enabled && !!relay.url
  const relayOnline = relayOn && relayDetail?.status === 'online'

  /** 生成一张新码。★局域网网关没开就顺手打开 —— 用户要的是「给我一张码」,不是先去拨开关。 */
  const newCode = async () => {
    if (!st.running) {
      // ★端口被占不再让人去改端口:换一个空闲的(0 = 交给系统挑),连接码里本来就带端口。
      const r = await apply({ enabled: true, host, port: portNum })
      if (!r.running) await apply({ enabled: true, host, port: 0 })
    }
    setPair(await window.forge.devicesPairing())
  }

  const lanAddr = st.addresses[0] ?? ''
  const qrAddr = lanAddr ? `${lanAddr}:${st.port}` : `127.0.0.1:${st.port}`
  const needToken = st.tokenRequired || relayOn
  const code = pair ? buildPairingLink({
    address: qrAddr,
    token: needToken ? pair.token : '',
    label: st.name ?? '',
    pubKey: relay?.publicKey || undefined,
    relay: relayOn ? relay?.url : undefined,
  }) : ''
  const codeUsedBy = pair ? authorized.find((d) => d.id === pair.id && !d.pending) : undefined

  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text)
    setCopied(what)
    setTimeout(() => setCopied(''), 1600)
  }
  const revoke = (d: { id: string; legacy?: boolean; label?: string }) => {
    const what = d.legacy
      ? '移除升级前配对的设备?\n它们会立刻断开,要继续用得重新扫码。'
      : `移除「${d.label || '这台设备'}」?\n它会立刻断开,要再连得重新扫码。`
    if (!window.confirm(what)) return
    void window.forge.devicesRevoke(d.id).then(setAuthorized)
  }

  // ── 一张设备表:已授权的为主,在线的标上走的哪条路 ──
  const via = new Map<string, string>()
  if (relayOnline) for (const d of relayDetail?.devices ?? []) if (d.deviceId) via.set(d.deviceId, '中转')
  if (st.running) for (const d of st.devices ?? []) if (d.deviceId) via.set(d.deviceId, '局域网')
  const devices = authorized.filter((d) => !d.pending)

  return (
    <div className="dv-share">
      <div className="dv-code">
        {pair ? (
          <>
            <QrCode text={code} alt="连接码" />
            <div className="dv-code-side">
              <div className="dv-code-text" title={code}>{code}</div>
              <div className="dv-code-acts">
                <button className="set-btn primary" onClick={() => copy('code', code)}>{copied === 'code' ? '已复制' : '复制连接码'}</button>
                <button className="set-btn" onClick={() => void newCode()}>换一个</button>
                <button className="set-btn" onClick={() => setPair(null)}>收起</button>
              </div>
              {codeUsedBy && <p className="set-desc">已被「{codeUsedBy.label || '一台设备'}」用掉,点「换一个」给下一台。</p>}
            </div>
          </>
        ) : (
          <button className="set-btn primary dv-gen" disabled={busy} onClick={() => void newCode()}>生成连接码</button>
        )}
      </div>
      <div className="dv-routes">
        <span className={`dv-route${st.running ? ' on' : ''}`}>局域网</span>
        <span className={`dv-route${relayOnline ? ' on' : relayOn ? ' warn' : ''}`}>{relay && isOfficialRelay(relay.url) ? '官方中转' : '中转'}</span>
        {st.running && (
          <button className="set-btn dv-stop" disabled={busy} onClick={() => {
            if (!window.confirm('停止共享?\n同一网络里的设备会断开;重新「生成连接码」就会再打开。')) return
            setPair(null)
            void apply({ enabled: false, host, port: portNum })
          }}>停止共享</button>
        )}
      </div>
      {/* 中转:只决定「别人从外面怎么连到我」。我连别人时用的是**对方**码里的中转,这里管不着。 */}
      <div className="dv-via">
        <span className="dv-via-l">不在同一网络时经过</span>
        <RelayPick />
      </div>
      {st.error && <p className="hosts-formerr">局域网没能打开:{st.error}</p>}

      {devices.length > 1 && (
        <div className="dv-devs-h">
          <button className="set-btn danger" onClick={() => {
            if (!window.confirm('移除全部设备?\n所有设备立刻断开,要继续用得重新扫码。')) return
            void window.forge.devicesRevokeAll().then(setAuthorized)
            setPair(null)
          }}>全部移除</button>
        </div>
      )}
      {devices.length > 0 && (
        <ul className="hd-list dv-devs">
          {devices.map((d) => {
            const route = via.get(d.id)
            return (
              <li className="hd-row" key={d.id}>
                <span className="hd-dot" style={d.online ? undefined : { background: 'var(--faint)' }} />
                <span className="hd-nm" title={d.label}>{d.legacy ? '升级前配对的设备' : d.label || '未命名设备'}</span>
                <span className="hd-via">{d.online ? (route ?? '在线') : d.lastSeenAt ? seenAgo(d.lastSeenAt) : ''}</span>
                <button className="set-btn danger" onClick={() => revoke(d)}>移除</button>
              </li>
            )
          })}
        </ul>
      )}

    </div>
  )
}

/** 中转下拉(官方中转 / 自建 / 不用)+ 状态 + 官方中转今天用了多少。 */
export function RelayPick() {
  const { relay, detail } = useRelay()
  if (!relay) return null
  const usage = detail?.usage
  const bad = relay.enabled && detail && detail.status !== 'online'
  return (
    <div className="dv-relay">
      <RelayUrlPicker
        current={relay.url}
        history={relay.urlHistory}
        enabled={relay.enabled && !!relay.url}
        onDisable={() => window.forge.relayApply({ enabled: false, url: relay.url })}
        onSwitch={(url) => window.forge.relayApply({ enabled: true, url })}
        onRemember={(url) => window.forge.relayRememberUrl(url)}
        onForget={(url) => window.forge.relayForgetUrl(url)}
      />
      {relay.enabled && usage && usage.limit > 0 && (
        <div className="dv-usage">
          <span>今天</span>
          <span className="dv-meter"><i style={{ width: `${Math.min(100, (usage.used / usage.limit) * 100)}%` }} /></span>
          <span className="dv-usage-n">{mb(usage.used)} / {mb(usage.limit)}</span>
        </div>
      )}
      {bad && (
        <p className="hosts-formerr">
          {detail!.status === 'failed' || detail!.code
            ? relayRejectText(detail!.code, detail!.error)
            : detail!.status === 'retrying' ? `中转断了,正在重连${detail!.error ? `:${detail!.error}` : ''}` : '正在连中转…'}
        </p>
      )}
    </div>
  )
}

function mb(n: number): string {
  const m = n / 1024 / 1024
  return m >= 1024 ? `${(m / 1024).toFixed(1)} GB` : `${Math.round(m)} MB`
}

function seenAgo(t: number): string {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000))
  if (s < 60) return '刚刚'
  if (s < 3600) return `${Math.round(s / 60)} 分钟前`
  if (s < 86400) return `${Math.round(s / 3600)} 小时前`
  return `${Math.round(s / 86400)} 天前`
}

export const RelaySection = RelayPick

/** 兼容旧引用:整块「连我」。 */
export const MobileSection = ShareSection
