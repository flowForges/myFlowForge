import { describe, it, expect } from 'vitest'
import { sessionState, SESSION_STATE_LABEL } from './sessionState'

const S = (...ids: string[]) => new Set(ids)

describe('sessionState', () => {
  it('没事就是 null', () => {
    expect(sessionState('a', S(), S(), S())).toBeNull()
    expect(sessionState('a')).toBeNull()
  })
  it('按优先级:待输入 > 待确认 > 运行中', () => {
    expect(sessionState('a', S('a'), S('a'), S('a'))).toBe('input')
    expect(sessionState('a', S('a'), S('a'), S())).toBe('confirm')
    expect(sessionState('a', S('a'), S(), S())).toBe('run')
  })
  it('只认自己这一条', () => {
    expect(sessionState('a', S('b'), S('b'), S('b'))).toBeNull()
  })
  it('每种状态都有一句说明(鼠标悬停时显示)', () => {
    expect(Object.values(SESSION_STATE_LABEL).every(v => v.length > 0)).toBe(true)
  })
})
