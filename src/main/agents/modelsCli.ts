import { execa } from 'execa'
import type { Model } from './types'

/**
 * Why a live model list came back empty. Thrown by providers' listModelsLive so 「刷新模型」 can say
 * what actually happened instead of a bare 「刷新失败(空结果)」 (it used to swallow the CLI's own
 * explanation — e.g. qoder's "Not logged in. Run `qodercli login`").
 */
export type ModelsFailKind = 'auth' | 'timeout' | 'missing' | 'empty' | 'other'
export class ModelsUnavailableError extends Error {
  constructor(public kind: ModelsFailKind, public detail = '') { super(detail || kind) }
}

export const MODELS_CLI_TIMEOUT_MS = 20_000
const AUTH = /not logged in|log ?in|sign ?in|authenticat|unauthori[sz]ed|api[- ]?key|auth token/i

/** First meaningful line of the CLI's output, trimmed for display. */
function firstLine(out: string): string {
  const line = out.split(/\r?\n/).map(l => l.trim()).find(l => l.length > 0) ?? ''
  return line.length > 140 ? line.slice(0, 140) + '…' : line
}

export function classifyModelsOutput(out: string): ModelsUnavailableError {
  const text = out.trim()
  if (!text) return new ModelsUnavailableError('empty')
  if (AUTH.test(text)) return new ModelsUnavailableError('auth', firstLine(text))
  return new ModelsUnavailableError('other', firstLine(text))
}

interface RunResult { stdout?: unknown; stderr?: unknown; timedOut?: boolean; code?: string; failed?: boolean; message?: string }
export type ModelsRunner = (bin: string, args: string[], opts: { env: NodeJS.ProcessEnv; reject: false; timeout: number; stdin: 'ignore' }) => Promise<RunResult>

/**
 * Run a `… models` style command and parse it. Returns the models, or throws ModelsUnavailableError
 * with the reason (not logged in / timed out / CLI missing / its own first output line).
 * `parse` gets stdout; `parseAll` (when given) gets stdout+stderr — some CLIs print the list on stderr.
 */
export async function listModelsFromCli(
  bin: string, args: string[], env: NodeJS.ProcessEnv,
  parse: (out: string) => Model[],
  opts: { timeoutMs?: number; run?: ModelsRunner; combined?: boolean } = {},
): Promise<Model[]> {
  const run = opts.run ?? (execa as unknown as ModelsRunner)
  const res = await run(bin, args, { env, reject: false, timeout: opts.timeoutMs ?? MODELS_CLI_TIMEOUT_MS, stdin: 'ignore' })
  if (res.timedOut) throw new ModelsUnavailableError('timeout')
  if (res.code === 'ENOENT' || /ENOENT/.test(res.message ?? '')) throw new ModelsUnavailableError('missing')
  const stdout = String(res.stdout ?? '')
  const all = `${stdout}\n${String(res.stderr ?? '')}`
  const models = parse(opts.combined ? all : stdout)
  if (models.length) return models
  throw classifyModelsOutput(all)
}

/** User-facing sentence for a failed refresh. `authCmd` is the provider's login command, if known. */
export function describeModelsFailure(e: unknown, authCmd?: string): string {
  if (e instanceof ModelsUnavailableError) {
    switch (e.kind) {
      case 'auth': return authCmd ? `未登录,先在终端运行 ${authCmd}` : `未登录:${e.detail}`
      case 'timeout': return `${MODELS_CLI_TIMEOUT_MS / 1000} 秒没有响应,检查网络或代理`
      case 'missing': return '找不到这个 CLI,确认已安装或检查 bin 路径'
      case 'empty': return '没有返回模型列表'
      default: return e.detail || '没有返回模型列表'
    }
  }
  const msg = e instanceof Error ? e.message : String(e)
  return msg ? msg.slice(0, 140) : '没有返回模型列表'
}
