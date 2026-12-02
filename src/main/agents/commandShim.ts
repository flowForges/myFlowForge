import { mkdirSync, writeFileSync, chmodSync, existsSync, accessSync, constants } from 'node:fs'
import { join, delimiter, resolve } from 'node:path'
import { SHIMMED_COMMANDS } from '../../shared/authPolicy'

/**
 * PATH shim 目录 —— 把 Forge 插到 agent 和高危命令之间。
 *
 * ★★这一层是**唯一对 qoder / cursor / opencode / copilot 也成立**的授权入口:它们既没有审批协议
 *  也没有 hook,只支持「全放行」。claude 有协议、gemini/qwen 有 hook,但那些都是**每个 provider 一套**;
 *  这一层不需要 CLI 配合任何东西 —— 它只需要 agent 会去 PATH 上找命令。
 *  (技术本身在用户这台机器上已经被证明可行:cmux 就是这么 shim `codex` 和 `claude` 的。)
 *
 * ★★作用域**只有 Forge 起的进程**:目录是每次运行现生成的、写在 runDir 下,并且只出现在我们
 *  spawn 时给的那份 env 里。不碰用户的 PATH、不碰任何全局配置 —— 用户自己开终端跑 claude,
 *  一个字节都不受影响。这条是和「往 ~/.claude/settings.json 里插 hook」最大的区别。
 *
 * ★Windows 暂不生成(需要 .cmd 包装,且路径/引号规则完全不同)—— 见 writeShimDir 的守卫。
 */

export interface ShimResult {
  /** shim 目录(要 prepend 到 PATH)。 */
  dir: string
  /** 给 agent 的额外环境变量(ZDOTDIR 等)。 */
  env: Record<string, string>
}

export interface ShimOpts {
  runDir: string
  socketPath: string
  sessionId: string
  /** 跑 shim.js 用的可执行文件。打包后是 Electron 自己(配 ELECTRON_RUN_AS_NODE=1)。 */
  nodePath: string
  /** shim 运行时脚本的绝对路径。 */
  shimJs: string
}

/**
 * 生成 shim 目录,返回它的路径。
 * ★脚本里写的全是**绝对路径**:它跑在 agent 的环境里,而那份 PATH 已经被我们改过 ——
 *  靠 `env node` 去找解释器会找到别的东西,或者干脆找不到。
 */
export function writeShimDir(opts: ShimOpts): string {
  const dir = join(opts.runDir, 'shims')
  mkdirSync(dir, { recursive: true })
  for (const cmd of SHIMMED_COMMANDS) {
    const body = [
      '#!/bin/sh',
      '# Forge 授权 shim —— 由 commandShim.ts 生成,随本次运行一起产生和消失。',
      `FORGE_AUTH_SOCK=${sh(opts.socketPath)} \\`,
      `FORGE_SESSION_ID=${sh(opts.sessionId)} \\`,
      `FORGE_SHIM_DIR=${sh(dir)} \\`,
      'ELECTRON_RUN_AS_NODE=1 \\',
      `exec ${sh(opts.nodePath)} ${sh(opts.shimJs)} ${sh(cmd)} "$@"`,
      '',
    ].join('\n')
    const f = join(dir, cmd)
    writeFileSync(f, body)
    chmodSync(f, 0o755)
  }
  writeZshDotdir(opts.runDir, dir)
  return dir
}

/**
 * ★★登录 shell 会把我们的 PATH 前缀冲掉 —— 这条是实测出来的,不是理论:
 *  macOS 的 `/etc/zprofile` 跑 `path_helper`,它按 `/etc/paths` **重建** PATH,把系统路径顶到最前面,
 *  原来的 PATH 追加在后面。实测 shim 目录从第 1 位掉到**第 13 位**,`/usr/bin` 排在它前面 ——
 *  于是真身先被找到,整层 shim 静默失效。
 *  而 codex 实际跑的就是 `/bin/zsh -lc '…'`(app-server 探针里抓到的原文),正好踩在这上面。
 *
 * 解法:`ZDOTDIR` 指向我们自己的目录。zsh 的加载顺序是
 *   /etc/zshenv → $ZDOTDIR/.zshenv → (login) /etc/zprofile → $ZDOTDIR/.zprofile → …
 * 我们的文件在 path_helper **之后**跑,所以能把 shim 目录重新顶回第一位(实测:回到第 1)。
 *
 * ★必须先 source 用户自己的那几份:ZDOTDIR 一改,用户的 ~/.zshenv / ~/.zshrc 就不会被加载了,
 *  agent 的 shell 环境会凭空少掉一堆东西(别名、nvm、代理…)。先跑用户的,再加我们这一行。
 * ★★bash 的登录 shell **没有对应机制**(它读 ~/.bash_profile,没有 ZDOTDIR 这种钩子)——
 *  所以用 bash 登录 shell 的 agent 目前不受这层保护。已知,未解。
 */
function writeZshDotdir(runDir: string, shimDir: string): void {
  const dir = join(runDir, 'zdotdir')
  mkdirSync(dir, { recursive: true })
  // ★★用户那份要在**原来的 ZDOTDIR、不带 shim 的 PATH** 里跑。oh-my-zsh 每次起 shell 都
  //  `command rm -rf "$ZSH_COMPDUMP.zwc.old" …`,`$ZSH_COMPDUMP` 默认落在 `${ZDOTDIR:-$HOME}`:
  //  不还原 ZDOTDIR,补全缓存就写进运行目录、每次会话重建一遍;不摘掉 shim,这条清理就被当成
  //  agent 的 `rm -rf` 升门(1.2.11:完全访问下每次会话一条「已自动放行 rm -rf …zcompdump…」)。
  //  跑完把 ZDOTDIR 换回我们的(下一份启动文件才会从我们这里读),再无条件 prepend shim。
  const line = (name: string) => [
    `# Forge —— 随本次运行生成。先把你自己的 ${name} 原样跑一遍,再把授权 shim 顶回 PATH 最前面。`,
    `_forge_zd="$ZDOTDIR"`,
    `ZDOTDIR="\${FORGE_ORIG_ZDOTDIR:-$HOME}"`,
    // 每次 prepend 都会留一份(.zshenv / .zprofile 各一次),相邻的两份重叠替换只摘得掉一份 —— 循环摘干净。
    // ★模式放进变量再展开:目录里的 `/` 写死在 `${PATH//…/…}` 里会被当成模式和替换的分隔符。
    `_forge_s=":${shimDir}:"; PATH=":$PATH:"; while [[ "$PATH" == *"$_forge_s"* ]]; do PATH="\${PATH//$_forge_s/:}"; done; PATH="\${PATH#:}"; PATH="\${PATH%:}"; unset _forge_s`,
    `[ -f "$ZDOTDIR/${name}" ] && . "$ZDOTDIR/${name}"`,
    `ZDOTDIR="$_forge_zd"; unset _forge_zd`,
    // ★★**无条件** prepend,不要写「已经在 PATH 里就跳过」那种去重守卫。
    //  第一版就是那么写的,结果整层静默失效:path_helper 并不会把我们的目录删掉,它只是把它**重排**到
    //  第 13 位,于是去重守卫一看「在里面」就跳过,PATH 保持着 /usr/bin 在前的样子,真身照样先被找到。
    //  重复几个 PATH 条目毫无代价(查找取第一个命中),而少这一次 prepend 就等于这一层不存在。
    `export PATH="${shimDir}:$PATH"`,
    '',
  ].join('\n')
  // .zshenv 每一种模式都会读(登录/交互/脚本),是唯一能全覆盖的那份;
  // .zprofile / .zshrc 也写,是因为它们在 path_helper 之后跑,能纠正被重排的 PATH。
  for (const f of ['.zshenv', '.zprofile', '.zshrc']) writeFileSync(join(dir, f), line(f))
}

/**
 * 给 agent 的额外环境变量。★和 shim 目录成对使用,少一半都不成立。
 * `prevZdotdir`:装 shim 之前的 ZDOTDIR,记下来好让 `stripShimEnv` 原样还回去。
 */
export function shimEnv(runDir: string, shimDir: string, prevZdotdir?: string): Record<string, string> {
  const e: Record<string, string> = { ZDOTDIR: join(runDir, 'zdotdir'), FORGE_SHIM_DIR: shimDir }
  if (prevZdotdir !== undefined) e.FORGE_ORIG_ZDOTDIR = prevZdotdir
  return e
}

/**
 * 把 `shimmedPath` + `shimEnv` 装上去的东西拆掉(原地改,返回同一个对象):PATH 里去掉 shim 目录、
 * ZDOTDIR 还原、FORGE_SHIM_DIR / FORGE_ORIG_ZDOTDIR 删掉。没装过 shim 就什么都不动。
 *
 * ★给「这一轮会逐操作升门」的子进程用(ACP 聊天):门已经问过一遍,shim 再拦同一条 `git push` 就是问两遍。
 *  同一轮回落到 run() 时用的是**没拆过**的那份 env,shim 照常兜底。
 */
export function stripShimEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dir = env.FORGE_SHIM_DIR
  if (!dir) return env
  const skip = resolve(dir)
  env.PATH = (env.PATH ?? '').split(delimiter).filter((seg) => seg && resolve(seg) !== skip).join(delimiter)
  if (env.FORGE_ORIG_ZDOTDIR !== undefined) env.ZDOTDIR = env.FORGE_ORIG_ZDOTDIR
  else delete env.ZDOTDIR
  delete env.FORGE_ORIG_ZDOTDIR
  delete env.FORGE_SHIM_DIR
  return env
}

/** 单引号包起来,内部的单引号按 POSIX 的老办法转义。路径里有空格是常态(macOS 的 Application Support)。 */
function sh(v: string): string { return `'${v.replace(/'/g, `'\\''`)}'` }

/** ★shim 目录必须在**最前面**,否则真身先被找到,这一层就白做了。 */
export function shimmedPath(shimDir: string, current: string | undefined): string {
  return current && current.length ? `${shimDir}${delimiter}${current}` : shimDir
}

/**
 * 在 PATH 里找命令的**真身**,把 shim 目录排除掉。
 * ★★不排除的话 shim 会调到自己身上 —— 无限递归,而且现场极难看懂。
 *  结尾斜杠、重复出现这些花样都得规整掉再比。
 */
export function realBinaryPath(
  cmd: string, shimDir: string, path: string | undefined,
  isExec: (p: string) => boolean = canExec,
): string | null {
  const skip = resolve(shimDir)
  for (const seg of (path ?? '').split(delimiter)) {
    if (!seg) continue
    if (resolve(seg) === skip) continue
    const p = join(seg, cmd)
    if (isExec(p)) return p
  }
  return null
}

function canExec(p: string): boolean {
  try { accessSync(p, constants.X_OK); return existsSync(p) } catch { return false }
}
