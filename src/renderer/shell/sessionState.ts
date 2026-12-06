/**
 * 一条会话此刻的「要你看一眼」状态。优先级和工作区徽章一致:待输入 > 待确认 > 运行中。
 * 纯函数,侧栏(按工作区 / 最近)共用。
 */
export type SessionState = 'input' | 'confirm' | 'run'

export const SESSION_STATE_LABEL: Record<SessionState, string> = {
  input: '等你输入',
  confirm: '等你确认',
  run: '正在运行',
}

export function sessionState(
  id: string,
  running?: ReadonlySet<string>,
  confirm?: ReadonlySet<string>,
  input?: ReadonlySet<string>,
): SessionState | null {
  if (input?.has(id)) return 'input'
  if (confirm?.has(id)) return 'confirm'
  if (running?.has(id)) return 'run'
  return null
}
