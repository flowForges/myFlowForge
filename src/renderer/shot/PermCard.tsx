import { useEffect, useState } from 'react'
import type { PermCardState } from '@shared/shotArg'

export type PermApi = {
  onPermState(cb: (s: PermCardState) => void): () => void
  permDrag(): void
  permRelaunch(): Promise<unknown>
  permClose(): Promise<unknown>
}

/** 贴在系统设置窗口下面的小卡片:按住 App 图标拖进上面的权限列表;开好之后变成「重新打开」。 */
export function PermCard({ api }: { api: PermApi }) {
  const [s, setS] = useState<PermCardState | null>(null)
  useEffect(() => api.onPermState(setS), [api])
  return (
    <div className={`perm-card ${s?.granted ? 'ok' : ''}`}>
      <div
        className="perm-app"
        draggable={!s?.granted}
        onDragStart={(e) => { e.preventDefault(); api.permDrag() }}
      >
        {s?.icon ? <img src={s.icon} alt="" draggable={false} /> : <span>mF</span>}
      </div>
      {s?.granted ? (
        <>
          <b>已开启</b>
          <button className="perm-go" onClick={() => void api.permRelaunch()}>重新打开</button>
        </>
      ) : (
        <>
          <span className="perm-arrow">↑</span>
          <b>拖到上面的列表里</b>
        </>
      )}
      <button className="perm-x" title="关闭" onClick={() => void api.permClose()}>✕</button>
    </div>
  )
}
