import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// A GUI app launched from Finder/Dock inherits launchd's minimal PATH
// (/usr/bin:/bin:/usr/sbin:/sbin) — NOT the user's login-shell PATH. So the agent CLIs
// (`claude`/`codex`) and `which` aren't found, and every run/chat fails to spawn them.
// (In `electron-vite dev` this never bites because the process is launched from the terminal,
// which already exports the full PATH.) We resolve the login shell's PATH and merge in the
// usual install locations, de-duplicated, so child processes can find the CLIs.

const FALLBACK_DIRS = (home: string) => [
  '/opt/homebrew/bin',
  '/usr/local/bin',
  join(home, '.local', 'bin'),
  join(home, '.bun', 'bin'),
  join(home, '.deno', 'bin'),
  join(home, '.npm-global', 'bin'),
  join(home, 'node_modules', '.bin'),
]

/** Pure merge: shell PATH (may be '') + current PATH + fallback dirs, de-duped, order-preserving. */
export function mergePath(currentPath: string, shellPath: string, home: string): string {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of [shellPath, currentPath, ...FALLBACK_DIRS(home)]) {
    for (const dir of part.split(':')) {
      if (dir && !seen.has(dir)) { seen.add(dir); out.push(dir) }
    }
  }
  return out.join(':')
}

const MARK = '__MFF_ENV__'
/**
 * Ask the login shell for its environment (NUL-separated, after a marker: .zshrc may print a banner).
 * Returns {} on any failure (caller falls back to dirs).
 */
export function readShellEnv(shell: string): Record<string, string> {
  try {
    const out = execSync(`${shell} -ilc 'printf ${MARK}; env -0'`, { timeout: 3000, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
    return parseEnv(out)
  } catch {
    return {}
  }
}
export function parseEnv(out: string): Record<string, string> {
  const at = out.lastIndexOf(MARK)
  if (at < 0) return {}
  const env: Record<string, string> = {}
  for (const kv of out.slice(at + MARK.length).split('\0')) {
    const i = kv.indexOf('=')
    if (i > 0) env[kv.slice(0, i)] = kv.slice(i + 1)
  }
  return env
}

/**
 * ★Dock 里打开的 app 拿不到 ~/.zshrc 里 export 的变量。走中转的人恰好把地址和 key 放在那儿
 *  (ANTHROPIC_BASE_URL / ANTHROPIC_AUTH_TOKEN、codex config.toml 里 env_key 指的那个名字……):
 *  终端里 CLI 能用,app 里报没登录(2026-12-27)。只带这类变量,别的一概不碰
 *  (NODE_OPTIONS 之类会改变我们自己拉起的子进程)。已经有的不覆盖。
 */
const CREDENTIAL = /^[A-Za-z_][A-Za-z0-9_]*(API_KEY|APIKEY|_KEY|_TOKEN|_SECRET|BASE_URL|_ENDPOINT|_API_BASE|_API_URL)$/
const SKIP = /^(SSH_AUTH_SOCK|GPG_AGENT_INFO|TERM_SESSION_ID|.*_PROXY)$/i

/** codex config.toml 里 `env_key = "X"` 点名的变量:名字随便起,不一定合上面的规律 */
export function codexEnvKeys(toml: string): string[] {
  return [...toml.matchAll(/^\s*env_key\s*=\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/gm)].map(m => m[1])
}
function readCodexToml(env: NodeJS.ProcessEnv): string {
  try { return readFileSync(join(env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml'), 'utf8') } catch { return '' }
}

/** 从 shell 的环境里挑出要补给 app 的那几个:合规律的,或 codex 点名的;app 自己已经有的不要 */
export function credentialVars(shellEnv: Record<string, string>, current: NodeJS.ProcessEnv, named: string[] = []): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(shellEnv)) {
    if (!v || current[k] !== undefined || SKIP.test(k)) continue
    if (CREDENTIAL.test(k) || named.includes(k)) out[k] = v
  }
  return out
}

/**
 * Compute the fixed PATH for a packaged macOS/Linux app, or `undefined` when no fix is needed
 * (Windows, or not packaged — dev already has the right PATH). Apply the result to
 * `process.env.PATH` before any agent is spawned.
 */
export function fixExecPath(opts: {
  packaged: boolean
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  readShell?: (shell: string) => string
  /** 给了就顺手读一遍 shell 的环境,把中转的地址和 key 补进来(index.ts 传 process.env) */
  readShellEnv?: (shell: string) => Record<string, string>
  apply?: NodeJS.ProcessEnv
}): string | undefined {
  if (!opts.packaged || opts.platform === 'win32') return undefined
  const shell = opts.env.SHELL || '/bin/zsh'
  if (opts.readShell) return mergePath(opts.env.PATH ?? '', opts.readShell(shell), homedir())
  const shellEnv = (opts.readShellEnv ?? readShellEnv)(shell)
  if (opts.apply) Object.assign(opts.apply, credentialVars(shellEnv, opts.apply, codexEnvKeys(readCodexToml(opts.env))))
  return mergePath(opts.env.PATH ?? '', shellEnv.PATH ?? '', homedir())
}
