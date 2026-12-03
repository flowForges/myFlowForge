import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createRef } from 'react'
import { render, act, screen, fireEvent } from '@testing-library/react'
import { registerTerm, type TermHandle } from './termRegistry'

vi.mock('./XtermView', () => ({ XtermView: () => null }))
import { TerminalPanel, type TerminalPanelApi } from './TerminalPanel'

const font = { fontFamily: 'Menlo', fontSize: 12 }
const writeText = vi.fn(async () => {})
const termBusy = vi.fn(async (_id: string): Promise<boolean | null> => false)
const created: string[] = []
const handles = new Map<string, TermHandle & { paste: ReturnType<typeof vi.fn> }>()
const next = { bracketed: true, fullscreen: false, selection: '', recent: 'npm test\nFAIL' }
const offs: (() => void)[] = []

beforeEach(() => {
  vi.useFakeTimers()
  created.length = 0; handles.clear(); writeText.mockClear(); termBusy.mockReset(); termBusy.mockResolvedValue(false)
  Object.assign(next, { bracketed: true, fullscreen: false, selection: '', recent: 'npm test\nFAIL' })
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  ;(window as any).forge = {
    termCreate: vi.fn(async ({ termId }: { termId: string }) => {
      created.push(termId)
      const s = { ...next }
      const h = { bracketed: () => s.bracketed, fullscreen: () => s.fullscreen, paste: vi.fn(), focus: vi.fn(), selection: () => s.selection, recent: () => s.recent }
      handles.set(termId, h); offs.push(registerTerm(termId, h))
      return { ok: true }
    }),
    termKill: vi.fn(), termBusy, onTermCwd: () => () => {}, onTermExit: () => () => {},
  }
})
afterEach(() => { offs.splice(0).forEach(f => f()); vi.useRealTimers() })

const mount = (open = false, onAskAi?: (t: string) => void) => {
  const apiRef = createRef<TerminalPanelApi>()
  const p = (o: boolean) => <TerminalPanel open={o} workspaceCwd="/ws/a" font={font} onRequestClose={() => {}} apiRef={apiRef} onRequestOpen={() => ui.rerender(p(true))} onAskAi={onAskAi} />
  const ui = render(p(open))
  return apiRef
}
const send = async (r: ReturnType<typeof mount>, text: string) => {
  let out: string | undefined
  await act(async () => { const q = r.current!.send(text).then(v => { out = v }); await vi.advanceTimersByTimeAsync(7000); await q })
  return out
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(10) })

describe('把命令填进终端', () => {
  it('★面板关着:打开并只开一页,填入但不带回车', async () => {
    const r = mount()
    expect(await send(r, 'npm ci')).toBe('filled')
    expect(created).toHaveLength(1)
    expect(handles.get(created[0])!.paste).toHaveBeenCalledWith('npm ci')
  })
  it('空闲的终端直接复用', async () => {
    const r = mount(true); await settle()
    expect(await send(r, 'ls')).toBe('filled')
    expect(created).toHaveLength(1)
  })
  it('★前台在跑程序 / 全屏程序:新开一页,不往里塞', async () => {
    const r = mount(true); await settle()
    termBusy.mockResolvedValueOnce(true)
    expect(await send(r, 'ls')).toBe('filled')
    expect(created).toHaveLength(2)
    expect(handles.get(created[0])!.paste).not.toHaveBeenCalled()
    expect(handles.get(created[1])!.paste).toHaveBeenCalledWith('ls')
  })
  it('判不出前台进程(旧主机 / Windows):shell 在等输入才复用', async () => {
    const r = mount(true); await settle()
    termBusy.mockRejectedValue(new Error('no such method'))
    expect(await send(r, 'ls')).toBe('filled')
    expect(created).toHaveLength(1)
  })
  it('★多行而 shell 不支持整段粘贴:不填,改为复制(填了会逐行执行)', async () => {
    next.bracketed = false
    const r = mount()
    expect(await send(r, 'a\nb')).toBe('copied')
    expect(handles.get(created[0])!.paste).not.toHaveBeenCalled()
    expect(writeText).toHaveBeenCalledWith('a\nb')
    expect(await send(r, 'a')).toBe('filled')
  })
})

describe('终端输出发给 AI', () => {
  it('没选中发上一条命令和输出;选中了发选中的', async () => {
    const ask = vi.fn()
    mount(true, ask); await settle()
    fireEvent.click(screen.getByText('发给 AI'))
    expect(ask).toHaveBeenLastCalledWith('```console\nnpm test\nFAIL\n```\n')
  })
  it('首页没有对话:不显示按钮', async () => {
    mount(true); await settle()
    expect(screen.queryByText('发给 AI')).toBeNull()
  })
})
