import { describe, it, expect } from 'vitest'
import { buildClaudeChatArgs } from './claude'
import { copilotAcpArgs } from './copilot'
import { readCodexModelsCache } from './codexModels'
import type { ChatTask } from '../types'

const task = (effort?: ChatTask['effort']): ChatTask => ({ id: 'c1', prompt: 'x', model: 'opus', cwd: '/tmp', ...(effort ? { effort } : {}) }) as ChatTask

describe('推理强度 → CLI 参数', () => {
  it('claude: --effort only when a level is chosen (it is in argv, so a change restarts the process)', () => {
    const a = buildClaudeChatArgs(task('xhigh'), process.env, 'x')
    expect(a[a.indexOf('--effort') + 1]).toBe('xhigh')
    expect(buildClaudeChatArgs(task(), process.env, 'x')).not.toContain('--effort')
  })
  it('copilot (ACP): --reasoning-effort only when chosen', () => {
    expect(copilotAcpArgs('gpt-x', 'high')).toEqual(['--acp', '--model', 'gpt-x', '--reasoning-effort', 'high'])
    expect(copilotAcpArgs('default')).toEqual(['--acp'])
  })
})

describe('codex models_cache → per-model effort levels', () => {
  it('reads supported_reasoning_levels', () => {
    const cache = JSON.stringify({ models: [
      { slug: 'a', display_name: 'A', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'ultra' }, { nope: 1 }] },
      { slug: 'b', display_name: 'B', visibility: 'list' },
    ] })
    const out = readCodexModelsCache({ home: '/h', readFile: () => cache })
    expect(out[0].efforts).toEqual(['low', 'ultra'])
    expect(out[1].efforts).toBeUndefined()
  })
})
