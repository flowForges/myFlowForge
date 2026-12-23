/**
 * 「更新这个 CLI」该跑哪条命令 —— 按它**实际装在哪、怎么装的**决定。
 *
 * ★★2026-12-23 用户 M3:claude 装在 nvm 下,点「在终端执行」后回来还是「有新版」。两次踩坑:
 *  ① 裸的 `npm i -g` —— 终端里的 npm 不一定是 nvm 那个,装到了别处。
 *  ② 改成 `"<nvm>/bin/npm" i -g` 也不行:npm 这个文件是 `#!/usr/bin/env node`,跑它的是**终端 PATH 里第一个 node**,
 *     npm 的全局目录又是按「跑它的 node」算的 —— 还是装到了别处。
 *  所以现在:有自带更新命令的用它自己的(它最清楚自己怎么装的);npm 装的**显式指定装回哪个目录**。
 *
 * 规则(从上往下,先中先用):
 *  - 有自带更新命令的:claude 官方安装版 `claude update`、kimi 原生版 `kimi update`、opencode `opencode upgrade`、
 *    copilot `copilot update`(它自己下载二进制,npm 那层只是个壳)
 *  - Homebrew 装的(真实路径在 Cellar 里)→ `brew upgrade <formula>`
 *  - npm 装的(真实路径在 <prefix>/lib/node_modules 里):
 *      <prefix>/bin 下自带 node + npm(nvm / fnm / n / 自装 node)→ `"<prefix>/bin/node" "<prefix>/bin/npm" i -g`
 *      否则 → `npm i -g --prefix "<prefix>"`
 *  - 其它 → `npm i -g <包>@latest`
 */
export type UpdateCommandInput = {
  id: string
  npmPackage: string
  binPath?: string
  /** binPath 解开符号链接后的真实路径(主进程给;没有就只按 binPath 判断) */
  realPath?: string
  /** 某个文件在不在(主进程给;没有就当不在) */
  exists?: (p: string) => boolean
}

const q = (p: string) => `"${p}"`

export function updateCommand(o: UpdateCommandInput): string {
  const bin = o.binPath ?? ''
  const real = (o.realPath || bin).replace(/\\/g, '/')
  const exists = o.exists ?? (() => false)
  const self = bin ? q(bin) : o.id

  // ① 自带更新命令
  if (o.id === 'claude' && /\/\.local\/bin\/claude$|\/\.local\/share\/claude\/|\/\.claude\/local\//.test(`${bin}\n${real}`)) return `${self} update`
  if (o.id === 'kimi' && /\/\.kimi-code\//.test(`${bin}\n${real}`)) return `${self} update`
  if (o.id === 'opencode') return `${self} upgrade`
  if (o.id === 'copilot') return `${self} update`

  // ② Homebrew
  const brew = real.match(/\/(?:Cellar|Caskroom)\/([^/]+)\//)
  if (brew) return `brew upgrade ${brew[1]}`

  // ③ npm 装的:从真实路径找出全局目录(<prefix>/lib/node_modules/...)
  const nm = real.match(/^(.*)\/lib\/node_modules\//)
  if (nm) {
    const prefix = nm[1]
    const node = `${prefix}/bin/node`, npm = `${prefix}/bin/npm`
    if (exists(node) && exists(npm)) return `${q(node)} ${q(npm)} i -g ${o.npmPackage}@latest`
    return `npm i -g --prefix ${q(prefix)} ${o.npmPackage}@latest`
  }
  // 没有真实路径时的老判断:在某个 node 的 bin 目录里
  const dir = bin.replace(/\/[^/]+$/, '')
  if (/\/(\.nvm\/versions\/node|\.fnm\/node-versions|\.local\/share\/fnm|n\/versions\/node)\/[^/]+(\/installation)?\/bin$/.test(dir)) {
    return `${q(`${dir}/node`)} ${q(`${dir}/npm`)} i -g ${o.npmPackage}@latest`
  }
  return `npm i -g ${o.npmPackage}@latest`
}
