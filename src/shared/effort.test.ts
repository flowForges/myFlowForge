import { describe, it, expect } from 'vitest'
import { effortLevels, effectiveEffort, EFFORT_LABEL } from './effort'

describe('effortLevels', () => {
  it('fixed lists for claude / copilot / pi / qoder', () => {
    expect(effortLevels('claude')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(effortLevels('pi')?.[0]).toBe('minimal')
    expect(effortLevels('qoder')).toEqual(['low', 'medium', 'high'])
  })
  it('codex follows the model, in a stable order, and falls back when the model lists none', () => {
    expect(effortLevels('codex', { efforts: ['max', 'low', 'ultra', 'bogus'] })).toEqual(['low', 'max', 'ultra'])
    expect(effortLevels('codex', {})).toEqual(['low', 'medium', 'high'])
  })
  it('unsupported agents → null', () => {
    expect(effortLevels('kimi')).toBeNull()
    expect(effortLevels('gemini')).toBeNull()
  })
})

describe('effectiveEffort', () => {
  it('passes a level the agent / model supports', () => { expect(effectiveEffort('claude', null, 'high')).toBe('high') })
  it('drops a saved level the new model does not have, or on an unsupported agent', () => {
    expect(effectiveEffort('codex', { efforts: ['low', 'medium'] }, 'ultra')).toBeUndefined()
    expect(effectiveEffort('kimi', null, 'high')).toBeUndefined()
    expect(effectiveEffort('claude', null, undefined)).toBeUndefined()
  })
  it('labels are Chinese', () => { expect(EFFORT_LABEL.xhigh).toBe('极高') })
})
