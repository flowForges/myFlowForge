import { describe, it, expect } from 'vitest'
import { wsInitials, wsHue, WS_HUES, isEmojiLabel } from './wsTile'

describe('wsInitials', () => {
  it.each([
    ['new_go_interview', 'NG'],
    ['new-blog-0917', 'NB'],
    ['myflowforge', 'M'],
    ['my obsidian', 'MO'],
    ['_scratch', 'S'],
    ['2026-计划', '2'],
    ['知识库笔记', '知'],
    ['한국어 프로젝트', '한'],
    ['日本語ノート', '日'],
    ['🚀 launch-site', '🚀'],
    ['  ', '·'],
  ])('%s → %s', (name, want) => { expect(wsInitials(name)).toBe(want) })
  it('a Latin first word followed by a CJK word keeps one letter', () => {
    expect(wsInitials('demo 演示')).toBe('D')
  })
})

describe('wsHue', () => {
  it('is stable and from the palette', () => {
    expect(wsHue('myflowforge')).toBe(wsHue('myflowforge'))
    expect(WS_HUES).toContain(wsHue('anything'))
    expect(wsHue('MyFlowForge')).toBe(wsHue('myflowforge'))
  })
  it('an override wins', () => { expect(wsHue('x', 300)).toBe(300) })
  it('spreads names over several hues', () => {
    const hues = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l'].map(n => wsHue(n + '-project')))
    expect(hues.size).toBeGreaterThan(4)
  })
})

describe('isEmojiLabel', () => {
  it('tells emoji from letters', () => { expect(isEmojiLabel('🚀')).toBe(true); expect(isEmojiLabel('NG')).toBe(false) })
})
