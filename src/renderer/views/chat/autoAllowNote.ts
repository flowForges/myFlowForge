import type { ChatMessage } from '@shared/types'

/**
 * 老版本(≤1.2.14)每次「完全访问」自动放行都往对话里插一条「系统」消息:
 *   🛡 已按当前权限档「完全访问」自动放行:ssh · 会在另一台机器上执行命令
 * 现在它记在那次调用的工具卡上(🛡),这些旧行只是噪音 —— 渲染时跳过,磁盘上不动。
 */
export function isAutoAllowNote(m: Pick<ChatMessage, 'who' | 'model' | 'text'>): boolean {
  return m.who === 'ai' && m.model === '系统' && /^🛡 (已按当前权限档|只读操作，已按当前权限档)/.test(m.text ?? '')
}
