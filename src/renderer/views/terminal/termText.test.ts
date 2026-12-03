import { describe, it, expect } from 'vitest'
import { commandFromBlock, needsBracketedPaste, reportFromOutput } from './termText'

const ch = (n: number) => String.fromCodePoint(n)

describe('commandFromBlock', () => {
  it('shell 语言和没标语言的算命令,别的语言不算', () => {
    for (const l of ['bash', 'sh', 'zsh', 'shell', 'console', 'BASH', 'bash title=x', undefined, '']) expect(commandFromBlock('ls\n', l), String(l)).toBe('ls')
    for (const l of ['ts', 'json', 'diff', 'python', 'mermaid', 'text']) expect(commandFromBlock('ls', l), l).toBeNull()
  })
  it('没标语言的目录树不算;空块不算', () => {
    expect(commandFromBlock('src\n├── a.ts\n└── b.ts')).toBeNull()
    expect(commandFromBlock('  \n ', 'bash')).toBeNull()
  })
  it('★末尾换行去掉 —— 留着就等于替用户按了回车', () => {
    expect(commandFromBlock('rm -rf x\r\n\r\n', 'bash')).toBe('rm -rf x')
  })
  it('★控制字符 / 零宽 / 双向覆盖洗掉:孤立 CR、ESC 收尾整段粘贴都不能夹带', () => {
    const esc = ch(27)
    expect(commandFromBlock(`echo a${esc}[201~`, 'bash')).toBe('echo a[201~')
    expect(commandFromBlock(`echo a${ch(0x202e)}b${ch(0x200b)}${ch(0x7f)}${ch(0x9b)}`, 'bash')).toBe('echo ab')
    expect(commandFromBlock('a\rb', 'bash')).toBe('a\nb')
    expect(needsBracketedPaste(commandFromBlock('a\rb', 'bash')!)).toBe(true)
  })
  it('会话记录只留命令:去提示符、丢输出、保留续行', () => {
    expect(commandFromBlock('$ npm ci\nadded 3 packages\n$ npm run \\\n  build\nok', 'console')).toBe('npm ci\nnpm run \\\n  build')
    expect(commandFromBlock('% ls\na b', 'console')).toBe('ls')
    expect(commandFromBlock('$ ls', 'bash')).toBe('ls')
  })
  it('注释和缩进原样保留', () => {
    expect(commandFromBlock('# 装依赖\nfor i in 1; do\n  echo $i\ndone', 'bash')).toBe('# 装依赖\nfor i in 1; do\n  echo $i\ndone')
  })
  it('needsBracketedPaste:多行和制表符', () => {
    expect(needsBracketedPaste('ls -la')).toBe(false)
    expect(needsBracketedPaste('a\nb')).toBe(true)
    expect(needsBracketedPaste('a\tb')).toBe(true)
  })
})

describe('reportFromOutput', () => {
  it('去首尾空行,包成围栏', () => {
    expect(reportFromOutput('\n  \nnpm ERR! x   \n\n')).toBe('```console\nnpm ERR! x\n```\n')
    expect(reportFromOutput(' \n\n')).toBeNull()
  })
  it('内容里有反引号时围栏加长,不会提前收口', () => {
    expect(reportFromOutput('a ``` b')).toBe('````console\na ``` b\n````\n')
  })
  it('太长只留末尾(报错在末尾)', () => {
    const md = reportFromOutput(Array.from({ length: 500 }, (_, i) => `l${i}`).join('\n'))!
    expect(md).toContain('…\nl300\n'); expect(md).toContain('l499'); expect(md).not.toContain('l299\n')
    expect(reportFromOutput('x'.repeat(50_000))!.length).toBeLessThan(16_100)
  })
})
