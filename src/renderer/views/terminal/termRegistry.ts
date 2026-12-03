// 打开着的 xterm 实例。终端面板要往指定的那一页里粘贴、或读它的输出,而实例长在 XtermView 里。
export interface TermHandle {
  /** shell 此刻在等输入并支持整段粘贴(zsh / bash 执行命令期间会关掉它)。 */
  bracketed(): boolean
  /** 全屏程序(vim / less)占着屏幕。 */
  fullscreen(): boolean
  paste(text: string): void
  focus(): void
  selection(): string
  /** 上一条命令和它的输出;没有记录时是缓冲区末尾。 */
  recent(): string
}

const handles = new Map<string, TermHandle>()
export function registerTerm(id: string, h: TermHandle): () => void {
  handles.set(id, h)
  return () => { if (handles.get(id) === h) handles.delete(id) }
}
export const termHandle = (id: string): TermHandle | undefined => handles.get(id)
