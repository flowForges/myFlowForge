import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sendTurn } from './chatService'
import type { AgentProvider, ConfirmReq, ConfirmDecision } from '../agents/types'

/**
 * PATH shim(授权中枢)拦下的命令 —— `ssh` / `git push` …… —— 不经 provider 的门,拿不到 toolUseId。
 * ★★以前这类放行一律回落成一条「系统」消息:每次 git fetch 都在对话中间插一张卡 + 一个命令块,
 *  还顺带发一条「会话已回复」通知(会话其实还在跑)。用户原话:「非常影响会话阅读」。
 * 现在:shim 走这一轮交出来的门(exposeConfirm),记到**正在跑的那张工具卡**上。
 */

let ws: string
beforeEach(() => { ws = mkdtempSync(join(tmpdir(), 'svc-shim-')) })
afterEach(() => rmSync(ws, { recursive: true, force: true }))

const autoAllowing = async (req: ConfirmReq): Promise<ConfirmDecision> => { req.onAutoAllow?.(); return 'allow' }

/** 一轮:先跑完 a,再开始 b,b 运行中时 shim 来一道没有 toolUseId 的门。 */
function provider(shimGate: () => Promise<unknown>, withRunning = true): AgentProvider {
  return {
    id: 'codex',
    displayName: 'Codex',
    capabilities: { structuredOutput: true, permissionHook: true, pty: false, mcpTools: true },
    detect: async () => true,
    listModels: async () => [],
    run: () => ({ id: 'x', cancel() {}, done: Promise.resolve({ ok: true }) }),
    chat: (_task, cb) => {
      ;(async () => {
        cb.onToolActivity?.({ id: 'a', phase: 'start', name: 'Bash', title: '调用 Bash a' })
        cb.onToolActivity?.({ id: 'a', phase: 'done', output: 'ok' })
        if (withRunning) cb.onToolActivity?.({ id: 'b', phase: 'start', name: 'Bash', title: '调用 Bash b' })
        await shimGate()
        if (withRunning) cb.onToolActivity?.({ id: 'b', phase: 'done', output: 'ok' })
        cb.onAssistantDelta('好了')
        cb.onDone({ elapsed: 1 })
      })()
      return { id: 'a', cancel() {}, done: Promise.resolve({ ok: true }) }
    },
  } as AgentProvider
}

async function runTurn(withRunning: boolean) {
  let exposed: ((req: ConfirmReq) => Promise<ConfirmDecision>) | null = null
  const seen: ConfirmReq[] = []
  const confirm = async (req: ConfirmReq) => { seen.push(req); return autoAllowing(req) }
  const m = await sendTurn(
    { workspacePath: ws, sessionId: 's1', agent: 'codex', agentLabel: 'Codex', model: 'm', text: 'hi', attachments: [] },
    {
      provider: provider(() => exposed!({ title: 'ssh · 会在另一台机器上执行命令', where: 'ssh git@host' }), withRunning),
      env: process.env, emit: () => {}, confirm,
      exposeConfirm: (c) => { exposed = c },
    },
  )
  return { m, seen }
}

describe('shim 的门:自动放行记到正在跑的工具卡上', () => {
  it('★★正在跑的那张卡被标上,跑完了的那张不标', async () => {
    const { m, seen } = await runTurn(true)
    expect(typeof seen[0].onAutoAllow).toBe('function')
    expect(m.tools?.find(t => t.id === 'b')?.autoAllowed).toBe(true)
    expect(m.tools?.find(t => t.id === 'a')?.autoAllowed).toBeUndefined()
  })

  it('★一张运行中的卡都没有 —— 不给 onAutoAllow,上层照旧留痕(不能悄悄放行)', async () => {
    const { seen } = await runTurn(false)
    expect(seen[0].onAutoAllow).toBeUndefined()
  })
})
