import { execa } from 'execa'
import { parseSshTarget } from './sshTunnel'

/**
 * 「用 SSH 添加」的第一步:登得上吗?那台机器上跑着 myFlowForge 吗?在哪个端口?
 *
 * ★★原来要用户自己填「远端 daemon 端口」—— 而桌面版默认 6789、daemon 默认 6767,表单默认 6767,
 *  填错了只会显示「连不上」。这里登上去看一眼哪个端口在听,用户只给 `user@host`。
 * ★BatchMode:要密码就直接失败,不在后台卡住等一个永远不会有人输的密码。
 * ★两个端口都在听时 daemon 优先:它绑回环不要令牌,SSH 隧道正是为它准备的。
 *  只有桌面版(6789)时,它绑 0.0.0.0 要令牌,而令牌在连接码里 —— 让用户去粘连接码。
 */
export const DAEMON_PORT = 6767
export const APP_PORT = 6789

export type SshProbe =
  | { ok: true; port: number; kind: 'daemon' }
  | { ok: false; step: 'login' | 'find'; error: string; app?: boolean }

export type ProbeRun = (cmd: string, args: string[]) => Promise<{ exitCode?: number; stdout: string; stderr: string; timedOut?: boolean }>

const defaultRun: ProbeRun = async (cmd, args) => {
  const r = await execa(cmd, args, { reject: false, timeout: 15_000, stdin: 'ignore' })
  return { exitCode: r.exitCode, stdout: String(r.stdout ?? ''), stderr: String(r.stderr ?? ''), timedOut: r.timedOut }
}

/** 远端用 bash/sh 都跑得通的探测:/dev/tcp 是 bash 的,nc 兜底。打印在听的端口。 */
const remoteScript = (ports: number[]) =>
  ports.map((p) => `( (exec 3<>/dev/tcp/127.0.0.1/${p}) 2>/dev/null || nc -z 127.0.0.1 ${p} 2>/dev/null ) && echo MFF_PORT_${p}`).join('; ') + '; echo MFF_DONE'

export async function probeSshHost(target: string, run: ProbeRun = defaultRun): Promise<SshProbe> {
  const t = target.trim()
  if (!t || /:\/\//.test(t) || t.includes('/')) return { ok: false, step: 'login', error: '填 用户名@地址,比如 deploy@8.8.8.8' }
  const { userHost, port } = parseSshTarget(t)
  const args = [
    '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=accept-new',
    ...(port ? ['-p', String(port)] : []),
    userHost, `bash -c '${remoteScript([DAEMON_PORT, APP_PORT])}' 2>/dev/null || sh -c '${remoteScript([DAEMON_PORT, APP_PORT]).replace(/\(exec 3<>\/dev\/tcp\/127\.0\.0\.1\/\d+\) 2>\/dev\/null \|\| /g, '')}'`,
  ]
  let r: Awaited<ReturnType<ProbeRun>>
  try { r = await run('ssh', args) } catch (e) { return { ok: false, step: 'login', error: e instanceof Error ? e.message : String(e) } }
  if (r.timedOut) return { ok: false, step: 'login', error: '15 秒没登上去,检查地址和网络' }
  if (!r.stdout.includes('MFF_DONE')) {
    const msg = (r.stderr.split(/\r?\n/).find((l) => l.trim()) ?? '').trim()
    if (/permission denied|publickey/i.test(msg)) return { ok: false, step: 'login', error: '登不上:需要免密登录(SSH 密钥)。先在终端里 ssh 一次确认能直接进去' }
    if (/could not resolve|name or service/i.test(msg)) return { ok: false, step: 'login', error: '找不到这台机器,检查地址' }
    return { ok: false, step: 'login', error: msg || '登不上' }
  }
  if (r.stdout.includes(`MFF_PORT_${DAEMON_PORT}`)) return { ok: true, port: DAEMON_PORT, kind: 'daemon' }
  if (r.stdout.includes(`MFF_PORT_${APP_PORT}`)) {
    return { ok: false, step: 'find', app: true, error: '那台是桌面版 myFlowForge:在它的「多设备」里复制连接码,粘到上面就行,不用 SSH' }
  }
  return { ok: false, step: 'find', error: '登上去了,但那台机器上没有在跑的 myFlowForge daemon' }
}
