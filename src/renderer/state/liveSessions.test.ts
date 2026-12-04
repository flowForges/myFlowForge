import { describe, it, expect } from 'vitest'
import { liveChatSessions, workspaceLive } from './liveSessions'

describe('liveChatSessions', () => {
  it('keeps a session whose turn ended but whose background tasks still run', () => {
    expect(liveChatSessions({ runningSessionIds: [], backgroundTasks: { s1: 1 } })).toEqual(['s1'])
  })
  it('unions running turns and background sessions without duplicates', () => {
    expect(liveChatSessions({ runningSessionIds: ['s1', 's2'], backgroundTasks: { s2: 2, s3: 1 } })).toEqual(['s1', 's2', 's3'])
  })
  it('ignores zero counts and a missing map', () => {
    expect(liveChatSessions({ runningSessionIds: [], backgroundTasks: { s1: 0 } })).toEqual([])
    expect(liveChatSessions({ runningSessionIds: ['s1'] })).toEqual(['s1'])
  })
})

describe('workspaceLive', () => {
  it('is live with only background tasks', () => {
    expect(workspaceLive({ busy: false, runningSessionIds: [], backgroundTasks: { s1: 1 } })).toBe(true)
  })
  it('is idle when nothing runs', () => {
    expect(workspaceLive({ busy: false, runningSessionIds: [], backgroundTasks: {} })).toBe(false)
  })
})
