import { useState } from 'react'
import type { Appearance } from '@shared/types'
import { DEFAULT_BG_POSITION } from '@shared/wallpaper'
import { WallpaperGallery } from './WallpaperGallery'
import { OnlineWallpaperGallery } from './OnlineWallpaperGallery'
import { RotateGroup } from './WallpaperRotateGroup'
import { bgBlurPx } from '../theme/applyTheme'

// 「壁纸背景」设置页。把内置壁纸库和所有"背景图"相关控件从「外观」页拆出来单独成页 —— 选内置壁纸、
// 上传自己的图、背景范围/可见度、首页背景,它们操作的是同一套 bgImage/bgScope/bgOpacity 状态,放在一起
// 才不至于"选图在一处、调可见度在另一处"。
// (窗口透明度/磨砂度属于窗口合成、不是背景图,留在「外观」。)
//
// ★ 顺序:配置在上、壁纸库在下。壁纸库是**无上限增长**的(已经 251 张),放在页首就意味着后面所有控件都
// 得翻过整个图库才够得着 —— 用户实测「底部的设置划不到」。把行数固定的那几块放前面、把会长大的那块放
// 页尾,页面无论收录多少张壁纸都不会再把设置项挤出可达范围。(没选折叠:壁纸库是本页的主体内容,默认
// 折起来等于每次进来都要先展开一次才能看图。)

const BG_SCOPES: { key: NonNullable<Appearance['bgScope']>; label: string }[] = [
  { key: 'app', label: '整个应用' },
  { key: 'chat', label: '仅会话区' },
]

interface BackgroundPaneProps {
  appearance: Appearance
  onChange: (partial: Partial<Appearance>) => void
}

// 纵向位置滑块:0=顶部对齐(保住画面上部/人物头部)…100=底部对齐。图按 cover 铺满后从这里决定纵向裁剪点。
function BgPositionRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="set-row">
      <div className="info">
        <div className="t">{label}</div>
        <div className="d">图片铺满窗口后要裁掉多出的部分 · 往「上」调可保住竖图顶部(人物头部)不被削掉 · 每张壁纸各自记忆</div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
        <span style={{ fontSize: '11px', color: 'var(--faint)' }}>上</span>
        <input
          type="range"
          aria-label={label}
          min={0}
          max={100}
          step={1}
          value={value}
          onChange={e => onChange(Number(e.target.value))}
          style={{ flex: '1 1 auto', maxWidth: '130px' }}
        />
        <span style={{ fontSize: '11px', color: 'var(--faint)' }}>下</span>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
          {value}%
        </span>
      </div>
    </div>
  )
}

export function BackgroundPane({ appearance, onChange }: BackgroundPaneProps) {
  const bgImage = appearance.bgImage ?? ''
  const bgScope = appearance.bgScope ?? 'off'
  const bgOpacity = appearance.bgOpacity ?? 0.35
  const bgBlur = appearance.bgBlur ?? 0
  // 壁纸纵向焦点:按图片 URL 记忆,换壁纸各调各的(见 schema.ts bgPositions)。空图时回退默认。
  const bgPositions = appearance.bgPositions ?? {}
  const setBgPos = (key: string, v: number) => onChange({ bgPositions: { ...bgPositions, [key]: v } })
  const [bgErr, setBgErr] = useState('')
  const pickBg = async () => {
    setBgErr('')
    const r = await window.forge.pickBgImage?.()
    if (!r) return
    if (r.error) { setBgErr(r.error); return }
    // First upload turns the feature on (default to whole-app); later uploads keep the current scope.
    // Uploading your own image de-selects any built-in wallpaper.
    if (r.url) onChange({ bgImage: r.url, bgScope: bgScope === 'off' ? 'app' : bgScope, bgWallpaperId: '' })
  }
  const applyWallpaper = (url: string, id: string) =>
    onChange({ bgImage: url, bgScope: bgScope === 'off' ? 'app' : bgScope, bgWallpaperId: id })
  const clearBg = () => onChange({ bgImage: '', bgScope: 'off', bgWallpaperId: '' })
  const [libTab, setLibTab] = useState<'builtin' | 'online'>('builtin')
  // 首页背景(独立于上面的应用/会话区背景)
  const homeBgImage = appearance.homeBgImage ?? ''
  const homeBgOn = appearance.homeBgOn ?? false
  const homeBgOpacity = appearance.homeBgOpacity ?? 0.35
  const [homeBgErr, setHomeBgErr] = useState('')
  const pickHomeBg = async () => {
    setHomeBgErr('')
    const r = await window.forge.pickBgImage?.()
    if (!r) return
    if (r.error) { setHomeBgErr(r.error); return }
    // First upload turns the home background on.
    if (r.url) onChange({ homeBgImage: r.url, homeBgOn: true })
  }
  return (
    <>
      <div className="set-group">
        <h4>背景图</h4>
        <div className="set-row">
          <div className="info">
            <div className="t">应用 / 会话区背景</div>
            <div className="d">
              上传一张图片作为背景 · 可铺满整个应用或仅会话区 · 拖动调节可见度。空 = 关闭
              {bgErr && <span style={{ color: 'var(--del)', marginLeft: 6 }}>{bgErr}</span>}
            </div>
          </div>
          <div className="seg">
            <button className="wf-pick" onClick={() => void pickBg()}>{bgImage ? '更换图片' : '上传图片'}</button>
            {bgImage && <button className="wf-pick" onClick={() => onChange({ bgImage: '', bgScope: 'off', bgWallpaperId: '' })}>清除</button>}
          </div>
        </div>
        {bgImage && (
          <>
            <div className="set-row">
              <div className="info">
                <div className="t">背景范围</div>
                <div className="d">整个应用:侧栏 / 首页 / 会话区都透出图片;仅会话区:只在对话区透出</div>
              </div>
              <div className="seg">
                {BG_SCOPES.map(({ key, label }) => (
                  <button key={key} className={`wf-pick${bgScope === key ? ' on' : ''}`} onClick={() => onChange({ bgScope: key })}>{label}</button>
                ))}
              </div>
            </div>
            <div className="set-row">
              <div className="info">
                <div className="t">背景可见度</div>
                <div className="d">图片越明显,正文对比越低 · 建议保持较低值以便阅读</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
                <input
                  type="range"
                  aria-label="背景可见度"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={bgOpacity}
                  onChange={e => onChange({ bgOpacity: Number(e.target.value) })}
                  style={{ flex: '1 1 auto', maxWidth: '160px' }}
                />
                <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
                  {Math.round(bgOpacity * 100)}%
                </span>
              </div>
            </div>
            {/* ★壁纸模糊。和「外观」页那个「磨砂度」不是一回事:那个是 macOS 原生 vibrancy,模糊的是
                【窗口背后的桌面】;这个是把【我们自己铺的这张壁纸】糊掉。
                字读不读得清取决于底下有没有高频细节 —— 糊掉之后颜色和构图都还在,但没有细节再和字形抢边缘。 */}
            <div className="set-row">
              <div className="info">
                <div className="t">壁纸模糊</div>
                <div className="d">糊掉图片细节,字就锐利了 · 只在窗口是焦点时生效,切走后自动恢复清晰</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
                <input
                  type="range"
                  aria-label="壁纸模糊"
                  min={0}
                  max={1}
                  step={0.05}
                  value={bgBlur}
                  onChange={e => onChange({ bgBlur: Number(e.target.value) })}
                  style={{ flex: '1 1 auto', maxWidth: '160px' }}
                />
                <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
                  {bgBlur > 0 ? `${Math.round(bgBlurPx(bgBlur))}px` : '关'}
                </span>
              </div>
            </div>
            <BgPositionRow label="纵向位置" value={bgPositions[bgImage] ?? DEFAULT_BG_POSITION} onChange={v => setBgPos(bgImage, v)} />
          </>
        )}
        <div className="set-row">
          <div className="info">
            <div className="t">首页背景图</div>
            <div className="d">
              为首页单独设置一张背景图 · 与上面的应用/会话区背景各自独立,可同可不同 · 在首页盖过「整个应用」背景
              {homeBgErr && <span style={{ color: 'var(--del)', marginLeft: 6 }}>{homeBgErr}</span>}
            </div>
          </div>
          <div className="seg">
            {homeBgImage && (
              <button
                className={`toggle${homeBgOn ? ' on' : ''}`}
                aria-label="启用首页背景"
                onClick={() => onChange({ homeBgOn: !homeBgOn })}
              />
            )}
            <button className="wf-pick" onClick={() => void pickHomeBg()}>{homeBgImage ? '更换图片' : '上传图片'}</button>
            {homeBgImage && <button className="wf-pick" onClick={() => onChange({ homeBgImage: '', homeBgOn: false })}>清除</button>}
          </div>
        </div>
        {homeBgImage && homeBgOn && (
          <div className="set-row">
            <div className="info">
              <div className="t">首页背景可见度</div>
              <div className="d">图片越明显,首页正文对比越低 · 建议保持较低值以便阅读</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
              <input
                type="range"
                aria-label="首页背景可见度"
                min={0.05}
                max={1}
                step={0.05}
                value={homeBgOpacity}
                onChange={e => onChange({ homeBgOpacity: Number(e.target.value) })}
                style={{ flex: '1 1 auto', maxWidth: '160px' }}
              />
              <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
                {Math.round(homeBgOpacity * 100)}%
              </span>
            </div>
          </div>
        )}
        {homeBgImage && homeBgOn && (
          <BgPositionRow label="首页背景纵向位置" value={bgPositions[homeBgImage] ?? DEFAULT_BG_POSITION} onChange={v => setBgPos(homeBgImage, v)} />
        )}
      </div>
      <RotateGroup appearance={appearance} onChange={onChange} />
      {/* 壁纸库:内置 / 在线两个来源,同一套操作(点一张 = 下载 + 设为背景;再点一下取消)。 */}
      <div className="set-group">
        <div className="wp-cats" style={{ marginBottom: 2 }}>
          {([['builtin', '内置壁纸'], ['online', '在线壁纸']] as const).map(([k, label]) => (
            <button key={k} className={`wp-cat${libTab === k ? ' on' : ''}`} data-lib={k} onClick={() => setLibTab(k)}>{label}</button>
          ))}
        </div>
        {libTab === 'online' && (
          <OnlineWallpaperGallery current={appearance.bgWallpaperId ?? ''} onApply={applyWallpaper} onClear={clearBg} />
        )}
      </div>
      {libTab === 'builtin' && (
        <WallpaperGallery current={appearance.bgWallpaperId ?? ''} onApply={applyWallpaper} onClear={clearBg} />
      )}
    </>
  )
}
