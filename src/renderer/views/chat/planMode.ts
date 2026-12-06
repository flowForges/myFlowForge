import type { ChatMessage } from '@shared/types'

/**
 * 计划模式的第二步。
 *
 * 「只读审阅」档里 agent 只读代码、给方案,不碰文件 —— 这是第一步,我们本来就有。
 * 缺的是第二步:方案看完想让它干,得自己去切权限档、再说一句「按这个执行」。
 * 所以 agent 写完方案(这一轮结束、最后一条是它的回答)时,在对话底下给一个按钮:
 * 点一下 = 切到「自动(工作区)」+ 发一句「按上面的方案执行」。
 *
 * ★只在「只读审阅」档出现。别的档里本来就能动手,这个按钮没有意义。
 * ★只读导入的会话、归档的工作区不给(那里发不出消息)。
 */
export const PLAN_RUN_TEXT = '按上面的方案执行。'

export interface PlanRunCtx {
  permissionMode: string
  /** 这一轮还在跑(或排着队)—— 方案还没写完,先别问要不要执行。 */
  busy: boolean
  lastMessage: Pick<ChatMessage, 'who' | 'ext' | 'text'> | undefined
  /** 最后那条还在流式输出。 */
  streaming: boolean
  archived: boolean
  readOnlySession: boolean
}

export function shouldOfferPlanRun(c: PlanRunCtx): boolean {
  if (c.permissionMode !== 'readonly') return false
  if (c.busy || c.streaming || c.archived || c.readOnlySession) return false
  const m = c.lastMessage
  // ext = 从官方 App 补齐回来的记录,不是这一轮的产物
  return !!m && m.who === 'ai' && !m.ext && m.text.trim().length > 0
}
