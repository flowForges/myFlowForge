import { useEffect, useState } from 'react'
import { CHAT_LINE_HEIGHT_DEFAULT } from '@shared/chatTypography'
import type { Appearance, Terminal } from '@shared/types'
import { windowEffect } from '@shared/vibrancy'
import { FontPicker } from './FontPicker'
import { SkinsPane } from './SkinsPane'
import { useWallpaperPalette } from '../theme/wallpaperSample'
import { paletteSwatches } from '../theme/wallpaperPalette'

// 「外观」页只留与背景图无关的外观设置:主题、强调色、界面(窗口透明度/磨砂度/密度)、字体、终端字体。
// 内置壁纸库与所有背景图控件已拆到独立的「壁纸背景」页(BackgroundPane),两者操作同一套背景状态、放一起更顺。

interface AppearancePaneProps {
  appearance: Appearance
  onChange: (partial: Partial<Appearance>) => void
  terminal: Terminal
  onTerminalChange: (partial: Partial<Terminal>) => void
}

const CHECK = (
  <svg className="check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
    <polyline points="20 6 9 17 4 12" />
  </svg>
)

const THEMES: { key: Appearance['theme']; label: string }[] = [
  { key: 'dark', label: '深色' },
  { key: 'light', label: '浅色' },
  { key: 'paper', label: '米白' },
  { key: 'mist', label: '雾蓝' },
  { key: 'mint', label: '薄荷' },
  { key: 'blush', label: '藕粉' },
  { key: 'auto', label: '跟随系统' },
  { key: 'midnight', label: '午夜蓝' },
  { key: 'sepia', label: '暖褐' },
  { key: 'forest', label: '森林绿' }
]

// Ordered roughly around the hue wheel so the swatch row reads as a spectrum.
const ACCENTS: { key: Appearance['accent']; label: string; color: string }[] = [
  { key: 'blue', label: '电光蓝', color: 'oklch(72% .15 235)' },
  { key: 'indigo', label: '靛蓝', color: 'oklch(68% .16 278)' },
  { key: 'violet', label: '紫罗兰', color: 'oklch(72% .16 300)' },
  { key: 'magenta', label: '品红', color: 'oklch(72% .19 340)' },
  { key: 'rose', label: '玫红', color: 'oklch(70% .17 12)' },
  { key: 'orange', label: '橙', color: 'oklch(74% .16 55)' },
  { key: 'amber', label: '琥珀', color: 'oklch(80% .14 75)' },
  { key: 'lime', label: '青柠', color: 'oklch(82% .17 128)' },
  { key: 'emerald', label: '翡翠绿', color: 'oklch(74% .15 160)' },
  { key: 'teal', label: '蓝绿', color: 'oklch(76% .12 190)' },
  { key: 'cyan', label: '青蓝', color: 'oklch(76% .12 205)' },
  { key: 'graphite', label: '石墨灰', color: 'oklch(78% .02 250)' },
]
const ACK = (
  <svg className="ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
)

// 正文基础字重滑块的范围与建议值。步进 25,建议 450(原「适中」)。
const WEIGHT_MIN = 300
const WEIGHT_MAX = 600
const WEIGHT_STEP = 25
const WEIGHT_SUGGESTED = 450
// 会话区行距建议值(偏舒展,接近 codex 观感)。
const CHAT_LH_SUGGESTED = CHAT_LINE_HEIGHT_DEFAULT

const SIDEBAR_STYLES: { key: 'tile' | 'bar' | 'tree'; label: string }[] = [
  { key: 'tile', label: '彩色方块' },
  { key: 'bar', label: '彩色竖条' },
  { key: 'tree', label: '紧凑树' },
]

export function AppearancePane({ appearance, onChange, terminal, onTerminalChange }: AppearancePaneProps) {
  const opacity = appearance.windowOpacity ?? 1
  const skinActive = !!appearance.activeSkin   // 套了皮肤 → 基础主题(明暗/配色)被接管,下面那段变灰提示
  const autoWp = !!appearance.autoWallpaperTheme // 跟随壁纸配色 → 明暗 + 中性色 + 强调色全被接管(比皮肤更强)
  const themeTakenOver = skinActive || autoWp
  const customAccent = appearance.accentCustom ?? ''
  // 壁纸模式下,只有「不跟随壁纸」时下面那些预设/自定义色才算被选中(否则选中的是第一颗「跟随壁纸」)。
  const accentPicked = !autoWp || appearance.wallpaperAccentAuto === false
  // 「跟随壁纸」那颗色块直接显示壁纸当下算出来的强调色,好让用户点之前就看得见自动会给什么。
  // always:true —— 开关关着时也取样,否则刚打开开关的那一瞬色块是空的。取不到(灰度壁纸/没设壁纸)时
  // 下面回落成一小段灰渐变,与「此时自动也给不出颜色」的事实一致。
  const wpPalette = useWallpaperPalette(appearance, { always: true })
  const wallpaperAccentColor = wpPalette && wpPalette.hueAccent != null ? paletteSwatches(wpPalette)[2] : null
  const blur = appearance.blurAmount ?? 0
  // 磨砂度改动是否真需要重启:应用内面板毛玻璃是实时 CSS,不需要;只有「桌面背景磨砂(原生 vibrancy)」需要,
  // 而它是建窗时定死的。所以只在当前磨砂级别落到与「启动时窗口实际用的级别」不同的 vibrancy 档位时,才提示重启
  // ——同档位内拖动、或压根没改,都不提示,避免那颗一直挂着的「没用的重启按钮」。
  const [baselineBlur, setBaselineBlur] = useState<number | null>(null)
  useEffect(() => { window.forge?.appVibrancyBaseline?.().then(setBaselineBlur).catch(() => {}) }, [])
  // 按【本机平台】的材质档位比较:macOS 三档 vibrancy,Windows 两档 mica/acrylic。用错平台的档位会在
  // 同一档内瞎提示重启(或该提示时不提示)。
  const uiPlatform = window.forge?.platform ?? 'darwin'
  const restartPending = baselineBlur != null && windowEffect(baselineBlur, uiPlatform) !== windowEffect(blur, uiPlatform)
  const appFont = appearance.fontFamily ?? ''
  const textWeight = appearance.textWeight ?? WEIGHT_SUGGESTED
  const chatLineHeight = appearance.chatLineHeight ?? CHAT_LH_SUGGESTED
  const chatLetterSpacing = appearance.chatLetterSpacing ?? 0
  return (
    <>
      {/* 主题皮肤画廊置于外观页最顶:一键成套预设(接管配色)。选「默认」时,下面的手动主题/强调色才是主控。 */}
      <SkinsPane appearance={appearance} onChange={onChange} />
      <div className={`set-group${themeTakenOver ? ' set-group-overridden' : ''}`}>
        <h4>基础主题</h4>
        {autoWp
          ? <p className="skins-sub" style={{ margin: '-4px 0 12px' }}>明暗与配色<b style={{ color: 'var(--fg-2)' }}>已被「跟随壁纸配色」接管</b> —— 深浅基调按壁纸亮度自动判定。关掉上方那个开关后,这里的手动挡才生效。</p>
          : skinActive
            ? <p className="skins-sub" style={{ margin: '-4px 0 12px' }}>明暗与配色<b style={{ color: 'var(--fg-2)' }}>已被主题皮肤接管</b> —— 点上方「恢复默认外观」清掉皮肤后,这里的手动挡才生效(自定义强调色仍可随时覆盖皮肤)。</p>
            : <p className="skins-sub" style={{ margin: '-4px 0 12px' }}>没套皮肤(或想在皮肤之外微调)时,这里是手动挡:明暗基调 + 强调色。</p>}
        <div className="theme-cards" id="themeCards">
          {THEMES.map(({ key, label }) => (
            <button
              key={key}
              className={`theme-card ${key}${appearance.theme === key ? ' on' : ''}`}
              data-theme-set={key}
              onClick={() => onChange({ theme: key })}
            >
              <div className="swatch"><span className="a" /><span className="b" /></div>
              <div className="tc-foot">{label}{CHECK}</div>
            </button>
          ))}
        </div>
      </div>
      <div className="set-group">
        <h4>强调色</h4>
        {autoWp && <p className="skins-sub" style={{ margin: '-4px 0 12px' }}>第一颗是<b style={{ color: 'var(--fg-2)' }}>跟随壁纸</b>(取壁纸里最鲜艳的那抹点缀色)。挑别的颜色也行 —— 明暗与底色仍跟着壁纸走,只有强调色听你的;想回自动就点回第一颗。</p>}
        <div className="accent-row">
          {/* 「跟随壁纸」= 强调色行里的第一颗,与 12 个预设、自定义色平起平坐(而不是另开一个开关):
              选它 = 全自动,选别的 = 底色仍跟壁纸、强调色手动。色块直接显示壁纸当下算出来的那个颜色,
              所以点之前就看得见「自动」会给什么。只有开了「跟随壁纸配色」才出现这一颗。 */}
          {autoWp && (
            <button
              className={`accent-sw${appearance.wallpaperAccentAuto !== false ? ' on' : ''}`}
              title="跟随壁纸(自动取色)"
              aria-label="强调色跟随壁纸"
              onClick={() => onChange({ wallpaperAccentAuto: true })}
            >
              <i style={{ background: wallpaperAccentColor ?? 'linear-gradient(135deg, var(--muted), var(--faint))' }} />{ACK}
            </button>
          )}
          {ACCENTS.map(({ key, label, color }) => (
            <button
              key={key}
              className={`accent-sw${accentPicked && appearance.accent === key ? ' on' : ''}`}
              title={label}
              onClick={() => onChange(autoWp ? { accent: key, wallpaperAccentAuto: false } : { accent: key })}
            >
              <i style={{ background: color }} />{ACK}
            </button>
          ))}
          {/* 自定义强调色:一颗打开系统色卡(原生 <input type=color>)的色板,选中即写 accent='custom'+accentCustom。
              未选时显示彩虹环示意「自选」,选中后显示所选色。 */}
          <label className={`accent-sw accent-sw-custom${accentPicked && appearance.accent === 'custom' ? ' on' : ''}`} title="自定义(用色卡自选)">
            <i style={appearance.accent === 'custom' && customAccent
              ? { background: customAccent }
              : { background: 'conic-gradient(from 90deg, #f43f5e, #f59e0b, #84cc16, #06b6d4, #6366f1, #d946ef, #f43f5e)' }} />
            {ACK}
            <input
              type="color"
              className="accent-color-input"
              aria-label="自定义强调色"
              value={/^#[0-9a-fA-F]{6}$/.test(customAccent) ? customAccent : '#3b82f6'}
              onChange={e => onChange(autoWp
                ? { accent: 'custom', accentCustom: e.target.value, wallpaperAccentAuto: false }
                : { accent: 'custom', accentCustom: e.target.value })}
            />
          </label>
        </div>
      </div>
      <div className="set-group">
        <h4>界面</h4>
        <div className="set-row">
          <div className="info">
            <div className="t">窗口透明度</div>
            <div className="d">整窗透明,透出桌面与背后的窗口 · 实时生效,无需重启。100% = 完全不透明</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
            <input
              type="range"
              aria-label="窗口透明度"
              min={0.3}
              max={1}
              step={0.02}
              value={opacity}
              onChange={e => onChange({ windowOpacity: Number(e.target.value) })}
              style={{ flex: '1 1 auto', maxWidth: '160px' }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
              {Math.round(opacity * 100)}%
            </span>
          </div>
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">磨砂度</div>
            <div className="d">毛玻璃质感 · 透出并模糊桌面与背后内容。0 = 关闭。应用内面板即时生效;桌面背景磨砂(原生毛玻璃)需重启生效</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
            <input
              type="range"
              aria-label="磨砂度"
              min={0}
              max={1}
              step={0.05}
              value={blur}
              onChange={e => onChange({ blurAmount: Number(e.target.value) })}
              style={{ flex: '1 1 auto', maxWidth: '160px' }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
              {Math.round(blur * 100)}%
            </span>
          </div>
        </div>
        {restartPending && (
          <div className="set-row">
            <div className="info">
              <div className="d" style={{ color: 'var(--muted)' }}>桌面背景磨砂已改变,需重启才能应用到窗口</div>
            </div>
            <button className="wf-pick" onClick={() => window.forge.appRelaunch()}>立即重启生效</button>
          </div>
        )}
        <div className="set-row">
          <div className="info">
            <div className="t">紧凑密度</div>
            <div className="d">减小列表与卡片间距,单屏显示更多信息</div>
          </div>
          <button
            className={`toggle${appearance.density === 'compact' ? ' on' : ''}`}
            aria-label="紧凑密度"
            onClick={() => onChange({ density: appearance.density === 'compact' ? 'comfortable' : 'compact' })}
          />
        </div>
      </div>
      <div className="set-group">
        <h4>侧栏样式</h4>
        <div className="sbs-cards" role="radiogroup" aria-label="侧栏样式">
          {SIDEBAR_STYLES.map(({ key, label }) => {
            const on = (appearance.sidebarStyle ?? 'tile') === key
            return (
              <button key={key} role="radio" aria-checked={on} className={`sbs-card ${key}${on ? ' on' : ''}`} onClick={() => onChange({ sidebarStyle: key })}>
                {/* 缩略图:三行工作区 + 两行会话,只用色块画,跟着主题配色 */}
                <span className="sbs-mini" aria-hidden="true">
                  {[25, 185, 265].map((h, i) => (
                    <span key={h} className="sbs-row" style={{ ['--ws-h' as string]: h }}>
                      <i className="m-chev" /><i className="m-mark" /><i className="m-line" style={{ width: `${[58, 44, 52][i]}%` }} />
                      {i === 0 && <span className="sbs-sub"><i className="m-ico" /><i className="m-line" style={{ width: '62%' }} /></span>}
                      {i === 0 && <span className="sbs-sub"><i className="m-ico" /><i className="m-line" style={{ width: '48%' }} /></span>}
                    </span>
                  ))}
                </span>
                <span className="tc-foot">{label}{CHECK}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="set-group">
        <h4>字体</h4>
        <div className="set-row">
          <div className="info">
            <div className="t">应用字体</div>
            <div className="d">从本机已装字体中选择,或按需下载免费字体(不占安装包)。留空 = 跟随系统字体</div>
          </div>
          <FontPicker value={appFont} onChange={family => onChange({ fontFamily: family })} />
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">文本字重</div>
            <div className="d">正文基础字重 · 数值越大越实、越清晰,只作用于正文,不会加粗标题等本就较重的文本 · 建议 {WEIGHT_SUGGESTED}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
            <input
              type="range"
              aria-label="文本字重"
              min={WEIGHT_MIN}
              max={WEIGHT_MAX}
              step={WEIGHT_STEP}
              value={textWeight}
              onChange={e => onChange({ textWeight: Number(e.target.value) })}
              style={{ flex: '1 1 auto', maxWidth: '160px' }}
            />
            <button
              type="button"
              className="wf-pick"
              title={`恢复建议字重 ${WEIGHT_SUGGESTED}`}
              onClick={() => onChange({ textWeight: WEIGHT_SUGGESTED })}
              style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', minWidth: '46px', textAlign: 'center', opacity: textWeight === WEIGHT_SUGGESTED ? 0.6 : 1 }}
            >
              {textWeight}
            </button>
          </div>
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">应用字号</div>
            <div className="d">整个应用界面的字体大小(px),不含会话区与终端 · 可精确到 0.5,如 11、11.5、12</div>
          </div>
          <input
            className="sel"
            type="number"
            aria-label="应用字号"
            value={appearance.fontSize ?? 14}
            step={0.5}
            min={9}
            max={24}
            onChange={e => onChange({ fontSize: Number(e.target.value) })}
          />
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">会话区字号</div>
            <div className="d">会话消息(输入与输出)的字体大小(px),独立于应用字号</div>
          </div>
          <input
            className="sel"
            type="number"
            aria-label="会话区字号"
            value={appearance.chatFontSize ?? 14}
            step={0.5}
            min={9}
            max={24}
            onChange={e => onChange({ chatFontSize: Number(e.target.value) })}
          />
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">会话区行距</div>
            <div className="d">会话消息的行间距(倍数)· 越大越透气、越舒展。建议 {CHAT_LH_SUGGESTED}(接近 codex 的观感)</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
            <input
              type="range"
              aria-label="会话区行距"
              min={1.3}
              max={2.2}
              step={0.05}
              value={chatLineHeight}
              onChange={e => onChange({ chatLineHeight: Number(e.target.value) })}
              style={{ flex: '1 1 auto', maxWidth: '160px' }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '38px', textAlign: 'right' }}>
              {chatLineHeight.toFixed(2)}
            </span>
          </div>
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">会话区字间距</div>
            <div className="d">会话消息字符的横向间距(em)· 0 = 默认。轻微加一点可让西文更透气,中文一般保持 0</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: '180px', justifyContent: 'flex-end' }}>
            <input
              type="range"
              aria-label="会话区字间距"
              min={-0.02}
              max={0.08}
              step={0.005}
              value={chatLetterSpacing}
              onChange={e => onChange({ chatLetterSpacing: Number(e.target.value) })}
              style={{ flex: '1 1 auto', maxWidth: '160px' }}
            />
            <span style={{ fontVariantNumeric: 'tabular-nums', fontSize: '12px', color: 'var(--muted)', width: '46px', textAlign: 'right' }}>
              {chatLetterSpacing.toFixed(3)}em
            </span>
          </div>
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">内嵌 HTML 可视化</div>
            <div className="d">
              开启后会提示 AI 在对比矩阵、流程结构、信息卡片这类场景内嵌 HTML 片段,让回复更紧凑好读;
              片段配色会自动映射到当前主题皮肤与壁纸配色,表格与代码块照常可排序 / 复制 / 折叠。
              <br />
              <b>代价:更费 token。</b>每轮会多注入约 1 千 token 的格式指令,被 HTML 化的那部分输出约为
              纯 Markdown 的 3–6 倍。
              <br />
              <b>效果不保证。</b>这只是给模型的建议 —— 各家 CLI 配合度差别很大(Claude 最积极,部分模型
              基本不理会),可能开了也没任何变化。片段里不被支持的写法(脚本、外链图片、定位、阴影)会被
              丢弃,复杂排版的呈现可能和模型设想的不完全一致。
            </div>
          </div>
          <button
            className={`toggle${appearance.chatInlineHtml ? ' on' : ''}`}
            aria-label="内嵌 HTML 可视化"
            onClick={() => onChange({ chatInlineHtml: !appearance.chatInlineHtml })}
          />
        </div>
      </div>
      <div className="set-group">
        <h4>终端字体</h4>
        <div className="set-row">
          <div className="info">
            <div className="t">字体族</div>
            <div className="d">终端专用,须等宽字体;可选本机字体或下载免费等宽字体。独立于应用字体</div>
          </div>
          <FontPicker mono value={terminal.fontFamily} onChange={family => onTerminalChange({ fontFamily: family })} />
        </div>
        <div className="set-row">
          <div className="info">
            <div className="t">字号</div>
            <div className="d">终端字体大小(px)</div>
          </div>
          <input
            className="sel"
            type="number"
            value={terminal.fontSize}
            step={0.5}
            min={8}
            max={32}
            onChange={e => onTerminalChange({ fontSize: Number(e.target.value) })}
          />
        </div>
      </div>
    </>
  )
}
