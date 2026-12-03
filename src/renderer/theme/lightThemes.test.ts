import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BUILTIN_SKINS, LIGHT_TONES } from '@shared/skins'
import { AppearanceSchema } from '../../main/config/schema'

// 浅色主题 / 皮肤的可读性闸:对比度按 WCAG 从 CSS 里的实际取值算,不凭肉眼。
const tokens = readFileSync(join(__dirname, 'tokens.css'), 'utf8')
const skins = readFileSync(join(__dirname, 'skins.css'), 'utf8')
const settings = readFileSync(join(__dirname, '../settings/settings.css'), 'utf8')

const block = (css: string, sel: string): Record<string, string> => {
  const at = css.indexOf(`${sel} {`)
  if (at < 0) throw new Error(`缺 ${sel}`)
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at))
  return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]))
}
const luminance = (c: string): number => {
  let rgb: number[]
  const ok = /^oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+)\)$/.exec(c)
  if (ok) {
    const L = +ok[1] / 100, C = +ok[2], h = (+ok[3] * Math.PI) / 180
    const a = C * Math.cos(h), b = C * Math.sin(h)
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map(v => Math.min(1, Math.max(0, v)))
  } else {
    const n = parseInt(/^#([0-9a-f]{6})$/i.exec(c)![1], 16)
    rgb = [n >> 16, (n >> 8) & 255, n & 255].map(v => v / 255).map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  }
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const SURFACES = ['--bg', '--bg-2', '--sidebar', '--surface', '--surface-2']
const readable = (v: Record<string, string>) => {
  for (const s of SURFACES) {
    for (const t of ['--fg', '--fg-2', '--muted']) expect(contrast(v[t], v[s]), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5)
    expect(contrast(v['--faint'], v[s]), `--faint on ${s}`).toBeGreaterThanOrEqual(3)
  }
}
const NEW_SKINS = ['snow', 'sakura', 'celadon', 'citrus', 'lavender']

describe('浅色基础主题(data-tone)', () => {
  for (const t of LIGHT_TONES) {
    it(`${t}:可读、设置里认得、色卡有样式`, () => {
      readable(block(tokens, `[data-theme="light"][data-tone="${t}"]`))
      expect(AppearanceSchema.shape.theme.safeParse(t).success).toBe(true)
      expect(settings).toContain(`.theme-card.${t} .a`)
    })
  }
})

describe('新增浅色皮肤', () => {
  for (const id of NEW_SKINS) {
    it(`${id}:可读、强调色够对比、有氛围层、色卡与实际一致`, () => {
      const meta = BUILTIN_SKINS.find(s => s.id === id)!
      expect(meta.base).toBe('light')
      const v = block(skins, `:root[data-skin="${id}"]`)
      readable(v)
      expect(contrast(v['--on-accent'], v['--accent']), 'on-accent').toBeGreaterThanOrEqual(4.5)
      for (const s of SURFACES) expect(contrast(v['--accent'], v[s]), `accent on ${s}`).toBeGreaterThanOrEqual(4.5)
      expect(skins).toContain(`[data-skin="${id}"] .skin-motif {`)
      expect(meta.swatches.slice(0, 3)).toEqual([v['--bg'], v['--surface'], v['--accent']])
    })
  }
  it('浅色皮肤不少于深色', () => {
    const n = (b: string) => BUILTIN_SKINS.filter(s => s.base === b).length
    expect(n('light')).toBeGreaterThanOrEqual(n('dark'))
  })
})

describe('终端跟随同明暗的主题切换', () => {
  it('观察 data-theme / data-tone / data-skin', () => {
    const src = readFileSync(join(__dirname, '../views/terminal/XtermView.tsx'), 'utf8')
    expect(src).toContain("attributeFilter: ['data-theme', 'data-tone', 'data-skin']")
  })
})
