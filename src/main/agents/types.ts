import type { Attachment, AskAnswers, AskQuestion, ContextUsage } from '@shared/types'

export interface HandoffPayload { summary: string; artifacts?: { path: string; kind: string }[] }

export type AgentState = 'wait' | 'run' | 'stalled' | 'awaiting' | 'ok' | 'err'
export interface Model {
  id: string; label: string; description?: string
  /** codex:这个模型支持快速档(service tier "priority")。只有 codex 的 models_cache 会给。 */
  fastTier?: boolean
  /** 这个模型支持的推理强度(codex 从 models_cache 的 supported_reasoning_levels 读;其余家不填) */
  efforts?: string[]
  /** codex 自己对快速档的描述(如 "1.5x speed, increased usage"),只用作 chip 的 title。 */
  fastTierDescription?: string
}
export interface AgentCapabilities {
  structuredOutput: boolean; permissionHook: boolean; pty: boolean
  mcpTools?: boolean; liveModels?: boolean
  /**
   * 这个 CLI 自己就能操作浏览器(本期 = claude 的 `--chrome`)。
   * ★静态声明,不做运行时探测:解析 `--help` 太脆,而「这个版本有没有」是跟 CLI 版本走的事实;
   *  版本太老时让用户看到 CLI 自己的报错,比我们猜一个状态诚实。
   */
  browserUse?: boolean
}

export interface LogLine { ts: string; text: string; level: 'info' | 'ok' | 'accent' | 'run'; kind?: 'think' | 'tool' | 'file' | 'output' }
// agentId: which sub-agent lane raised this (undefined = main agent). toolName: the gated tool
// (e.g. Bash/Write) for a clearer gate label. Both optional → existing callers unaffected.
// questions: 这道门其实是「请回答」而非「批准执行」(claude AskUserQuestion)。带着它的门必须用
// ConfirmDecision 的对象形态把用户的选择带回来,只回 'allow' 会让模型收到「没等到回复」。
export interface ConfirmReq {
  title: string; where?: string; agentId?: string; toolName?: string; questions?: AskQuestion[]
  /** 这道门问的是哪一次工具调用(claude 的 `can_use_tool.tool_use_id`)。和 `ToolActivity.id` 是同一个值。 */
  toolUseId?: string
  /**
   * 门被「完全访问」自动放行时调这个,**代替**往对话里发一条审计消息 ——
   * 由 chatService 提供,把「自动放行」记在对应那张工具卡上(见 `ToolActivity.autoAllowed`)。
   * ★没有它(或者没有 `toolUseId`)的调用方仍然回落成发消息:悄悄放行是不允许的。
   */
  onAutoAllow?: () => void
  /**
   * 这次请求**确定是只读**的(读文件 / 列目录 / 搜索),不写不联网。
   *
   * ★★只在 provider **自己**能给出这个判断时才为 true。codex 在审批请求里带了 `commandActions`
   *  (一个 read|listFiles|search|unknown 的标签联合,官方 schema 里有),所以它给得出来;
   *  别的 provider 给不出来就一直是 undefined —— **绝不在这里靠命令字符串猜**。
   *  「靠正则判断这条命令安不安全」是安全工程里最经典的那个错,`rm` 藏在管道后面就绕过去了。
   * ★判据必须**失败即拦**:拿不准 = 不是只读 = 照常升门。
   */
  readOnly?: boolean
}
// 老形态 'allow'/'deny' 全部保留(绝大多数门只需要放行/拒绝);对象形态是回答通道。
export type ConfirmDecision = 'allow' | 'deny' | { decision: 'allow'; answers?: AskAnswers; response?: string }
/** 把任意 ConfirmDecision 收敛回二值,给只关心放行与否的调用方(codex 审批、只读委派等)。 */
export function confirmAllowed(d: ConfirmDecision): 'allow' | 'deny' {
  return d === 'deny' ? 'deny' : 'allow'
}
export interface InputReq { title: string; placeholder?: string }
export interface AgentResult { ok: boolean; summary?: string }

export interface AgentTask {
  stageKey: string
  agentId: string
  name: string
  prompt: string
  cwd: string
  model: string
  allowedTools?: string[]
  skills?: string[]
  // Permission shield inherited from the initiating chat session (dual-path design). Absent →
  // provider default (treated as 'auto' = workspace-write/acceptEdits, the historical run behavior).
  permissionMode?: import('@shared/permissions').PermissionMode
  /** 推理强度(见 shared/effort.ts);缺省 = 不传,跟 CLI 的默认走 */
  effort?: import('@shared/effort').Effort
}
export interface AgentCallbacks {
  onLog(line: LogLine): void
  onState(state: AgentState): void
  // Raw liveness signal: fired on ANY stdout traffic from the agent process, even traffic that
  // produces no log line (e.g. a long run of tool-input deltas while writing a large file). The
  // orchestrator uses it to keep the stall watchdog from killing a healthy but logless agent.
  onActivity?(): void
  // CLI session id from the provider (forwarded by run() when the stream emits a session event).
  // Optional: providers that don't emit a session id never call this; the run sidecar omits them.
  onSession?(id: string): void
  // Context-window usage (raw tokens): used = total context tokens consumed so far, window =
  // model's context window size. Fired (run() only) when the running max usage increases.
  onUsage?(u: ContextUsage): void
  /** claude 自己报的订阅额度(stream-json 的 rate_limit_event)。 */
  onRateLimit?(info: import('@shared/usage/rateLimit').RateLimitInfo): void
  // 每轮 token 成本(input+output),用于用量汇总账本;仅在有 result 事件用量时触发(见 extractTurnTokens)。
  onTurnTokens?(t: { input: number; output: number }): void
  onConfirm(req: ConfirmReq): Promise<ConfirmDecision>
  onInput(req: InputReq): Promise<string>
  onDone(result: AgentResult): void
  onError(err: Error): void
  onHandoff?(p: HandoffPayload): void
  // A grand-agent: this sub-agent spawned its OWN built-in Task. Surfaced (best-effort) so the IDs
  // panel can show it at depth 2. No resumable session id — `id` is the tool_use id.
  onSubagent?(ev: { id: string; phase: 'start' | 'done'; subagentType?: string; description?: string; result?: string; isError?: boolean }): void
}
export interface AgentSession {
  id: string
  cancel(): void
  done: Promise<AgentResult>
  /**
   * 把一条用户消息并进**这一轮**(排队的那条点了「插话」)。true = 已经交给 CLI,它属于这一轮,不能再进下一轮;
   * false = 这一轮已经结束 / 进程没了 / 现在插不进去 —— 调用方把它放回队列原位置。没有这个方法 = 这个 provider 不支持。
   * via 只给 chatService 记到用户消息上(谁发的),provider 不看。
   */
  interject?(text: string, attachments?: Attachment[], via?: string): Promise<boolean>
  /**
   * 有它 = 插话能力要等 provider 说 ready 才亮(codex app-server:拿到 turnId 之前 / 这一轮收尾之后 steer 必失败)。
   * listener(true) 时显示插话,listener(false) 时收起。没有它 = 有 interject 就一直可插(claude 常驻进程)。
   * 注册时已经 ready 的,会当场补一次 listener(true)。
   */
  watchInterjectable?(listener: (ready: boolean) => void): void
}

export interface ChatTask {
  id: string
  prompt: string
  model: string
  cwd: string
  sessionId?: string
  attachments?: Attachment[]
  permissionMode?: import('@shared/permissions').PermissionMode
  /** 这一轮允不允许操作浏览器。缺省 = 'off'(见 shared/browserUse.ts)。 */
  browserUse?: import('@shared/browserUse').BrowserUseMode
  /** 谁发的这一轮(handlers 盖的章)。只有本机轮次能换电脑操作工具:别的来源不算「开关变了」。 */
  origin?: import('@shared/types').ChatSendPayload['origin']
  /** 这一轮用快速档(codex service tier "priority")。缺省/false = 不覆盖,跟用户自己的 codex 配置走。 */
  fast?: boolean
  /** 推理强度(会话级设置,见 shared/effort.ts)。缺省 = 不传,跟 CLI 的默认 / 用户配置走 */
  effort?: import('@shared/effort').Effort
  /**
   * ACP 那几家(acp/acpProvider.ts)讲不了 ACP、要回落到 run() 之前问一次:run() 那条路没有逐操作的门
   * (gemini `--approval-mode yolo` / copilot `--allow-all-tools`),等于以「完全访问」跑。返回 false = 不跑。
   * ★★没给 = **不许回落**:这次调用按「这个 provider 没有 chat()」失败(AcpUnavailableError)。
   *  只有交互聊天那一轮(ipc/handlers.ts runTurn)有人能答这个问题;总结 / 蒸馏 / 门回答这些一次性调用
   *  在这条分支之前对这些 provider 本来就不跑。
   */
  beforeFallback?: () => Promise<boolean>
  /** 这一轮结束后进程可能留着跑后台任务:那之后发生的事走这里。不给 = 没人看得见,输出丢弃(见 ChatBackgroundHooks)。 */
  background?: ChatBackgroundHooks
  /** 一轮结束就连后台任务一起杀掉、不留进程(共商席位:没人看得见也没人停得了)。 */
  endWithTurn?: boolean
}
/**
 * 一轮在界面上结束之后,进程还活着(claude 的后台任务)。交互聊天那条路才给:它有输入框、有停止、有地方放回复。
 */
export interface ChatBackgroundHooks {
  /** 还在跑的后台任务数变了。stop 杀掉整棵进程树;任务数是 0 但进程还在时也给(CLI 自己那一轮可能还在跑);进程退出后是 null。 */
  onRunning(count: number, stop: (() => void) | null, tasks?: { id: string; desc: string; since: number }[]): void
  /** 没有这一轮的时候后台子代理要权限。 */
  onConfirm?(req: ConfirmReq): Promise<ConfirmDecision>
  /**
   * CLI 没等用户说话自己起了一轮(后台任务完成了)。调 attach 把这一轮的回调接上,可以晚一点调(事件会攒着)。
   * ★晚调之前先看 isCurrent:排队期间这一轮可能已经被用户消息接走,false 时什么都别开。
   */
  openTurn(attach: (cb: ChatCallbacks) => AgentSession, isCurrent: () => boolean): void
  /** 进程退出了:它的门不会再有人等。 */
  onExit?(): void
}
export interface ChatCallbacks {
  onSession(id: string): void
  onAssistantDelta(text: string): void
  // Overwrite the accumulated reply body with an authoritative full text. Used when a provider streams
  // word-level partials that lack the model's real paragraph newlines (qoder), then delivers a complete
  // assistant message that DOES carry them — replacing keeps live streaming yet fixes the final segmentation.
  // A no-op in effect when the text already matches (claude), so it's safe to call unconditionally.
  onAssistantReplace?(text: string): void
  onThinkDelta(text: string): void
  onActivity?(): void
  // Raw startup/runtime log lines (CLI stderr, MCP-connect chatter, non-JSON stdout). Surfaced live in
  // the think block so a slow spawn / MCP handshake / model-load shows real activity — the long silent
  // gap before the first token was the "感觉像卡住" complaint.
  onStatus?(text: string): void
  /**
   * 这一轮换阶段了(在想 ↔ 在自动压缩上下文)。★provider 不报就永远是「在想」——
   * 只有 codex 在协议里明说了压缩(contextCompaction item),别的 CLI 不报,那就照旧。
   */
  onPhase?(phase: import('@shared/types').TurnPhase): void
  // Context-window usage (raw tokens): used = total context tokens consumed so far, window =
  // model's context window size. Fired when the running max usage increases.
  onUsage?(u: ContextUsage): void
  /** claude 自己报的订阅额度(stream-json 的 rate_limit_event)。 */
  onRateLimit?(info: import('@shared/usage/rateLimit').RateLimitInfo): void
  // 每轮 token 成本(input+output),用于用量汇总账本;仅在有 result 事件用量时触发(见 extractTurnTokens)。
  onTurnTokens?(t: { input: number; output: number }): void
  // A built-in Task sub-agent the main agent spawned. phase 'start' when the Task tool_use appears
  // (fields may be partial), 'update' to enrich once the full input is seen, 'done' on the tool_result.
  // `step` (with phase 'update') appends one of the sub-agent's OWN tool calls (attributed via the
  // stream's parent_tool_use_id) so the card shows its live internal activity.
  onSubagent?(ev: { id: string; phase: 'start' | 'update' | 'done'; subagentType?: string; description?: string; prompt?: string; result?: string; isError?: boolean; step?: string; background?: boolean }): void
  // The main agent's OWN tool call (Read/Bash/Edit/…), surfaced live as the "执行" block. phase 'start'
  // when the tool_use appears (title known), 'done' on its result (output/isError known, where the
  // provider streams tool output). `id` = the tool_use id, correlating start↔done.
  onToolActivity?(ev: { id: string; phase: 'start' | 'done'; name?: string; title?: string; output?: string; isError?: boolean }): void
  onDone(r: { elapsed: number }): void
  onError(err: Error): void
  onConfirm?(req: ConfirmReq): Promise<ConfirmDecision>
}

export interface AgentProvider {
  id: string
  displayName: string
  bin?: string   // the CLI bin this provider invokes (override or default), for display/resolution
  capabilities: AgentCapabilities
  detect(): Promise<boolean>
  listModels(env: NodeJS.ProcessEnv): Promise<Model[]>
  /** Query models live from the CLI (e.g. `--list-models`). Only present when capabilities.liveModels===true. */
  listModelsLive?(env: NodeJS.ProcessEnv): Promise<Model[]>
  run(task: AgentTask, cb: AgentCallbacks, env: NodeJS.ProcessEnv): AgentSession
  chat?(task: ChatTask, cb: ChatCallbacks, env: NodeJS.ProcessEnv): AgentSession
  /** 把权限档切到这个会话还活着的进程上(claude 的控制协议)。返回要告诉用户的话;没有活进程就是 null。 */
  setChatPermission?(cwd: string, nativeSessionId: string, mode: import('@shared/permissions').PermissionMode): Promise<string | null>
  /** 收掉这个会话上留着的聊天进程(后台任务一起停),等它退出。没有活进程就直接回。 */
  stopChat?(cwd: string, nativeSessionId: string): Promise<void>
}
