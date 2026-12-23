import { useEffect, useState } from 'react'
import { TermProxyPane } from './TermProxyPane'

/**
 * 代理(2026-12-22 简化)。
 *
 * ★★用户:「本应用联网的作用是什么?」「公司有自己的代理软件,我们设置不了」。改成:
 *  - 默认 **跟随系统**:系统里设了什么(含公司代理软件、PAC)就用什么;系统没设就直连。
 *  - 每一行写的是**哪台机器**的代理。平时只有一行「代理」,本机的 agent 和 app 自己(更新、壁纸)都用它。
 *  - 连着远程主机时多一行「<那台> 的代理」:那台上的 agent 用它(跟随**那台**的系统)。
 *    本机这一行此时只管 app 自己的请求 —— 它们始终从你面前这台发出。
 * 取值:'' / 'system' = 跟随系统,'direct' = 不走代理,其它 = 指定地址。
 */
type Mode = 'system' | 'direct' | 'custom'
const modeOf = (v: string): Mode => (v === '' || v === 'system' ? 'system' : v === 'direct' ? 'direct' : 'custom')

function ProxyChoice({ id, title, value, detected, onChange, scope }: {
  id: string; title: string; value: string; detected?: string | null; onChange: (v: string) => void; scope: 'agent' | 'app'
}) {
  const mode = modeOf(value)
  const [custom, setCustom] = useState(mode === 'custom' ? value : '')
  useEffect(() => { if (modeOf(value) === 'custom') setCustom(value) }, [value])
  const pick = (m: Mode) => {
    if (m === 'system') onChange('system')
    else if (m === 'direct') onChange('direct')
    else onChange(custom || 'http://127.0.0.1:7897')
  }
  return (
    <div className="set-group px-group">
      <h4>{title}</h4>
      <div className="px-modes" role="radiogroup" aria-label={title}>
        {([['system', '跟随系统'], ['direct', '不走代理'], ['custom', '指定地址']] as const).map(([m, label]) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} className={`px-mode${mode === m ? ' on' : ''}`} data-mode={m} onClick={() => pick(m)}>
            <i />{label}
            {m === 'system' && mode === 'system' && detected !== undefined && (
              <span className="px-det">{detected ? detected : '系统里没设,直连'}</span>
            )}
          </button>
        ))}
      </div>
      {mode === 'custom' && (
        <TermProxyPane scope={scope} title="" desc="" termProxy={value} onChange={(v) => onChange(v || 'direct')} bare />
      )}
      {mode !== 'custom' && <ExitIp scope={scope} id={id} />}
    </div>
  )
}

function ExitIp({ scope, id }: { scope: 'agent' | 'app'; id: string }) {
  const [st, setSt] = useState<'idle' | 'loading' | { ip: string; region: string; via: 'proxy' | 'direct' } | { error: string }>('idle')
  return (
    <div className="proxy-exitip" id={`exit-${id}`}>
      <button type="button" className="btn-ghost" disabled={st === 'loading'} onClick={async () => {
        setSt('loading')
        try { setSt(await window.forge.checkExitIp(scope)) } catch { setSt({ error: '检测失败(超时或网络不可达)' }) }
      }}>{st === 'loading' ? '检测中…' : '检测出口 IP'}</button>
      {typeof st === 'object' && 'ip' in st && <span className="proxy-exitip-result">出口 IP <code>{st.ip}</code>{st.region ? ` · ${st.region}` : ''}<span className="proxy-exitip-via">{st.via === 'proxy' ? '(经代理)' : '(直连)'}</span></span>}
      {typeof st === 'object' && 'error' in st && <span className="proxy-exitip-err">{st.error}</span>}
    </div>
  )
}

export function ProxyPane({ agentProxy, appProxy, onChange, remoteLabel }: {
  agentProxy: string
  appProxy: string
  onChange: (patch: { agentProxy?: string; appProxy?: string }) => void
  /** 连着远程主机时那台的名字;本机时为 null。 */
  remoteLabel?: string | null
}) {
  const [detected, setDetected] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    if (typeof window.forge?.netSystemProxy !== 'function') return
    void window.forge.netSystemProxy().then((v) => setDetected(v || null)).catch(() => {})
  }, [])
  if (!remoteLabel) {
    // 本机:一行管两样(agent + app 自己),写的时候两个字段一起写。
    return (
      <div>
        <ProxyChoice id="local" scope="app" title="代理" value={appProxy} detected={detected}
          onChange={(v) => onChange({ appProxy: v, agentProxy: v })} />
      </div>
    )
  }
  return (
    <div>
      <ProxyChoice id="local" scope="app" title="代理" value={appProxy} detected={detected} onChange={(v) => onChange({ appProxy: v })} />
      <ProxyChoice id="remote" scope="agent" title={`${remoteLabel} 的代理`} value={agentProxy} onChange={(v) => onChange({ agentProxy: v })} />
    </div>
  )
}
