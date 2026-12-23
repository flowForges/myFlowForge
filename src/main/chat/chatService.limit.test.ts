import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sendTurn } from './chatService'
import type { AgentProvider } from '../agents/types'

let ws: string
beforeEach(() => { ws = mkdtempSync(join(tmpdir(), 'svc-limit-')) })
afterEach(() => rmSync(ws, { recursive: true, force: true }))

const provider = (script: (cb: any) => void): AgentProvider => ({
  id: 'claude', displayName: 'Claude Code',
  capabilities: { structuredOutput: true, permissionHook: true, pty: false, mcpTools: true },
  detect: async () => true, listModels: async () => [],
  run: () => ({ id: 'x', cancel() {}, done: Promise.resolve({ ok: true }) }),
  chat: (_t, cb) => { setTimeout(() => script(cb), 0); return { id: 'a', cancel() {}, done: Promise.resolve({ ok: true }) } },
} as AgentProvider)

const turn = (p: AgentProvider) => sendTurn(
  { workspacePath: ws, sessionId: 's1', agent: 'claude', agentLabel: 'Claude Code', model: 'opus', text: 'hi', attachments: [] },
  { provider: p, env: process.env, emit: () => {} },
)

describe('额度用完 → 记在消息上', () => {
  it('★报错原话带 epoch:resetsAt 用它', async () => {
    const m = await turn(provider(cb => cb.onError(new Error('Claude AI usage limit reached|1735000000'))))
    expect(m.limit).toEqual({ resetsAt: 1735000000000, provider: 'claude' })
  })
  it('★claude 先报过 rejected、报错原话里没时间:用 rate_limit_event 的 resetsAt', async () => {
    const m = await turn(provider(cb => { cb.onRateLimit?.({ status: 'rejected', resetsAt: 1735003600 }); cb.onError(new Error("You've hit your limit")) }))
    expect(m.limit?.resetsAt).toBe(1735003600 * 1000)
  })
  it('普通报错不标', async () => {
    const m = await turn(provider(cb => cb.onError(new Error('ENOENT'))))
    expect(m.limit).toBeUndefined()
  })
})
