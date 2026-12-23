// 浅色基础主题的色调变体。applyTheme 仍打 data-theme="light"(散在各处的浅色规则全部照常生效),
// 另打 data-tone=id,tokens.css 的 [data-theme="light"][data-tone=id] 只换中性色。
export const LIGHT_TONES = ['paper', 'mist', 'mint', 'blush'] as const
export type LightTone = (typeof LIGHT_TONES)[number]
export const isLightTone = (t: string): t is LightTone => (LIGHT_TONES as readonly string[]).includes(t)

// 主题皮肤注册表(纯元数据)。颜色/motif 活在 src/renderer/theme/skins.css 的 :root[data-skin=id] 块里;
// 这里只提供设置画廊 UI 要用的展示信息 + 一份「已知皮肤 id」清单供 applyTheme 防御未知值。
// 加一套皮肤 = 这里加一条 + skins.css 加对应两块(palette + motif)。两边 id 必须一致(skins.test.ts 守 id 唯一)。

export interface SkinMeta {
  id: string
  name: string            // 中文名(熔炉)
  en: string              // 拉丁副名(Forge)
  tag: string             // 一句话标签(本命 · on-brand)
  vibe: string            // 一句话气质描述
  base: 'dark' | 'light'  // 底色基调(决定缩略图明暗 + 文档归类)
  swatches: [string, string, string, string]  // 4 个基色 hex(bg / panel / accent / accent2),画廊色卡用
  pet?: string            // 未来:搭调的宠物 id(v2 接宠物切换;v1 仅登记不生效)
}

export const BUILTIN_SKINS: SkinMeta[] = [
  { id: 'forge',  name: '熔炉',   en: 'Forge',     tag: '本命 · on-brand', base: 'dark',
    vibe: '暗铁与熔金,主题从 FlowForge 自己的名字长出来', swatches: ['#14100c', '#2e281f', '#ff7a1a', '#ffce5c'] },
  { id: 'aurora', name: '极夜',   en: 'Aurora',    tag: '氛围 · 深色', base: 'dark',
    vibe: '极地长夜里流动的极光,冷静高级耐看', swatches: ['#0a0e1a', '#242a37', '#4fd6c4', '#a98bff'] },
  { id: 'ink',    name: '墨山水', en: 'Ink',       tag: '东方 · 浅色', base: 'light',
    vibe: '原创水墨,宣纸+远山+朱砂印,把东方做成格调而非喜庆', swatches: ['#f1ebdf', '#faf6ec', '#c0392b', '#2c2b27'] },
  { id: 'abyss',  name: '深海',   en: 'Abyss',     tag: '静谧 · 深色', base: 'dark',
    vibe: '生物荧光深海,极暗极静,护眼深夜档', swatches: ['#050d10', '#1e2d2f', '#22d3c5', '#7cffb2'] },
  { id: 'synth',  name: '合成波', en: 'Synthwave', tag: '大胆 · 潮', base: 'dark',
    vibe: '80s 霓虹+透视网格,冲击力最强,社媒好看', swatches: ['#140720', '#2b2536', '#ff4d8d', '#21e6ff'] },
  { id: 'moss',   name: '苔庭',   en: 'Mossgarden', tag: '治愈 · 浅色', base: 'light',
    vibe: '慵懒植物庭院,低饱和温柔,久看不累', swatches: ['#efece2', '#f8f5ec', '#6f8f5a', '#c67b4e'] },
  // id 保持 'lapis'(第一版按「青金石=群青+金」做的):用户已经把它存进 activeSkin 了,改 id 会让
  // KNOWN_SKIN_IDS 认不出来、皮肤静默失效。这里只改配色与文案 —— 「青金」取的是【青色+金色】。
  { id: 'lapis',  name: '青金',   en: 'Cyan & Gold', tag: '雅致 · 深色', base: 'dark',
    vibe: '青瓷般的幽青底子上点鎏金,清而不冷、贵而不艳', swatches: ['#071c22', '#133038', '#f9d040', '#31c6c0'] },
  { id: 'snow',     name: '雪霁',   en: 'Snowfield', tag: '清冷 · 浅色', base: 'light',
    vibe: '雪后初晴,冷白底上一抹冰川蓝', swatches: ['#f3f7fb', '#fcfeff', '#1c64a8', '#8fc4e8'] },
  { id: 'sakura',   name: '春樱',   en: 'Sakura',    tag: '柔和 · 浅色', base: 'light',
    vibe: '淡粉花影与深樱红,轻盈不甜腻', swatches: ['#fbf3f5', '#fffbfc', '#a92f60', '#f0a8c0'] },
  { id: 'celadon',  name: '青瓷',   en: 'Celadon',   tag: '温润 · 浅色', base: 'light',
    vibe: '雨过天青,釉面般的浅青与深翠', swatches: ['#eef5f2', '#fafdfc', '#176553', '#8cc9b5'] },
  { id: 'citrus',   name: '柑橘',   en: 'Citrus',    tag: '明快 · 浅色', base: 'light',
    vibe: '奶油底上的橙与柠檬黄,清晨的明亮', swatches: ['#fdf7ea', '#fffdf7', '#a34408', '#f2b33d'] },
  { id: 'lavender', name: '薰衣草', en: 'Lavender',  tag: '舒缓 · 浅色', base: 'light',
    vibe: '午后花田的浅紫,安静耐看', swatches: ['#f5f3fb', '#fdfcff', '#5f43b2', '#b9a5e8'] },
  { id: 'gilded',   name: '书香',   en: 'Gilded Page', tag: '书卷 · 浅色', base: 'light',
    vibe: '米白书页配烫金按钮,书中自有黄金屋', swatches: ['#f6f4ee', '#ffffff', '#d6a20e', '#f2c94c'] },
  { id: 'galaxy',   name: '星河',   en: 'Galaxy',    tag: '深邃 · 深色', base: 'dark',
    vibe: '深蓝夜空里撒着星点,冷静里带一点暖光', swatches: ['#0b1226', '#1c2742', '#7ea6ff', '#ffd27a'] },
]

export const KNOWN_SKIN_IDS: ReadonlySet<string> = new Set(BUILTIN_SKINS.map(s => s.id))

// id → 明暗基调。皮肤生效时必须把 data-theme 同步成它的 base:很多组件按 [data-theme="dark"] 写了硬编码色
// (白字/深底),若只打 data-skin 不改 data-theme,浅色皮肤上那些 dark 规则仍生效 → 白字失明、深块突兀。
export const SKIN_BASE: Record<string, 'dark' | 'light'> = Object.fromEntries(BUILTIN_SKINS.map(s => [s.id, s.base]))
