// File-type mark (.fic) — maps a file extension to a short label + brand color (see FileIc).

interface Lang { lab: string; c: string; lang: string; dark?: string }  // dark: 旧的实心徽标时代留下的,现在不用

const LANG: Record<string, Lang> = {
  ts:   { lab: 'TS',   c: 'oklch(58% .14 250)', lang: 'ts' },
  tsx:  { lab: 'TSX',  c: 'oklch(58% .14 250)', lang: 'ts' },
  js:   { lab: 'JS',   c: 'oklch(74% .14 88)',  lang: 'js',   dark: '#1c1407' },
  jsx:  { lab: 'JSX',  c: 'oklch(74% .14 88)',  lang: 'js',   dark: '#1c1407' },
  mjs:  { lab: 'JS',   c: 'oklch(74% .14 88)',  lang: 'js',   dark: '#1c1407' },
  css:  { lab: 'CSS',  c: 'oklch(60% .14 232)', lang: 'css' },
  scss: { lab: 'SCSS', c: 'oklch(58% .15 350)', lang: 'css' },
  go:   { lab: 'GO',   c: 'oklch(66% .12 205)', lang: 'go',   dark: '#04141a' },
  java: { lab: 'JV',   c: 'oklch(57% .16 35)',  lang: 'java' },
  json: { lab: '{}',   c: 'oklch(72% .12 95)',  lang: 'json', dark: '#1c1804' },
  md:   { lab: 'MD',   c: 'oklch(56% .02 250)', lang: 'md' },
  py:   { lab: 'PY',   c: 'oklch(56% .12 250)', lang: 'py' },
  rs:   { lab: 'RS',   c: 'oklch(60% .13 50)',  lang: 'rust', dark: '#1c1004' },
  html: { lab: '<>',   c: 'oklch(62% .16 42)',  lang: 'html' },
  sh:   { lab: 'SH',   c: 'oklch(58% .13 150)', lang: 'sh',   dark: '#04140a' },
  yml:  { lab: 'YML',  c: 'oklch(60% .14 320)', lang: 'yaml' },
  yaml: { lab: 'YML',  c: 'oklch(60% .14 320)', lang: 'yaml' },
  svg:  { lab: 'SVG',  c: 'oklch(62% .15 300)', lang: 'html' },
}

export function extOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || '')
  return m ? m[1].toLowerCase() : ''
}

// Split a path into its directory prefix (kept faint) and basename.
export function splitPath(path: string): { dir: string; file: string } {
  const i = path.lastIndexOf('/')
  return i >= 0 ? { dir: path.slice(0, i + 1), file: path.slice(i + 1) } : { dir: '', file: path }
}

/**
 * 文件类型标记:只把扩展名文字染成该类型的颜色,不再是实心色块(T1)。
 * ★颜色和前景色混一点:浅色主题下往深里压、深色主题下往亮里提 —— JS/JSON 那种偏亮的黄在白底上也读得清。
 *  不认识的类型、Markdown 用 --faint,不抢眼。
 */
export function FileIc({ name, big }: { name: string; big?: boolean }) {
  const ext = extOf(name)
  const l = LANG[ext]
  const lab = l ? l.lab : ext ? ext.slice(0, 3) : '·'  // unknown → first 3 chars (CSS uppercases)
  const color = l && l.lang !== 'md' ? `color-mix(in oklab, ${l.c} 78%, var(--fg))` : 'var(--faint)'
  return (
    <span className={`fic${big ? ' pv-fic' : ''}`} style={{ color }}>
      {lab}
    </span>
  )
}
