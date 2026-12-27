import { execa, type ResultPromise } from 'execa'
import { spawnAgent, killTree } from '../procGroup'
import type { AgentProvider, AgentTask, AgentCallbacks, AgentSession, AgentResult, Model, ChatTask, ChatCallbacks } from '../types'
import type { TurnPhase } from '@shared/types'
import { confirmAllowed } from '../types'
import { createFenceScanner } from '../handoffFence'
import { buildChatPrompt, extractContextTokens, extractTurnTokens, makeUsageTracker } from '../chatStream'
import { forgeCodexConfigArgs, tomlString } from '../mcpConfig'
import { computerUseDirective } from '../computerUseDirective'
import { forgeChatDirective } from '../forgeChatDirective'
import { permissionArgs } from '../permissionArgs'
import { readCodexModelsCache, codexModelHasFastTier, codexDefaultFastTier, CODEX_FAST_TIER } from './codexModels'
import { logError } from '../../log/appLog'
import { makeIdleWatchdog, CHAT_IDLE_MS, CHAT_STALL_KILL_MS } from '../idleWatchdog'
import { driveCodexTurn } from './codexAppServer'
// ★R6:exec 和 app-server 都不用 --ignore-user-config(它连中转一起丢),用 -c 覆盖把用户的 notify / 插件 / MCP 关掉(钩子照常开着,R7)(放在最前,forge 和指令覆盖在后面赢)。
import { codexAppServerIsolationArgs } from './codexUserConfig'
import { codexSandboxApproval, codexGateReq } from './codexApproval'
import { readSettings } from '../../config/store'
import { isCodexWarning } from './codexErrorMeaning'
import { ModelsUnavailableError } from '../modelsCli'

// codex (Rust) emits internal engine logs on stderr — either bare, e.g.
//   `codex_models_manager::manager::failed to refresh available models: …`
// or (newer codex / tracing format) with a leading ISO timestamp + level, e.g.
//   `2026-07-23T06:42:02.601837Z ERROR codex_models_manager::manager: failed to renew cache TTL: missing field `supports_reasoning_summaries` …`
// — none of which are part of the agent's answer. We surface codex stderr as chat "思考" (onStatus →
// think-delta), so these Rust `<crate>::<module>` lines would show up as scary red noise every turn
// (e.g. codex's own stale-models-cache warning). Filter them out of the live display only; rawErr still
// keeps everything for the no-reply diagnostic path.
export function isCodexInternalLog(line: string): boolean {
  // bare module line …
  if (/^codex_[a-z0-9_]+::/.test(line)) return true
  // … or a tracing line: "<ISO ts> <LEVEL> codex_<crate>::<module>: …"
  return /^\d{4}-\d{2}-\d{2}T[\d:.]+Z?\s+(ERROR|WARN|WARNING|INFO|DEBUG|TRACE)\s+codex_[a-z0-9_]+::/.test(line)
}

// Render the spawned command for the debug log: clip each arg (the prompt can be huge) and the total.
function clipArgs(bin: string, args: string[]): string {
  const parts = [bin, ...args.map(a => { const s = String(a); return s.length > 160 ? s.slice(0, 160) + `…(+${s.length - 160})` : s })]
  const joined = parts.join(' ')
  return joined.length > 1200 ? joined.slice(0, 1200) + '…' : joined
}

// Always-available "account default" entry, shown ahead of the real local models.
const CODEX_DEFAULT_MODEL: Model = { id: 'default', label: '账号默认', description: 'codex 配置/账号的默认模型' }

// 'default' 排在真实模型前面;它的快速档按 codexDefaultFastTier 的规则(全部模型都有才有)。
export function withCodexDefault(local: Model[]): Model[] { return [{ ...CODEX_DEFAULT_MODEL, ...codexDefaultFastTier(local) }, ...local] }

// One codex `exec --json` JSONL event → chat actions. Codex nests the payload under `msg`.
export type CodexAction =
  | { kind: 'session'; id: string }
  | { kind: 'assistant'; text: string }        // streamed delta
  | { kind: 'assistant-final'; text: string }  // complete message (used only if no deltas streamed)
  | { kind: 'think'; text: string }
const clipCmd = (v: unknown) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > 200 ? s.slice(0, 200) + '…' : s }

export function parseCodexEvent(obj: any): CodexAction[] {
  if (!obj || typeof obj !== 'object') return []
  const out: CodexAction[] = []

  // --- Current Codex `exec --json` format: thread/turn/item lifecycle events ---
  if (obj.type === 'thread.started' && typeof obj.thread_id === 'string') return [{ kind: 'session', id: obj.thread_id }]
  if (obj.type === 'item.completed' && obj.item && typeof obj.item === 'object') {
    const it = obj.item
    const itype = String(it.type ?? it.item_type ?? '')
    const text = typeof it.text === 'string' ? it.text : (typeof it.message === 'string' ? it.message : '')
    if ((itype === 'assistant_message' || itype === 'agent_message') && text) out.push({ kind: 'assistant-final', text })
    else if ((itype === 'reasoning' || itype === 'agent_reasoning') && text) out.push({ kind: 'think', text })
    else if (itype === 'command_execution' || itype === 'exec_command') {
      const cmd = Array.isArray(it.command) ? it.command.join(' ') : String(it.command ?? '')
      if (cmd) out.push({ kind: 'think', text: `调用 shell: ${clipCmd(cmd)}` })
    }
    else if (itype === 'file_change' || itype === 'patch' || itype === 'apply_patch') {
      // Surface file edits as visible steps so the user sees what changed, not just a spinner.
      const changes = Array.isArray(it.changes) ? it.changes : (Array.isArray(it.files) ? it.files : [])
      const paths = changes.map((c: any) => (typeof c === 'string' ? c : (c?.path ?? c?.file ?? ''))).filter(Boolean)
      const label = paths.length ? paths.map((p: string) => clipCmd(p)).join(', ') : clipCmd(it.path ?? it.file ?? '')
      if (label) out.push({ kind: 'think', text: `编辑文件: ${label}` })
    }
    else if (itype === 'todo_list' && typeof it.text === 'string' && it.text) {
      out.push({ kind: 'think', text: `计划: ${clipCmd(it.text)}` })
    }
    return out
  }

  // --- Legacy format: payload nested under `msg`, flat agent_message/reasoning ---
  const m = obj.msg ?? obj
  const type = m?.type
  if (type === 'session_configured' && typeof m.session_id === 'string') out.push({ kind: 'session', id: m.session_id })
  else if (type === 'agent_message_delta' && typeof m.delta === 'string') out.push({ kind: 'assistant', text: m.delta })
  else if (type === 'agent_message' && typeof m.message === 'string') out.push({ kind: 'assistant-final', text: m.message })
  else if (type === 'agent_reasoning_delta' && typeof m.delta === 'string') out.push({ kind: 'think', text: m.delta })
  else if (type === 'agent_reasoning' && typeof m.text === 'string') out.push({ kind: 'think', text: m.text })
  else if (type === 'exec_command_begin') {
    const cmd = Array.isArray(m.command) ? m.command.join(' ') : String(m.command ?? '')
    if (cmd) out.push({ kind: 'think', text: `调用 shell: ${clipCmd(cmd)}` })
  }
  return out
}

// Codex 执行-block activity for chat(): reads a command_execution / file_change item for its id + title
// + (on completion) output/exit-code, so the chat 执行 block shows what codex ran AND what it printed.
// Handles BOTH `item.started` (phase 'start' — a live "运行中" row the moment codex kicks off a command;
// without this codex tools only appeared AFTER they finished, so a long command looked frozen / just a
// blinking cursor) and `item.completed` (phase 'done' — fills in output/status). Correlated by item.id.
// Kept SEPARATE from parseCodexEvent (which stays think-only, feeding run()'s onLog + its unchanged
// tests) — chat() calls this and then drops the duplicate '调用 shell' / '编辑文件' think step.
export function codexToolActivity(obj: any): { id: string; phase: 'start' | 'done'; title: string; output?: string; isError?: boolean } | null {
  const started = obj?.type === 'item.started'
  const completed = obj?.type === 'item.completed'
  if ((!started && !completed) || !obj.item || typeof obj.item !== 'object') return null
  const it = obj.item
  const itype = String(it.type ?? it.item_type ?? '')
  const id: string | undefined = typeof it.id === 'string' && it.id ? it.id : undefined
  const phase = started ? 'start' as const : 'done' as const
  if (itype === 'command_execution' || itype === 'exec_command') {
    const cmd = Array.isArray(it.command) ? it.command.join(' ') : String(it.command ?? '')
    // item.started may arrive before the command string is populated — still show a generic 运行中 row so
    // the turn doesn't look frozen; the matching item.completed (same id) fills in the real command+output.
    const title = cmd ? `调用 shell: ${clipCmd(cmd)}` : '调用 shell…'
    if (!cmd && !id) return null   // nothing to show and nothing to correlate later
    if (started) return { id: id ?? `sh:${clipCmd(cmd)}`, phase, title }
    if (!cmd) return null
    const output = typeof it.aggregated_output === 'string' ? it.aggregated_output
      : typeof it.output === 'string' ? it.output
      : typeof it.stdout === 'string' ? it.stdout : undefined
    const exit = typeof it.exit_code === 'number' ? it.exit_code : undefined
    return { id: id ?? `sh:${clipCmd(cmd)}`, phase, title, output: output || undefined, isError: exit != null && exit !== 0 }
  }
  if (itype === 'file_change' || itype === 'patch' || itype === 'apply_patch') {
    const changes = Array.isArray(it.changes) ? it.changes : (Array.isArray(it.files) ? it.files : [])
    const paths = changes.map((c: any) => (typeof c === 'string' ? c : (c?.path ?? c?.file ?? ''))).filter(Boolean)
    const label = paths.length ? paths.map((p: string) => clipCmd(p)).join(', ') : clipCmd(it.path ?? it.file ?? '')
    if (!label) return started && id ? { id, phase, title: '编辑文件…' } : null
    return { id: id ?? `file:${label}`, phase, title: `编辑文件: ${label}` }
  }
  return null
}

/**
 * 「模型开始/结束自动压缩上下文了吗」。
 *
 * ★★自动压缩要一分多钟,而这段时间 codex 一个 token 都不吐。不认这个事件,界面上就只有
 *  「主代理思考中…」加一个越走越大的秒数 —— 和卡死长得一模一样(用户 2026-09-08 报的就是这个)。
 * ★两种拼写都收:app-server(v2)的 thread item 是小驼峰 `contextCompaction`,而 exec 那条 JSONL
 *  沿用蛇形 `context_compaction`(两个名字在 codex 自己的 schema 里同时存在,`codex app-server
 *  generate-json-schema` 可查)。和这个文件里 `command_execution || exec_command` 的处理同一个道理。
 * ★item.completed 回到 thinking:压缩结束后 codex 接着把这一轮跑完,不是轮次结束。
 */
export function codexCompactionPhase(obj: any): TurnPhase | null {
  // 老通道:`thread/compacted`(schema 里已标 Deprecated,但老版本 codex 只发这个)。
  // 它只报「压缩完了」,没有开始事件 —— 所以只用来回到 thinking。
  if (obj?.type === 'thread.compacted') return 'thinking'
  const started = obj?.type === 'item.started'
  const completed = obj?.type === 'item.completed'
  if ((!started && !completed) || !obj.item || typeof obj.item !== 'object') return null
  const itype = String(obj.item.type ?? obj.item.item_type ?? '')
  if (itype !== 'contextCompaction' && itype !== 'context_compaction') return null
  return started ? 'compacting' : 'thinking'
}

type CodexActionLoggable = { kind: 'assistant' | 'assistant-final'; text: string } | { kind: 'think'; text: string }

/** Map a CodexAction (from parseCodexEvent) to the log level + kind for run() onLog. */
function codexKind(a: CodexActionLoggable): { level: 'info' | 'ok' | 'accent'; kind: 'think' | 'tool' | 'file' | 'output' } {
  if (a.kind === 'assistant-final' || a.kind === 'assistant') return { level: 'accent', kind: 'output' }
  // a.kind === 'think' — disambiguate by the pre-applied label prefix
  if (a.text.startsWith('调用 shell')) return { level: 'accent', kind: 'tool' }
  if (a.text.startsWith('编辑文件')) return { level: 'accent', kind: 'file' }
  return { level: 'info', kind: 'think' }
}

/**
 * 从一条 codex 事件里取出**真正的失败原因**;不是失败就返回 null。
 *
 * ★★★codex 把**警告也发成 `type: "error"` 的条目**。2026-09-17 实测:一次完全成功的调用里
 *  就带了两条(hook 信任绕过、技能描述被截断)。把它们当失败的后果是:一个跑通的回合
 *  被显示成「错误: Skill descriptions were shortened…」—— 那句话没说错,只是不该出现在那儿。
 *  所以警告在这儿就滤掉,不往上冒。
 */
export function codexErrorMessage(obj: any): string | null {
  if (!obj || typeof obj !== 'object') return null
  if (obj.type === 'turn.failed') return String(obj.error?.message ?? obj.error ?? 'codex turn failed')
  // API errors (e.g. 400 model-not-supported) carry the real reason under `error.message`; some
  // shapes put it at the top level. Prefer the nested message so users see the actual cause.
  if (obj.type === 'error') {
    const nested = obj.error && typeof obj.error === 'object' ? obj.error.message : obj.error
    return String(obj.message ?? nested ?? 'codex error')
  }
  // Item-level error (e.g. config deprecation / model-not-supported arrives this way).
  if (obj.type === 'item.completed' && obj.item?.type === 'error') {
    const m = String(obj.item.message ?? 'codex error')
    // ★警告不是失败。判据收在 `codexErrorMeaning.ts` 一处 —— 那边有测试钉着真实报文。
    return isCodexWarning(m) ? null : m
  }
  return null
}

// Only force `-m` for an explicitly-chosen non-default model.
function codexModelArgs(model: string): string[] { return model && model !== 'default' ? ['-m', model] : [] }

// App-server variant of the above: `-m` is a flag scoped to the `exec`/`chat` subcommand. The
// app-server transport spawns `codex [...] app-server` directly (no `exec` subcommand in front),
// so `-m` before `app-server` may not be recognised — pass the model as a `-c` config override
// instead, which codex accepts at any point on the command line.
/** 自己要带开发者指令时,隔离那组里清空指令的那一对就不带了:免得同一个键传两遍,靠先后决定谁赢 */
function withoutEmptyInstructions(args: string[], drop: boolean): string[] {
  if (!drop) return args
  const out: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-c' && args[i + 1] === 'developer_instructions=""') { i++; continue }
    out.push(args[i])
  }
  return out
}
function codexModelConfigArgs(model: string): string[] { return model && model !== 'default' ? ['-c', `model="${model}"`] : [] }

// 快速档:开 → `-c service_tier="priority"`(`-c` 在 exec / exec resume / app-server 前都认)。
// ★关/缺省 → **什么都不传**,不是传 "default":不覆盖就是让 codex 跟用户自己的配置走。
// 「关」= 不传,跟 config.toml 里写的档走(两条传输都读用户配置)。
function codexServiceTierArgs(fast: boolean | undefined): string[] { return fast ? ['-c', `service_tier="${CODEX_FAST_TIER}"`] : [] }
// 推理强度:`-c model_reasoning_effort="…"`(exec 和 app-server 前都认)。不选 = 不传,跟用户配置 / 模型默认走。
function codexEffortArgs(effort: string | undefined): string[] { return effort ? ['-c', `model_reasoning_effort="${effort}"`] : [] }

/** codex's system-side channel (`developer_instructions`, codex 0.154) for the computer-use directive; [] without one. */
export function codexInstructionArgs(env: NodeJS.ProcessEnv): string[] {
  const d = computerUseDirective(env)
  return d ? ['-c', `developer_instructions=${tomlString(d)}`] : []
}

/**
 * app-server 没起来、这一轮退回 exec:记一条日志 + 告诉用户一声(这一轮没有权限门、也不能插话)。
 * ★★不许静默(2026-09-17):exec 那条路 approval_policy 恒为 "never",「悄悄换了条能力更弱的路」必须留痕,
 *  否则它和「功能坏了」在现场无法区分。每次回落只记这一条,不再另报 onError —— 这一轮照常完成。
 */
const fallbackNoticed = new Set<string>()
function noteAppServerFallback(bin: string, reason: string, onStatus?: (t: string) => void): void {
  logError('codex', 'app-server 起不来,本轮回落到 exec(这条路没有权限门)', reason)
  // 给用户的那一句:每次 app 运行、每个 codex 路径只说一次 —— 老版本 codex 每一轮都会回落,不能每轮都说。
  if (!onStatus || fallbackNoticed.has(bin)) return
  fallbackNoticed.add(bin)
  onStatus('codex 的 app-server 没起来,本轮回落到 exec —— 这条路不会升起权限门。')
}

// The forge_propose_plan chat directive now lives in ../forgeChatDirective (shared with qoder,
// which also can't see .claude/skills). Re-exported here for existing importers/tests.
export { forgeChatDirective } from '../forgeChatDirective'
function now() { return new Date().toISOString().slice(11, 19) }

export interface CodexSpec {
  bin?: string; preArgs?: string[]; defaultModels: Model[]
  /** 这个模型有没有快速档。缺省读本机 ~/.codex/models_cache.json(见 codexModels.ts);测试注入。 */
  modelHasFastTier?: (model: string) => boolean
}

export function makeCodexProvider(spec: CodexSpec): AgentProvider {
  const bin = spec.bin ?? 'codex'
  const defaultModels: Model[] = spec.defaultModels ?? []
  const modelHasFastTier = spec.modelHasFastTier ?? ((m: string) => codexModelHasFastTier(m))
  return {
    id: 'codex',
    displayName: 'Codex',
    bin,
    capabilities: { structuredOutput: true, permissionHook: false, pty: false, mcpTools: true, liveModels: true },
    async detect() { try { await execa(bin, ['--version']); return true } catch { return false } },
    // Read real local models from ~/.codex/models_cache.json; fall back to the static defaults
    // only when the cache is missing (so the list is never empty on a fresh install).
    async listModels() { const local = readCodexModelsCache(); return local.length ? withCodexDefault(local) : defaultModels },
    async listModelsLive() {
      const local = readCodexModelsCache()
      if (!local.length) throw new ModelsUnavailableError('other', '本机还没有 ~/.codex/models_cache.json,先用 Codex 聊一次再刷新')
      return withCodexDefault(local)
    },
    run(task: AgentTask, cb: AgentCallbacks, env): AgentSession {
      cb.onState('run')
      const scanner = createFenceScanner(p => cb.onHandoff?.(p))
      const usage = makeUsageTracker(u => cb.onUsage?.(u))
      // Only the app-server transport ever emits a streamed 'assistant' delta ahead of the final
      // 'assistant-final' item — exec's `codex exec --json` only emits item.completed, never deltas,
      // so this stays false (inert) on the exec path. Mirrors chat()'s `handle` dedup below.
      let sawDelta = false
      // Per-line rendering shared by both transports: exec's processLine (below, fed raw JSONL from
      // stdout) and the app-server branch (fed the exec-shaped events driveCodexTurn adapts).
      // `rawLine` is the original JSONL text — only exec has one; the app-server branch (no raw
      // wire text, just an already-parsed object) falls back to re-stringifying it.
      const handleRunEvent = (obj: unknown, rawLine?: string) => {
        // Codex usage (if present in a claude-compatible shape) feeds the same context bar; when
        // codex's usage shape differs, extractContextTokens returns null and the bar simply omits.
        usage.feed(obj)
        { const tt = extractTurnTokens(obj); if (tt) cb.onTurnTokens?.(tt) }
        // Try parseCodexEvent first — it handles both item format and legacy msg format.
        const actions = parseCodexEvent(obj)
        if (actions.length > 0) {
          for (const a of actions) {
            if (a.kind === 'session') { cb.onSession?.(a.id); continue }  // forward session id to sidecar
            const loggable = a as CodexActionLoggable
            if (loggable.kind === 'assistant') sawDelta = true
            // A streamed delta already rendered the text — drop the duplicate full-text
            // item.completed render (app-server double-renders otherwise: fragmented deltas +
            // a full duplicate). Deltas themselves are still logged (still `kept`/`cb.onLog`d below).
            else if (loggable.kind === 'assistant-final' && sawDelta) continue
            const { level, kind } = codexKind(loggable)
            const kept = loggable.text.split('\n').flatMap(l => scanner.feedLine(l))
            if (kept.length) cb.onLog({ ts: now(), text: kept.join('\n'), level, kind })
          }
          return
        }
        // parseCodexEvent returned nothing — fall back to the legacy level heuristic for
        // lifecycle events (task_complete, result) and handoff fence bodies.
        const o = obj as Record<string, any>
        const t = o.msg?.type ?? o.type
        const text = o.msg?.message ?? o.text ?? o.message
        if (typeof text !== 'string' || text === '') {
          // A JSON line with no recognised codex event type may be a handoff fence body
          // (handoff JSON is always valid JSON). Fail-open through the scanner so the fence
          // is detected and the line isn't silently dropped; recognised type-less-text
          // events (lifecycle noise) still fall through and are ignored.
          if (t === undefined) {
            const kept = scanner.feedLine(rawLine ?? JSON.stringify(o))
            if (kept.length) cb.onLog({ ts: now(), text: kept.join('\n'), level: 'info' })
          }
          return
        }
        let level: 'accent' | 'ok' | 'info'
        if (t === 'agent_message' || t === 'assistant') level = 'accent'
        else if (t === 'task_complete' || t === 'result') level = 'ok'
        else level = 'info'
        const kept = String(text).split('\n').flatMap(l => scanner.feedLine(l))
        if (kept.length) cb.onLog({ ts: now(), text: kept.join('\n'), level })
      }
      // exec 传输(也是 app-server 起不来时这一轮的回落)。
      const runExec = (): AgentSession => {
        const args = spec.preArgs
          ? [...spec.preArgs]
          : ['exec', ...codexAppServerIsolationArgs(env), '--json', '--skip-git-repo-check', ...permissionArgs('codex', task.permissionMode ?? 'auto'), ...codexModelArgs(task.model), ...forgeCodexConfigArgs(env), task.prompt]
        // stdin: 'ignore' so codex doesn't block waiting on stdin (the same hang as chat()).
        const child: ResultPromise = spawnAgent(bin, args, { cwd: task.cwd, env, reject: false, stdin: spec.preArgs ? undefined : 'ignore' })
        let buf = ''
        const processLine = (raw: string) => {
          const line = raw.trim()
          if (!line) return
          let obj: unknown
          try { obj = JSON.parse(line) } catch {
            // Garbage / non-JSON raw line: run through scanner at info level
            const kept = scanner.feedLine(line)
            if (kept.length) cb.onLog({ ts: now(), text: kept.join('\n'), level: 'info' })
            return
          }
          handleRunEvent(obj, line)
        }
        child.stdout?.on('data', (b: Buffer) => {
          // Any stdout byte means the process is alive — including in-flight item.started/updated
          // lifecycle events that map to no log line. Signal liveness before parsing so the
          // orchestrator watchdog never kills a healthy agent mid-generation.
          cb.onActivity?.()
          buf += b.toString()
          let nl: number
          while ((nl = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, nl); buf = buf.slice(nl + 1)
            processLine(line)
          }
        })
        const done = child.then((res) => {
          processLine(buf); buf = '' // flush any final line with no trailing newline
          for (const out of scanner.flush()) {
            cb.onLog({ ts: now(), text: out, level: 'info' })
          }
          const ok = res.exitCode === 0
          if (!ok) {
            const stderr = String(res.stderr ?? '').trim()
            logError('codex', `run 失败 · 退出码 ${res.exitCode}`, [
              `cmd: ${clipArgs(bin, args)}`,
              `cwd: ${task.cwd}`,
              stderr ? `stderr: ${stderr.slice(-1500)}` : '',
            ].filter(Boolean).join('\n'))
          }
          cb.onState(ok ? 'ok' : 'err')
          const result = { ok, summary: ok ? '完成' : `退出码 ${res.exitCode}` }
          cb.onDone(result); return result
        }).catch((err) => {
          logError('codex', 'run 异常', `${(err as Error)?.message ?? err}\ncmd: ${clipArgs(bin, args)}\ncwd: ${task.cwd}`)
          cb.onState('err'); cb.onError(err as Error); return { ok: false }
        })
        return { id: task.agentId, cancel: () => { killTree(child) }, done }
      }
      // App-server transport: drive the turn over JSON-RPC instead of spawning `codex exec`. Skipped for
      // preArgs specs (e.g. custom codex-derived providers) which don't necessarily speak app-server the same way.
      // ★工作流阶段只在用户**亲手选了** app-server 时才走它:默认值切到 app-server 是为了聊天里的插话,
      //  无人值守的阶段不能因此开始停在审批门上(app-server 是 on-request,exec 是 never)。
      const st = readSettings()
      const useAppServer = st.codexTransport === 'app-server' && st.codexTransportChosen === true && !spec.preArgs
      if (useAppServer) {
        const forge = forgeCodexConfigArgs(env).length > 0
        const { sandbox, approvalPolicy } = codexSandboxApproval(task.permissionMode ?? 'auto', forge)
        let handle: ReturnType<typeof driveCodexTurn> | null = null
        try {
          handle = driveCodexTurn(
            { cwd: task.cwd, prompt: task.prompt, modelArgs: codexModelConfigArgs(task.model), configArgs: [...codexAppServerIsolationArgs(env), ...forgeCodexConfigArgs(env)], sandbox, approvalPolicy, bin, env, fallbackOnStartFailure: true },
            {
              onEvent: (e) => { cb.onActivity?.(); handleRunEvent(e) },
              // codex 的审批只有放行/拒绝两态(没有 claude AskUserQuestion 那种带选项的问题),把可能的
              // 回答形态收敛回二值。
              onApproval: async (r) => confirmAllowed(await cb.onConfirm(codexGateReq(r))),
              onSession: (id) => cb.onSession?.(id),
              // ★★两个调用方(run / chat)都要接 —— 见 [[trap-two-call-sites-run-vs-chat]]:
              //  只接一处 = 工作流里能看见提示、聊天里照旧是个不动的光标。
              onNotice: (t) => cb.onLog({ ts: now(), level: 'info', kind: 'think', text: t }),
              onUsage: (u) => cb.onUsage?.(u),
              onError: (m) => { logError('codex', 'app-server run 错误', m) },
              onTurnStarted: () => cb.onActivity?.(),
            },
          )
        } catch (e) {
          // A SYNCHRONOUS driveCodexTurn throw (spawn-option error before the child even starts).
          noteAppServerFallback(bin, String((e as Error)?.message ?? e))
          handle = null
        }
        if (handle) {
          const app = handle
          let current: { cancel(): void } = app
          let cancelled = false
          const done = app.done.then((res): Promise<AgentResult> | AgentResult => {
            // 握手没成、这一轮没开始:退回 exec 照常跑完(同 chat())。
            if (res.startFailed && !cancelled) {
              noteAppServerFallback(bin, res.error ?? '')
              const ex = runExec()
              current = ex
              return ex.done
            }
            for (const out of scanner.flush()) cb.onLog({ ts: now(), text: out, level: 'info' })
            cb.onState(res.ok ? 'ok' : 'err')
            const result = { ok: res.ok, summary: res.ok ? '完成' : 'codex app-server 失败' }
            cb.onDone(result)
            return result
          }).catch((err) => {
            logError('codex', 'app-server done 异常', String((err as Error)?.message ?? err))
            return { ok: false }
          })
          return { id: task.agentId, cancel: () => { cancelled = true; current.cancel() }, done }
        }
      }
      return runExec()
    },
    chat(task: ChatTask, cb: ChatCallbacks, env): AgentSession {
      // Non-interactive: --skip-git-repo-check (a workspace root may not be a git repo) and
      // approval_policy=never so codex never blocks waiting for an approval response (the
      // earlier "stuck on 思考中" hang). workspace-write lets it operate inside the cwd.
      // Resume the prior turn natively when we have a stored thread id, so codex sees the full
      // conversation (its own earlier 1/2/3 proposal etc.) instead of starting fresh each turn.
      // `codex exec resume <SESSION_ID> [PROMPT]` — SESSION_ID is the thread.started thread_id.
      const head = task.sessionId ? ['exec', 'resume', task.sessionId] : ['exec']
      // 会话上的快速开关是存量设置:换到一个没有快速档的模型(含 'default')后不再带它 —— 只在模型自己
      // 在 models_cache 里报了 priority 档时才传。两条传输(exec / app-server)共用这一份。
      const tierArgs = [...codexServiceTierArgs(task.fast === true && modelHasFastTier(task.model)), ...codexEffortArgs(task.effort)]
      // computer use goes as developer_instructions (codexInstructionArgs), not into the transcript every turn
      const directive = forgeChatDirective(env, { computerUse: false })
      const instrArgs = codexInstructionArgs(env)
      const body = buildChatPrompt(task)
      const prompt = directive ? `${directive}\n\n${body}` : body
      const start = Date.now()
      // 两个语义必须分开,合成一个变量就必然二选一错一个:
      //   sawDelta     —— 「当前这条消息」是否已经流过增量。只用来丢弃紧随其后那条同内容的 final
      //                   (app-server 会先流增量再补一条完整 final)。每收到一条 final 就重开窗口。
      //   deliveredAny —— 「整轮」是否交付过任何正文。只用来做收尾的「无回复」判定,以及消息间加分隔。
      let sawDelta = false
      let deliveredAny = false
      let lastErr: string | null = null
      const usage = makeUsageTracker(u => cb.onUsage?.(u))
      // Per-event handling shared by both transports: exec's processLine (below, fed raw JSONL from
      // stdout) and the app-server branch (fed the exec-shaped events driveCodexTurn adapts). Hoisted
      // above the transport branch — along with its mutable state (sawDelta/lastErr/ctxMaxSeen) — so
      // both share the exact same function/state instead of duplicating it.
      const handle = (obj: unknown) => {
        const err = codexErrorMessage(obj)
        if (err) lastErr = err
        // Best-effort context usage: codex's chat events rarely carry a claude-compatible usage
        // object, so extractContextTokens usually returns null and the bar simply omits. Kept for
        // symmetry with run() so a compatible usage shape would feed the session context meter.
        usage.feed(obj)
        { const tt = extractTurnTokens(obj); if (tt) cb.onTurnTokens?.(tt) }
        // Surface codex's command/file execution in the 执行 block (title + output), then drop the
        // duplicate think step parseCodexEvent renders for the same item.
        const toolAct = codexToolActivity(obj)
        if (toolAct) cb.onToolActivity?.(toolAct)
        // 自动压缩:换 think 折叠块的标题,别让这一分多钟看着像卡死。
        const ph = codexCompactionPhase(obj)
        if (ph) cb.onPhase?.(ph)
        for (const a of parseCodexEvent(obj)) {
          if (a.kind === 'session') cb.onSession(a.id)
          else if (a.kind === 'assistant') { sawDelta = true; deliveredAny = true; cb.onAssistantDelta(a.text) }
          // ★ 一轮里 agent_message 出现多次是 codex 的常态,不是异常:工具调用前先发一句前言
          //   (「我先读一下 note.txt。」),调用完再发真正的答案。所以这里**不能**一轮只收一条 ——
          //   曾经用一个 sawDelta 同时兼「已交付过正文」和「刚流过增量」,第一条 final 置位之后,后面
          //   每一条 agent_message 都撞上 `if (!sawDelta)` 被静默丢弃,回答停在前言那句,看着就像
          //   「codex 老是中断」。
          // 去重窗口按【消息】重开:只有紧挨着增量的那条 final 才是重复品,丢掉它并复位,下一条消息
          //   重新判断。而「无回复」判定改看 deliveredAny —— 交付过正文就不是无回复(否则收尾会走
          //   cb.onError,随后的 cb.onDone 被 chatService 的 settled 守卫丢弃:不记 tokens、不亮未读
          //   圆点、机器人报 ❌,而界面上完全看不出来,因为正文早已累积在 chatService 的 text 里)。
          else if (a.kind === 'assistant-final') {
            if (sawDelta) sawDelta = false                                   // 增量已渲染过 → 丢弃这条重复的完整文本
            else { cb.onAssistantDelta(deliveredAny ? `\n\n${a.text}` : a.text); deliveredAny = true }
          }
          else if (a.kind === 'think') { if (a.text.startsWith('调用 shell') || a.text.startsWith('编辑文件')) continue; cb.onThinkDelta(a.text) }
        }
      }
      // exec 传输(也是 app-server 起不来时这一轮的回落):一次性 `codex exec --json` 子进程。
      const runExec = (): AgentSession => {
        // codex only executes an MCP tool call when sandbox_mode is danger-full-access; with
        // read-only/workspace-write it treats the call as a sandbox escape and — since approval_policy
        // is "never" — cancels it ("user cancelled MCP tool call"), so chat-initiated forge_delegate /
        // forge_propose_plan never reach the bridge. When forge is injected, force full access for the
        // chat orchestrator (its real read/write work is delegated to separately-sandboxed sub-agents).
        const forgeCodexArgs = forgeCodexConfigArgs(env)
        const codexPermArgs = forgeCodexArgs.length
          ? ['-c', 'sandbox_mode="danger-full-access"', '-c', 'approval_policy="never"']
          : permissionArgs('codex', task.permissionMode ?? 'auto')
        const args = spec.preArgs
          ? [...spec.preArgs]
          // ★不再用 --ignore-user-config:它把 config.toml 整个丢掉,连 model_provider / base_url 一起 ——
          //  走中转的用户就回落成 OpenAI 官方,报「Not logged in」(2026-12-27 用户报)。改成和 app-server
          //  同一套 -c 覆盖:只关 notify / 插件 / 开发者指令 / 用户的 MCP,中转、key、模型照用户配置走。
          // sandbox via `-c sandbox_mode` (NOT `-s`): `codex exec resume` rejects the `-s`/`--sandbox`
          // flag ("unexpected argument '-s'"), but accepts the config override — and so does plain `exec`.
          : [...head, ...withoutEmptyInstructions(codexAppServerIsolationArgs(env), instrArgs.length > 0), '--json', '--skip-git-repo-check', ...codexPermArgs, ...codexModelArgs(task.model), ...tierArgs, ...forgeCodexArgs, ...instrArgs, prompt]
        // stdin: 'ignore' so codex doesn't block reading stdin. A wedged turn is reclaimed by an
        // INACTIVITY watchdog (below) — NOT a hard wall-clock timeout, which used to kill long-but-
        // healthy turns (a big input reads/reasons past 180s → killed with zero output → "chat 无回复").
        const child: ResultPromise = spawnAgent(bin, args, { cwd: task.cwd, env, reject: false, stdin: 'ignore' })
        // ★静默先报告、半小时才回收(见 idleWatchdog 的 StallPolicy)。原来是 4 分钟无声 SIGTERM,
        // 而静默可能只是在等一个我们看不见的人(外部钩子 / 浏览器授权 / sudo / git 凭据)。
        const wd = makeIdleWatchdog(CHAT_IDLE_MS,
          () => cb.onStatus?.(`⏳ 已经 ${Math.round(CHAT_IDLE_MS / 1000)}s 没有任何输出。可能在等一个 Forge 看不见的确认（外部钩子 / 浏览器授权 / sudo）。要停就点上面的停止。`),
          undefined,
          { hardMs: CHAT_STALL_KILL_MS, onDeadline: () => { cb.onStatus?.('⚠ 太久没有任何输出，已回收这一轮。'); try { killTree(child) } catch { /* already gone */ } } })
        let buf = ''
        let rawOut = ''   // raw stdout we couldn't turn into assistant/think output
        let rawErr = ''   // raw stderr (codex logs/errors)
        let errBuf = ''   // stderr line-splitter for live onStatus forwarding
        const cap = (s: string, add: string) => (s + add).slice(-2000)   // keep a bounded tail
        const processLine = (raw: string) => {
          const line = raw.trim()
          if (!line) return
          rawOut = cap(rawOut, line + '\n')
          try { handle(JSON.parse(line)) } catch { /* non-JSON banner line — kept in rawOut for diagnostics */ }
        }
        child.stdout?.on('data', (b: Buffer) => {
          wd.beat()
          buf += b.toString()
          let nl: number
          while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl); buf = buf.slice(nl + 1); processLine(line) }
        })
        child.stderr?.on('data', (b: Buffer) => {
          wd.beat()
          const s = b.toString()
          rawErr = cap(rawErr, s)
          errBuf += s
          let nl: number
          while ((nl = errBuf.indexOf('\n')) >= 0) { const line = errBuf.slice(0, nl).trim(); errBuf = errBuf.slice(nl + 1); if (line && !isCodexInternalLog(line)) cb.onStatus?.(line) }
        })
        const done = child.then((res) => {
          wd.clear()
          processLine(buf); buf = ''
          if (errBuf.trim() && !isCodexInternalLog(errBuf.trim())) { cb.onStatus?.(errBuf.trim()); errBuf = '' }
          // No reply produced → surface the best diagnostic we have so it's never a silent empty bubble:
          // a parsed error event, else the raw stderr/stdout codex emitted, else a bare exit-code note.
          if (!deliveredAny) {
            let diag = lastErr ?? ''
            if (!diag && (wd.firedFlag || res.timedOut)) diag = 'codex 长时间无响应（240s 无任何输出）已终止 —— 可尝试拆分过长的输入，或检查网络/实验功能配置'
            if (!diag && rawErr.trim()) diag = `codex stderr:\n${rawErr.trim()}`
            if (!diag && rawOut.trim()) diag = `codex 输出(未解析):\n${rawOut.trim()}`
            if (!diag) diag = `codex 无输出 (退出码 ${res.exitCode})`
            cb.onError(new Error(diag))
            logError('codex', 'chat 无回复', `cmd: ${clipArgs(bin, args)}\ncwd: ${task.cwd}\n${diag}`)
          } else if (res.exitCode !== 0) {
            logError('codex', `chat 退出码 ${res.exitCode}`, [`cmd: ${clipArgs(bin, args)}`, rawErr.trim() ? `stderr: ${rawErr.trim()}` : ''].filter(Boolean).join('\n'))
          }
          const elapsed = Math.round((Date.now() - start) / 1000)
          cb.onDone({ elapsed })
          return { ok: res.exitCode === 0, summary: res.exitCode === 0 ? '完成' : `退出码 ${res.exitCode}` }
        }).catch((err) => {
          wd.clear()
          logError('codex', 'chat 异常', `${(err as Error)?.message ?? err}\ncmd: ${clipArgs(bin, args)}\ncwd: ${task.cwd}`)
          cb.onError(err as Error); return { ok: false }
        })
        return { id: task.id, cancel: () => { wd.clear(); killTree(child) }, done }
      }
      // App-server transport (default; codexTransport): drive the turn over JSON-RPC instead of spawning
      // `codex exec`. Skipped for preArgs specs, mirroring run()'s app-server branch. Events are fed through
      // the same `handle` the exec path uses, so both transports render identically; `cb.onConfirm` is
      // optional on ChatCallbacks, so a missing confirm gate fails closed to 'deny' rather than approving
      // unattended. Only this transport supports 插话 (turn/steer).
      const useAppServer = readSettings().codexTransport === 'app-server' && !spec.preArgs
      if (useAppServer) {
        const forge = forgeCodexConfigArgs(env).length > 0
        const { sandbox, approvalPolicy } = codexSandboxApproval(task.permissionMode ?? 'auto', forge)
        let appHandle: ReturnType<typeof driveCodexTurn> | null = null
        // 插话能力:拿到 turnId 才亮,这一轮收尾(或回落到 exec)就熄。
        let ready = false
        let erred = false   // 这一轮已经报过错(不再叠一条「无输出」)
        const listeners: ((r: boolean) => void)[] = []
        const setReady = (r: boolean) => { if (ready === r) return; ready = r; for (const l of listeners) l(r) }
        // The exec chat path guards against a wedged turn with an INACTIVITY watchdog (armed on spawn,
        // beaten on every stdout/stderr chunk). The app-server transport has no equivalent liveness guard
        // of its own — if codex wedges mid-turn (process alive, emitting nothing over the JSON-RPC
        // stream), `done` never resolves and the spinner never clears. Mirror the exec path: arm on
        // start, beat on every event/approval, clear on settle.
        // 同 exec 那条路:静默先报告,半小时才回收(见 idleWatchdog 的 StallPolicy)。
        const wd = makeIdleWatchdog(CHAT_IDLE_MS,
          () => cb.onStatus?.(`⏳ 已经 ${Math.round(CHAT_IDLE_MS / 1000)}s 没有任何输出。可能在等一个 Forge 看不见的确认（外部钩子 / 浏览器授权 / sudo）。要停就点上面的停止。`),
          undefined,
          { hardMs: CHAT_STALL_KILL_MS, onDeadline: () => { cb.onStatus?.('⚠ 太久没有任何输出，已回收这一轮。'); appHandle?.cancel() } })
        try {
          appHandle = driveCodexTurn(
            { cwd: task.cwd, prompt, modelArgs: [...codexModelConfigArgs(task.model), ...tierArgs], configArgs: [...codexAppServerIsolationArgs(env), ...forgeCodexConfigArgs(env), ...instrArgs], sandbox, approvalPolicy, resumeThreadId: task.sessionId || undefined, bin, env, fallbackOnStartFailure: true },
            {
              onEvent: (e) => { wd.beat(); handle(e) },
              // Pause the idle watchdog while the user decides on this approval — awaiting a human is not
              // a wedge, so the 240s inactivity timer must not cancel the turn out from under them.
              onApproval: async (r) => {
                if (!cb.onConfirm) return 'deny'
                wd.pause()
                try { return confirmAllowed(await cb.onConfirm(codexGateReq(r))) }
                finally { wd.resume() }
              },
              onSession: (id) => cb.onSession(id),
              onNotice: (t) => cb.onStatus?.(t),
              onUsage: (u) => cb.onUsage?.(u),
              onError: (m) => { erred = true; cb.onError(new Error(m)) },
              onTurnStarted: () => { wd.beat(); setReady(true) },
            },
          )
        } catch (e) {
          // A SYNCHRONOUS driveCodexTurn throw (spawn-option error before the child even starts).
          noteAppServerFallback(bin, String((e as Error)?.message ?? e), cb.onStatus)
          wd.clear()
          appHandle = null
        }
        if (appHandle) {
          const app = appHandle
          let current: { cancel(): void } = { cancel: () => { wd.clear(); app.cancel() } }
          let fellBack = false
          let cancelled = false
          const done = app.done.then((res): Promise<AgentResult> | AgentResult => {
            setReady(false)
            wd.clear()
            // 进程起不来 / 握手没成(老版本 codex 不认 app-server、启动即退……):这一轮还没开始,
            // 退回 exec 把它照常跑完。不改用户的设置,下一轮还先试 app-server。
            if (res.startFailed && !cancelled) {
              fellBack = true
              noteAppServerFallback(bin, res.error ?? '', cb.onStatus)
              const ex = runExec()
              current = ex
              return ex.done
            }
            // 同 exec:一个字都没交付、也没报过错 → 给一条诊断,不留空白气泡。
            if (!deliveredAny && !erred && !cancelled) {
              const diag = lastErr ?? 'codex 无输出(app-server 这一轮结束了,但没有任何回复)'
              cb.onError(new Error(diag))
              logError('codex', 'chat 无回复(app-server)', `cwd: ${task.cwd}\n${diag}`)
            }
            cb.onDone({ elapsed: Math.round((Date.now() - start) / 1000) })
            return { ok: res.ok, summary: res.ok ? '完成' : 'codex app-server 失败' }
          }).catch((err) => {
            wd.clear()
            logError('codex', 'app-server done 异常', String((err as Error)?.message ?? err))
            return { ok: false }
          })
          return {
            id: task.id,
            cancel: () => { cancelled = true; current.cancel() },
            done,
            // 与正常发送同一个构造(buildChatPrompt,附件路径跟在正文后);forge 指令已随这一轮的首条消息给过。
            interject: async (text, attachments) => {
              if (fellBack || !ready) return false
              return app.steer(buildChatPrompt({ ...task, prompt: text, attachments }))
            },
            watchInterjectable: (l) => { listeners.push(l); if (ready) l(true) },
          }
        }
      }
      return runExec()
    }
  }
}
