import { execFile } from 'node:child_process'

/**
 * 「app 现在占了多少内存」—— 状态栏那颗内存标签和它的详情。
 *
 * 两部分:
 *  1. Electron 自己的进程(主进程 / 各窗口 / GPU / 辅助):`app.getAppMetrics()` 的 workingSetSize。
 *     窗口进程按 pid 对回「主窗口 / 设置 / 宠物 / 浮窗」。
 *  2. app 拉起的子进程(claude / codex / 终端里的 shell / MCP 服务…):`ps` 一次拿全表,沿 ppid 收集主进程的
 *     全部后代,去掉上面已经算过的 Electron 进程,按命令名归组。★一棵 agent 子树(claude 再拉的 node / git)
 *     归到它最上面那个命令名下,不然列表里全是 node / zsh,看不出是谁。
 */
export type MemoryPart = { label: string; mb: number; count?: number }
export type MemorySnapshot = { totalMb: number; app: MemoryPart[]; children: MemoryPart[]; at: number }

export type AppMetric = { pid: number; type: string; memory: { workingSetSize: number } }
export type PsRow = { pid: number; ppid: number; rssKb: number; comm: string }

const TYPE_LABEL: Record<string, string> = { Browser: '主进程', GPU: '图形', Utility: '辅助', Zygote: '辅助', 'Pepper Plugin': '辅助' }

/** `ps -A -o pid=,ppid=,rss=,comm=` 的输出 → 行。 */
export function parsePs(out: string): PsRow[] {
  const rows: PsRow[] = []
  for (const line of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line)
    if (m) rows.push({ pid: +m[1], ppid: +m[2], rssKb: +m[3], comm: m[4] })
  }
  return rows
}

const baseName = (comm: string) => {
  const b = comm.split('/').pop() ?? comm
  return b.replace(/^-/, '')   // 登录 shell 的 comm 是 -zsh
}
/** 命令名 → 给人看的名字。 */
function childLabel(comm: string): string {
  const b = baseName(comm).toLowerCase()
  if (b.startsWith('claude')) return 'Claude Code'
  if (b.startsWith('codex')) return 'Codex'
  if (b.includes('gemini')) return 'Gemini CLI'
  if (b.includes('qoder')) return 'Qoder'
  if (b.includes('cursor')) return 'Cursor Agent'
  if (b.includes('opencode')) return 'opencode'
  if (b.includes('copilot')) return 'Copilot CLI'
  if (b === 'zsh' || b === 'bash' || b === 'fish' || b === 'sh') return '终端'
  if (b.includes('forge-cu')) return '电脑操作组件'
  return baseName(comm)
}

export function buildSnapshot(o: {
  mainPid: number
  metrics: AppMetric[]
  windowLabel: (pid: number) => string | undefined
  ps: PsRow[]
  now?: number
}): MemorySnapshot {
  const electronPids = new Set(o.metrics.map(m => m.pid))
  const appParts = new Map<string, MemoryPart>()
  const add = (map: Map<string, MemoryPart>, label: string, mb: number) => {
    const p = map.get(label) ?? { label, mb: 0, count: 0 }
    p.mb += mb; p.count = (p.count ?? 0) + 1
    map.set(label, p)
  }
  for (const m of o.metrics) {
    const mb = m.memory.workingSetSize / 1024
    const label = m.type === 'Tab' || m.type === 'Renderer' ? (o.windowLabel(m.pid) ?? '其它页面') : (TYPE_LABEL[m.type] ?? '辅助')
    add(appParts, label, mb)
  }
  // 后代:按 ppid 建树,从主进程往下走;每棵非 Electron 子树记在它顶上那个命令名下。
  const kids = new Map<number, PsRow[]>()
  for (const r of o.ps) { const a = kids.get(r.ppid) ?? []; a.push(r); kids.set(r.ppid, a) }
  const childParts = new Map<string, MemoryPart>()
  const sumTree = (r: PsRow): number => (r.rssKb / 1024) + (kids.get(r.pid) ?? []).reduce((s, k) => s + sumTree(k), 0)
  const walk = (pid: number) => {
    for (const r of kids.get(pid) ?? []) {
      if (electronPids.has(r.pid)) { walk(r.pid); continue }
      const label = childLabel(r.comm).trim()
      // 我们自己这次查内存的 ps、名字为空的(进程刚退出,ps 只拿到一半)不算
      if (!label || label === 'ps') continue
      add(childParts, label, sumTree(r))
    }
  }
  walk(o.mainPid)
  const round = (p: MemoryPart): MemoryPart => ({ ...p, mb: Math.round(p.mb) })
  const app = [...appParts.values()].map(round).sort((a, b) => b.mb - a.mb)
  const children = [...childParts.values()].map(round).sort((a, b) => b.mb - a.mb)
  const totalMb = [...app, ...children].reduce((s, p) => s + p.mb, 0)
  return { totalMb, app, children, at: o.now ?? Date.now() }
}

export function readPs(): Promise<PsRow[]> {
  if (process.platform === 'win32') return Promise.resolve([])
  return new Promise((resolve) => {
    execFile('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], { maxBuffer: 8 * 1024 * 1024, timeout: 5000 }, (err, out) => {
      resolve(err ? [] : parsePs(String(out)))
    })
  })
}
