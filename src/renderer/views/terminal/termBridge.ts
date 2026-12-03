import { createContext, useContext } from 'react'

export type SendResult = 'filled' | 'copied'
/** 把一段命令填进终端(不执行)。没有 Provider(宠物窗、单独渲染的组件)= 不显示按钮。 */
export const SendToTerminalCtx = createContext<((text: string) => Promise<SendResult>) | null>(null)
export const useSendToTerminal = () => useContext(SendToTerminalCtx)
