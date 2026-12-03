// 对话 ⇄ 终端之间搬文字的纯函数。两个方向的内容都不可信(命令是模型写的、输出是程序写的),都先洗一遍再用。

const SHELL_LANGS = new Set(['bash', 'sh', 'zsh', 'shell', 'fish', 'console', 'terminal', 'shell-session', 'shellsession', 'sh-session'])
const CONSOLE_LANGS = new Set(['console', 'terminal', 'shell-session', 'shellsession', 'sh-session'])
// C0(留 \n \t)、DEL、C1、零宽、双向覆盖、行/段分隔符:混在命令里能伪装成回车、ESC 序列或看不见的字符。
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g
const BOX_DRAWING = /[\u2500-\u257f]/

/**
 * 代码块 → 可以填进命令行的文字;不该填的返回 null(不显示按钮)。
 * 没标语言的也算(模型经常不标),但画框线的是目录树 / 示意图。
 */
export function commandFromBlock(code: string, lang?: string): string | null {
  const l = (lang ?? '').trim().split(/\s+/)[0].toLowerCase()
  if (l && !SHELL_LANGS.has(l)) return null
  if (!l && BOX_DRAWING.test(code)) return null
  let lines = code.replace(/\r\n?/g, '\n').replace(UNSAFE, '').split('\n')
  const prompt = CONSOLE_LANGS.has(l) ? /^\s*[$%❯] / : /^\s*\$ /
  if (lines.some(x => prompt.test(x))) {
    // 带提示符 = 会话记录:只留命令行(含 `\` 续行),丢掉输出行。
    const out: string[] = []
    let cont = false
    for (const x of lines) {
      if (prompt.test(x)) out.push(x.replace(prompt, ''))
      else if (cont) out.push(x)
      else continue
      cont = /\\$/.test(x)
    }
    lines = out
  }
  const text = lines.join('\n').replace(/^\n+|\s+$/g, '')
  return text || null
}

/** 多行 / 含制表符的文字,只有在 shell 支持整段粘贴时才能填:否则换行会逐行执行、Tab 会触发补全。 */
export const needsBracketedPaste = (text: string): boolean => /[\n\t]/.test(text)

const MAX_LINES = 200
const MAX_CHARS = 16_000

/** 终端输出 → 放进输入框的围栏块。只留末尾(报错在末尾),围栏长度避开内容里的反引号。 */
export function reportFromOutput(raw: string): string | null {
  let lines = raw.replace(/\r\n?/g, '\n').replace(UNSAFE, '').split('\n').map(x => x.trimEnd())
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  if (!lines.length) return null
  let cut = lines.length > MAX_LINES
  if (cut) lines = lines.slice(-MAX_LINES)
  let text = lines.join('\n')
  if (text.length > MAX_CHARS) { text = text.slice(-MAX_CHARS).replace(/^[\udc00-\udfff]/, ''); cut = true }
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(m => m[0].length))
  const fence = '`'.repeat(Math.max(3, longest + 1))
  return `${fence}console\n${cut ? '…\n' : ''}${text}\n${fence}\n`
}
