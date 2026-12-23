import { describe, it, expect } from 'vitest'
import { isAutoAllowNote } from './autoAllowNote'

describe('isAutoAllowNote', () => {
  it('认出老版本落盘的自动放行系统行', () => {
    expect(isAutoAllowNote({ who: 'ai', model: '系统', text: '🛡 已按当前权限档「完全访问」自动放行：ssh · 会在另一台机器上执行命令\n```\nssh x\n```' })).toBe(true)
    expect(isAutoAllowNote({ who: 'ai', model: '系统', text: '🛡 只读操作，已按当前权限档「自动(工作区)」放行：ls' })).toBe(true)
  })
  it('别的系统提示、模型回答不动', () => {
    expect(isAutoAllowNote({ who: 'ai', model: '系统', text: '已取消：未授权 qoder 以完全访问运行。' })).toBe(false)
    expect(isAutoAllowNote({ who: 'ai', model: 'Claude Code · opus', text: '🛡 已按当前权限档「完全访问」自动放行' })).toBe(false)
    expect(isAutoAllowNote({ who: 'user', model: '系统', text: '🛡 已按当前权限档' })).toBe(false)
  })
})
