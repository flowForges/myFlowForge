import { useEffect, useState } from 'react'
import type { Notifications, CloseAction, NotifyEvents, Settings } from '@shared/types'
import type { PushDevice } from '../../main/push/pushStore'

// Split out of AppearancePane (was 外观和通知 combined) so 外观 is purely visual and 通知/窗口 behavior
// lives in its own pane. Same markup/handlers, just relocated.
interface NotificationsPaneProps {
  notifications: Notifications
  onNotificationsChange: (partial: Partial<Notifications>) => void
  /**
   * ★Q1:通知原本是一个对象塞了两件事,拆成两半。
   * `notifications` = 「**这台设备**收哪些」;`notifyEvents` = 「**那台机器**上哪些事件值得产生通知」。
   * 手机可能只想收「要我答门」的,电脑什么都想收 —— 那是设备偏好;
   * 而「这台机器上一轮跑完了算不算一件值得通知的事」只有那台机器知道。
   */
  notifyEvents: NotifyEvents
  onNotifyEventsChange: (partial: Partial<NotifyEvents>) => void
  /** 当前连着的主机名(本机时为 null),用来在标题里说清「哪台机器」。 */
  hostLabel?: string | null
  closeAction: CloseAction
  onCloseActionChange: (v: CloseAction) => void
  // Fires a native notification right now, bypassing the focus gate + per-type switches. Lets the user
  // tell "the OS isn't delivering at all" (permission/signing) from "real notifications only fire when
  // the app is in the background". Returns whether the OS reports notification support.
  onTest?: () => Promise<{ supported: boolean }>
}

const NOTIFY_TYPES: { key: 'confirm' | 'input' | 'done'; t: string; d: string }[] = [
  { key: 'confirm', t: '需要确认时', d: '子代理请求确认操作(如写文件、门控方案)' },
  { key: 'input', t: '需要输入时', d: '子代理请求补充输入' },
  { key: 'done', t: '执行完成时', d: '工作流整体执行完成' },
]

// 「收起来」在两个平台是两件事:macOS 收进 Dock(图标永远在),Windows 收进托盘 —— 而托盘图标是关得掉的,
// 关着的时候只会最小化到任务栏(否则窗口就再也呼不出来了,见 closeBehavior.parkWindowInDock)。
const closeActions = (isWindows: boolean): { key: CloseAction; label: string }[] => [
  { key: 'ask', label: '询问' },
  { key: 'hide', label: isWindows ? '最小化到托盘' : '缩小到 Dock' },
  { key: 'quit', label: '退出应用' },
]

export function NotificationsPane({ notifications, onNotificationsChange, notifyEvents, onNotifyEventsChange, hostLabel, closeAction, onCloseActionChange, onTest }: NotificationsPaneProps) {
  const isWindows = (window.forge?.platform ?? 'darwin') === 'win32'
  /** 已经登记要收推送的手机。★这张表存在**当前连着的那台机器**上 —— 发推送的是它。 */
  const [devices, setDevices] = useState<PushDevice[] | null>(null)
  const [pushCfg, setPushCfg] = useState<Settings['push'] | null>(null)
  const [pushMsg, setPushMsg] = useState('')

  // 推送:设备表 + 那台机器上的开关。★两样都可能不存在(老 daemon / 老 preload),
  //  少一个 API 不该把整屏设置炸成白板 —— 安静地不显示就好。
  const loadPush = () => {
    if (typeof window.forge?.pushDevices !== 'function') return
    void window.forge.pushDevices().then(setDevices).catch(() => setDevices([]))
    void window.forge.getSettings().then((raw) => {
      const p = (raw as Settings | null)?.push
      if (p) setPushCfg(p)
    }).catch(() => {})
  }
  useEffect(loadPush, [])

  const savePush = async (next: Settings['push']) => {
    setPushCfg(next)
    // ★只发 push 这一个键。以前这里先读一整份再整份写回去 —— 那正是「一台设备改一个开关,
    //  把另一台机器没动过的设置一起盖掉」的写法(2026-09-20 事故),主进程现在也只写在场的键。
    await window.forge.setSettings({ push: next })
  }

  const [testMsg, setTestMsg] = useState<string>('')
  const runTest = async () => {
    if (!onTest) return
    setTestMsg('发送中…')
    try {
      const { supported } = await onTest()
      setTestMsg(supported ? '已发送 · 没看到就去 系统设置 › 通知 里允许 myFlowForge' : '这台系统不支持通知')
    } catch {
      setTestMsg('发送失败。')
    }
  }
  const remote = !!hostLabel
  /** 本机时一个开关管两件事(这台设备收不收 + 这台机器产不产生),它们本来就在同一台机器上。 */
  const flip = (key: 'confirm' | 'input' | 'done') => {
    const next = !notifications[key]
    onNotificationsChange({ [key]: next })
    if (!remote) onNotifyEventsChange({ [key]: next })
  }
  return (
    <>
      {/* ★★2026-12-23 整理(用户:「一堆小字,去掉没必要的」)。原来是两组一模一样的三个开关
          (「这台设备收哪些」+「哪些事件值得通知」)各配一行说明 —— 不连远程主机时它们说的是同一台机器,
          合成一组;连着远程主机时才多出那台机器的一组。 */}
      <div className="set-group">
        <h4>通知</h4>
        <div className="set-row">
          <div className="info"><div className="t">系统通知</div></div>
          <button className={`toggle${notifications.enabled ? ' on' : ''}`} aria-label="系统通知"
            onClick={() => onNotificationsChange({ enabled: !notifications.enabled })} />
        </div>
        {NOTIFY_TYPES.map(({ key, t }) => (
          <div className="set-row nt-sub" key={key} style={{ opacity: notifications.enabled ? 1 : 0.45 }}>
            <div className="info"><div className="t">{t}</div></div>
            <button className={`toggle${notifications[key] ? ' on' : ''}`} aria-label={t} disabled={!notifications.enabled} onClick={() => flip(key)} />
          </div>
        ))}
        <div className="set-row">
          <div className="info">
            <div className="t">测试通知</div>
            {testMsg && <div className="d">{testMsg}</div>}
          </div>
          <button className="wf-pick" aria-label="发送测试通知" onClick={runTest}>发送</button>
        </div>
      </div>
      {remote && (
        <div className="set-group">
          <h4>{hostLabel} 上哪些事件通知</h4>
          {NOTIFY_TYPES.map(({ key, t }) => (
            <div className="set-row" key={`ev-${key}`}>
              <div className="info"><div className="t">{t}</div></div>
              <button className={`toggle${notifyEvents[key] ? ' on' : ''}`} aria-label={`${t}(事件)`}
                onClick={() => onNotifyEventsChange({ [key]: !notifyEvents[key] })} />
            </div>
          ))}
        </div>
      )}
      {pushCfg && (
        <div className="set-group">
          <h4>推送到手机</h4>
          <div className="set-row">
            <div className="info"><div className="t">手机不在跟前时推送</div></div>
            <button className={`toggle${pushCfg.enabled ? ' on' : ''}`} aria-label="推送到手机"
              onClick={() => void savePush({ ...pushCfg, enabled: !pushCfg.enabled })} />
          </div>
          <div className="set-row nt-sub" style={{ opacity: pushCfg.enabled ? 1 : 0.45 }}>
            <div className="info"><div className="t">需要你确认 / 输入</div></div>
            <button className={`toggle${pushCfg.gate ? ' on' : ''}`} aria-label="推送门" disabled={!pushCfg.enabled}
              onClick={() => void savePush({ ...pushCfg, gate: !pushCfg.gate })} />
          </div>
          <div className="set-row nt-sub" style={{ opacity: pushCfg.enabled ? 1 : 0.45 }}>
            <div className="info"><div className="t">执行完成</div></div>
            <button className={`toggle${pushCfg.done ? ' on' : ''}`} aria-label="推送完成" disabled={!pushCfg.enabled}
              onClick={() => void savePush({ ...pushCfg, done: !pushCfg.done })} />
          </div>
          {devices && devices.length > 0 ? (
            <ul className="hd-list nt-devs">
              {devices.map((d) => (
                <li className="hd-row" key={d.token}>
                  <span className="hd-dot" />
                  <span className="hd-nm">{d.label || (d.platform === 'android' ? 'Android 手机' : 'iPhone')}</span>
                  <span className="hd-via">{d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleDateString() : ''}</span>
                  <button className="set-btn danger" onClick={() => void window.forge.pushUnregister(d.token).then(setDevices)}>不再推送</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="set-desc">还没有手机登记 —— 在手机的 设置 → 提醒 里打开。</p>
          )}
          <div className="hosts-conn-foot">
            <button className="set-btn" onClick={() => {
              setPushMsg('发送中…')
              void window.forge.pushTest()
                .then((r) => setPushMsg(r.sent > 0 ? `已发出 ${r.sent} 条` : `没发出去:${r.errors[0] ?? '不知道为什么'}`))
                .catch((e: unknown) => setPushMsg(`发不出去:${e instanceof Error ? e.message : String(e)}`))
                .finally(loadPush)
            }}>测试推送</button>
            {pushMsg && <span className="set-desc">{pushMsg}</span>}
          </div>
          <details className="hosts-adv">
            <summary>后台推送怎么配</summary>
            <p className="set-desc">
              先 <code>npx eas-cli init</code> 建 Expo 项目,再 <code>npx eas-cli credentials</code> 传一次凭据 —— 安卓到这里就够了。
            </p>
            <p className="set-desc">
              iOS 还要付费的 Apple Developer Program,齐了之后在 <code>mobile/app.json</code> 的 <code>extra</code> 里加
              <code>"iosPush": true</code>。在这之前别动 entitlements,否则 Release 包签名会失败。
            </p>
          </details>
        </div>
      )}

      <div className="set-group">
        <h4>窗口</h4>
        <div className="set-row">
          <div className="info">
            <div className="t">关闭窗口时</div>
          </div>
          <div className="seg" id="closeAction">
            {closeActions(isWindows).map(({ key, label }) => (
              <button
                key={key}
                className={`wf-pick${closeAction === key ? ' on' : ''}`}
                onClick={() => onCloseActionChange(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
