import { describe, it, expect } from 'vitest'
import { parseRateLimitEvent, parseLimitError, limitResumeText } from './rateLimit'

describe('parseRateLimitEvent', () => {
  it('claude 的 rate_limit_event', () => {
    expect(parseRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: 1735000000 } }))
      .toEqual({ status: 'rejected', rateLimitType: 'five_hour', utilization: 1, resetsAt: 1735000000 })
  })
  it('毫秒 / 百分比也认', () => {
    expect(parseRateLimitEvent({ type: 'rate_limit_event', rate_limit_info: { resetsAt: 1735000000000, utilization: 82 } }))
      .toMatchObject({ resetsAt: 1735000000, utilization: 0.82 })
  })
  it('别的帧不是', () => { expect(parseRateLimitEvent({ type: 'assistant' })).toBeNull() })
})

describe('parseLimitError', () => {
  const now = new Date(2026, 11, 23, 10, 0).getTime()
  it('claude 老格式带 epoch', () => {
    expect(parseLimitError('Claude AI usage limit reached|1735000000', now)).toEqual({ resetsAt: 1735000000000 })
  })
  it('codex:try again in 2 hours 13 minutes', () => {
    expect(parseLimitError("You've hit your usage limit. Upgrade to Pro, or try again in 2 hours 13 minutes.", now)!.resetsAt).toBe(now + 2 * 36e5 + 13 * 6e4)
  })
  it('resets 3pm → 今天 15:00;已过就是明天', () => {
    expect(new Date(parseLimitError("You've hit your limit · resets 3pm", now)!.resetsAt!).getHours()).toBe(15)
    const late = new Date(2026, 11, 23, 16, 0).getTime()
    expect(new Date(parseLimitError('5-hour limit reached ∙ resets 3pm', late)!.resetsAt!).getDate()).toBe(24)
  })
  it('认出是额度但算不出时间:给空对象', () => { expect(parseLimitError('Usage limit reached for this model')).toEqual({}) })
  it('普通报错不是', () => { expect(parseLimitError('ENOENT: no such file')).toBeNull() })
})

describe('limitResumeText', () => {
  const now = new Date(2026, 11, 23, 10, 0).getTime()
  it('今天 / 明天 / 更远', () => {
    expect(limitResumeText(new Date(2026, 11, 23, 14, 30).getTime(), now)).toBe('额度用完 · 14:30 后可继续')
    expect(limitResumeText(new Date(2026, 11, 24, 9, 0).getTime(), now)).toBe('额度用完 · 明天 09:00 后可继续')
    expect(limitResumeText(new Date(2026, 11, 26, 9, 0).getTime(), now)).toBe('额度用完 · 12/26 09:00 后可继续')
    expect(limitResumeText(undefined, now)).toBe('额度用完了')
  })
})
