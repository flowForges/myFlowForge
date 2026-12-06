import { useCallback, useEffect, useState } from 'react'
import type { Appearance } from '@shared/types'
import { ROTATE_LABEL, type RotateEvery } from '@shared/wallpaperRotate'

/**
 * 自动换壁纸的设置。实际换图的是 theme/useWallpaperRotate(每分钟看一眼到点没)。
 *
 * ★只在**已经缓存到本机**的壁纸里轮换 —— 这一段把池子里有多少张明明白白写出来,
 *  不然用户开了开关却不换,会以为坏了。
 * ★主题色跟不跟着换:不另给开关,跟随上面那个「跟随壁纸配色」。
 */
const EVERIES: RotateEvery[] = ['5m', '30m', '1h', '1d', 'launch']

export function RotateGroup({ appearance, onChange }: { appearance: Appearance; onChange: (p: Partial<Appearance>) => void }) {
  const every = (appearance.bgRotate ?? 'off') as RotateEvery
  const on = every !== 'off'
  const source = appearance.bgRotateSource ?? 'builtin'
  const folder = appearance.bgRotateFolder ?? ''
  const skip = appearance.bgRotateSkip ?? []
  const [pool, setPool] = useState<{ id: string; name: string; url: string }[] | null>(null)
  const [folderCount, setFolderCount] = useState<number | null>(null)

  const reload = useCallback(() => {
    void window.forge?.wallpaperPoolList?.().then(r => setPool(Array.isArray(r) ? r : [])).catch(() => setPool([]))
  }, [])
  // ★当前这张壁纸一变就重数一次 —— 刚在壁纸库里点了一张,这里要立刻 +1。
  //  原来只在开关打开那一下拉一次,于是「选了壁纸但没缓存上,重进又有了」(用户报的)。
  useEffect(() => { if (on) reload() }, [on, reload, appearance.bgWallpaperId])
  useEffect(() => {
    if (source !== 'folder' || !folder) { setFolderCount(null); return }
    void window.forge?.wallpaperFolderCount?.(folder).then(r => setFolderCount(r?.count ?? 0)).catch(() => setFolderCount(0))
  }, [source, folder])

  const pickFolder = async () => {
    const dir = await window.forge?.pickDirectory?.()
    if (dir) onChange({ bgRotateFolder: dir, bgRotateSource: 'folder' })
  }
  // 「立刻换一张」= 把上次换的时间清零,下一次心跳(最多 1 分钟)就会换
  const rotateNow = () => onChange({ bgRotateAt: 0 })
  const skipCurrent = () => {
    const id = appearance.bgWallpaperId ?? ''
    if (!id || skip.includes(id)) return
    onChange({ bgRotateSkip: [...skip, id], bgRotateAt: 0 })
  }
  const clearPool = () => { void window.forge?.wallpaperPoolClear?.().then(() => setPool([])) }

  const count = source === 'folder' ? folderCount : pool?.length ?? null
  const currentName = pool?.find(p => p.id === (appearance.bgWallpaperId ?? ''))?.name

  return (
    <div className="set-group">
      <h4>自动切换</h4>
      <div className="set-row">
        <div className="info">
          <div className="t">自动换壁纸</div>
          <div className="d">每隔一段时间随机换一张。主题色跟不跟着变，看上面的「跟随壁纸配色」</div>
        </div>
        <div className="seg">
          <button className={`wf-pick${!on ? ' on' : ''}`} data-every="off" onClick={() => onChange({ bgRotate: 'off' })}>关闭</button>
          {EVERIES.map(e => (
            <button key={e} className={`wf-pick${every === e ? ' on' : ''}`} data-every={e}
              onClick={() => onChange({ bgRotate: e, bgRotateAt: 0 })}>{ROTATE_LABEL[e]}</button>
          ))}
        </div>
      </div>
      {on && (
        <>
          <div className="set-row">
            <div className="info">
              <div className="t">从哪里取</div>
              <div className="d">
                {source === 'folder'
                  ? (folder ? `${folder}${folderCount !== null ? ` · ${folderCount} 张` : ''}` : '还没选文件夹')
                  : `在壁纸库里点过的那些都会缓存到本机，自动切换只在这些里面换${count !== null ? ` · 已缓存 ${count} 张` : ''}`}
              </div>
            </div>
            <div className="seg">
              <button className={`wf-pick${source !== 'folder' ? ' on' : ''}`} data-src="cached" onClick={() => onChange({ bgRotateSource: 'builtin' })}>已缓存的壁纸</button>
              <button className={`wf-pick${source === 'folder' ? ' on' : ''}`} data-src="folder" onClick={() => void pickFolder()}>{folder ? '换个文件夹' : '本地文件夹'}</button>
            </div>
          </div>
          <div className="set-row">
            <div className="info">
              <div className="t">当前这张</div>
              <div className="d">{currentName ? currentName : (appearance.bgWallpaperId || '自己上传的图')}{skip.length ? ` · 已排除 ${skip.length} 张` : ''}</div>
            </div>
            <div className="seg">
              <button className="wf-pick" data-act="now" onClick={rotateNow}>立刻换一张</button>
              <button className="wf-pick" data-act="skip" onClick={skipCurrent} disabled={!appearance.bgWallpaperId}>不换这张</button>
              {skip.length > 0 && <button className="wf-pick" data-act="unskip" onClick={() => onChange({ bgRotateSkip: [] })}>恢复排除</button>}
            </div>
          </div>
          {source !== 'folder' && (
            <div className="set-row">
              <div className="info">
                <div className="t">已缓存 {pool?.length ?? 0} 张</div>
                <div className="d">在壁纸库里点一张就会缓存到本机，之后再用它不走网络</div>
              </div>
              <div className="seg">
                <button className="wf-pick" data-act="reload" onClick={reload}>刷新</button>
                <button className="wf-pick" data-act="clear" onClick={clearPool} disabled={!pool?.length}>清空缓存</button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
