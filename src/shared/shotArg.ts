/** 截图浮层 / 权限拖拽卡片的渲染进程启动参数:preload 看到它就只暴露 `forgeShot`,不暴露 `window.forge`。
 *  单独一个小文件:preload 只引这一行。 */
export const SHOT_ARG = '--forge-shot'

export type ShotRect = { x: number; y: number; w: number; h: number }
/** 一块屏幕的截图浮层拿到的东西。坐标都是**这块屏幕内**的逻辑点(DIP)。 */
export type ShotInit = {
  /** 整块屏幕定格下来的 PNG(物理像素) */
  image: Uint8Array
  width: number
  height: number
  /** 屏幕上的窗口,从前到后(鼠标停上去自动框住它) */
  windows: (ShotRect & { name: string })[]
}
export type ShotResult = { action: 'send' | 'copy' | 'cancel'; png?: Uint8Array }

export type PermKind = 'screen' | 'ax'
export type PermCardState = { kind: PermKind; granted: boolean; icon: string }
