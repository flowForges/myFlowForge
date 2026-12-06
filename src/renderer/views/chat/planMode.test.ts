import { describe, it, expect } from 'vitest'
import { shouldOfferPlanRun, type PlanRunCtx } from './planMode'

const base: PlanRunCtx = {
  permissionMode: 'readonly',
  busy: false,
  lastMessage: { who: 'ai', text: '方案如下：先改 A，再改 B。' },
  streaming: false,
  archived: false,
  readOnlySession: false,
}

describe('shouldOfferPlanRun', () => {
  it('只读审阅档里,agent 写完方案后给出按钮', () => {
    expect(shouldOfferPlanRun(base)).toBe(true)
  })

  it('别的权限档不给(本来就能动手)', () => {
    expect(shouldOfferPlanRun({ ...base, permissionMode: 'auto' })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, permissionMode: 'full' })).toBe(false)
  })

  it('还在跑 / 还在输出 / 归档 / 只读会话都不给', () => {
    expect(shouldOfferPlanRun({ ...base, busy: true })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, streaming: true })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, archived: true })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, readOnlySession: true })).toBe(false)
  })

  it('最后一条是用户的话、是空的、或是外部补齐回来的,都不给', () => {
    expect(shouldOfferPlanRun({ ...base, lastMessage: { who: 'user', text: '帮我看看' } })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, lastMessage: { who: 'ai', text: '  ' } })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, lastMessage: { who: 'ai', text: 'x', ext: { app: 'Claude', id: '1' } } })).toBe(false)
    expect(shouldOfferPlanRun({ ...base, lastMessage: undefined })).toBe(false)
  })
})
