import { describe, it, expect } from 'vitest'
import { buildSnapshot, parsePs } from './memorySnapshot'

describe('memorySnapshot', () => {
  it('★Electron 进程按窗口归名;子进程按顶上的命令归组,整棵子树一起算', () => {
    const ps = parsePs([
      '  100     1  200000 /Applications/myFlowForge.app/Contents/MacOS/myFlowForge',
      '  101   100  300000 myFlowForge Helper (Renderer)',
      '  102   100  150000 myFlowForge Helper (Renderer)',
      '  200   100  400000 /Users/u/.local/bin/claude',
      '  201   200   50000 node',
      '  300   100  250000 codex',
      '  400   100   10000 -zsh',
      '  500   100    1000 ps',
      '  999     1  999999 unrelated',
    ].join('\n'))
    const s = buildSnapshot({
      mainPid: 100,
      metrics: [
        { pid: 100, type: 'Browser', memory: { workingSetSize: 200000 } },
        { pid: 101, type: 'Tab', memory: { workingSetSize: 300000 } },
        { pid: 102, type: 'Tab', memory: { workingSetSize: 150000 } },
      ],
      windowLabel: (pid) => (pid === 101 ? '主窗口' : pid === 102 ? '设置' : undefined),
      ps,
    })
    expect(s.app.map(p => p.label)).toEqual(['主窗口', '主进程', '设置'])
    expect(s.children).toEqual([
      { label: 'Claude Code', mb: 439, count: 1 },
      { label: 'Codex', mb: 244, count: 1 },
      { label: '终端', mb: 10, count: 1 },
    ])
    expect(s.children.some(p => p.label === 'unrelated')).toBe(false)
    expect(s.totalMb).toBe(s.app.reduce((a, p) => a + p.mb, 0) + 439 + 244 + 10)
  })
})
