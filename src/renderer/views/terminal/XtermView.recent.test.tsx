import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'

// 真 xterm(只换掉要画布的渲染器),验证「上一条命令 + 输出」截得对。
vi.mock('@xterm/addon-webgl', () => ({ WebglAddon: class {} }))
vi.mock('@xterm/xterm/css/xterm.css', () => ({}))
vi.mock('./webglFit', () => ({ webglCellFits: () => false, measureCharWidth: () => 8 }))
import { Terminal } from '@xterm/xterm'
import { XtermView } from './XtermView'
import { termHandle } from './termRegistry'

let term: Terminal
let typed: (d: string) => void
beforeEach(() => {
  vi.spyOn(Terminal.prototype, 'open').mockImplementation(function (this: Terminal) { term = this })
  vi.spyOn(Terminal.prototype as unknown as { onData: unknown }, 'onData', 'get').mockReturnValue((cb: (d: string) => void) => { typed = cb; return { dispose() {} } })
  ;(globalThis as any).ResizeObserver = class { observe() {} disconnect() {} }
  ;(window as any).matchMedia = () => ({ addEventListener() {}, removeEventListener() {} })
  ;(window as any).forge = { termResize: vi.fn(), termWrite: vi.fn(), onTermData: () => () => {} }
})
const out = (s: string) => new Promise<void>(r => term.write(s, r))
const ON = '\x1b[?2004h', OFF = '\x1b[?2004l'

describe('recent()', () => {
  it('★从上一次在提示符按回车的那行起;更早的不带;折行拼回一行', async () => {
    render(<XtermView termId="r1" active visible={false} font={{ fontFamily: 'Menlo', fontSize: 12 }} />)
    await out(`${ON}$ echo old`); typed('\r'); await out(`${OFF}\r\nold\r\n${ON}$ npm test`)
    expect(termHandle('r1')!.bracketed()).toBe(true)
    typed('\r')
    await out(`${OFF}\r\n${'x'.repeat(100)}\r\nFAIL`)
    expect(termHandle('r1')!.bracketed()).toBe(false)
    const t = termHandle('r1')!.recent()
    expect(t).toContain('$ npm test\n'); expect(t).toContain('x'.repeat(100)); expect(t).toContain('FAIL')
    expect(t).not.toContain('echo old')
  })
  it('程序自己读输入时的回车、粘贴里夹带的回车,都不算新命令', async () => {
    render(<XtermView termId="r2" active visible={false} font={{ fontFamily: 'Menlo', fontSize: 12 }} />)
    await out(`${ON}$ ./ask`); typed('\r'); await out(`${OFF}\r\ncontinue? y`); typed('\r'); await out(`\r\ndone\r\n${ON}$ `)
    typed('\x1b[200~a\rb\x1b[201~')
    expect(termHandle('r2')!.recent()).toContain('$ ./ask\n')
  })
  it('卸载后注销', () => {
    const u = render(<XtermView termId="r3" active visible={false} font={{ fontFamily: 'Menlo', fontSize: 12 }} />)
    expect(termHandle('r3')).toBeTruthy(); u.unmount(); expect(termHandle('r3')).toBeUndefined()
  })
})
