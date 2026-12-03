// 从 AI 的回复里认出「你可以直接这样回」的那几句。只认带明确提示语的写法,宁可漏也不把引文当成答复。
// 两种形状:提示语以冒号收尾、下一块是引用 / 无语言代码块;或提示语后面紧跟引号括起来的短句。

// 要读得出是在叫用户回:前面是句首 / 标点 / 「请、直接、你…」,后面不是「回复里、回复后」这种名词用法。
const CUE = /(?:^|[\s，,。.;；:：、（(!！?？*>-]|直接|可以|请|只需|只要|就|你|麻烦|[的]话|后|想法)(?:回复|回我|回一句|答复|reply|respond|answer)(?![里中到的期间时前后结完内区块框条消生框A-Za-z])(?:\s*with)?/i
const NEGATED = /(?:不要|不用|不必|无需|无须|别|don't|do not|no need to)\s*(?:直接|再)?\s*(?:回复|回我|回一句|答复|发我|reply|respond|answer)/i
const GAP = /^(?:[\s:：]|一句|一声|一个|类似|例如|比如|我|说|成|就)*/
const UNSAFE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g
const QUOTED = /「([^「」\n]{1,200})」|『([^『』\n]{1,200})』|“([^“”\n]{1,200})”|"([^"\n]{1,200})"|`([^`\n]{1,200})`/y
// 同一句里并列的下一个选项:「A」或「B」、"A"（或"B"）
const JOIN = /[\s、,，/（(）)]{0,3}(?:或者?|和|or)?[\s、,，（(]{0,2}/iy
const MAX = 4
const MAX_LEN = 500

const clean = (s: string): string => s.replace(UNSAFE, '').replace(/\*\*|__/g, '').replace(/^`|`$/g, '').trim()

export function suggestedReplies(md: string): string[] {
  const out: string[] = []
  const add = (raw: string) => {
    const s = clean(raw)
    // 以标点起头的是引号配错位截出来的半句
    if (s && !/^[，。、；：,.;:)）]/.test(s) && s.length <= MAX_LEN && !out.includes(s) && out.length < MAX) out.push(s)
  }
  const lines = md.replace(/\r\n?/g, '\n').slice(-2500).split('\n')
  let fence: string | null = null
  let cue = false // 上一个非空行是「……回复：」
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const f = /^\s*(`{3,}|~{3,})\s*(\S*)/.exec(line)
    if (fence) { if (f && f[1].startsWith(fence) && !f[2]) fence = null; continue }
    if (f) {
      fence = f[1]
      if (cue && /^(?:text|txt|)$/i.test(f[2])) {
        const body: string[] = []
        for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith(fence); j++) body.push(lines[j])
        add(body.join('\n'))
      }
      cue = false
      continue
    }
    if (/^\s*>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''))
      i--
      if (cue) add(body.join('\n'))
      cue = false
      continue
    }
    if (!line.trim()) continue
    const text = line.replace(/\*\*|__/g, '')
    cue = CUE.test(text) && !NEGATED.test(text) && /[:：]\s*$/.test(text)
    const m = CUE.exec(text)
    if (!m || NEGATED.test(text)) continue
    // 引号要紧跟在提示语后面(「回复类似“A”」),隔着别的字多半是在引用别的东西。
    const gap = GAP.exec(text.slice(m.index + m[0].length))![0]
    for (let at = m.index + m[0].length + gap.length; ;) {
      QUOTED.lastIndex = at
      const q = QUOTED.exec(text)
      if (!q) break
      // 直引号开合同形:前面有奇数个,说明撞上的其实是上一段的收尾。
      if (q[4] !== undefined && text.slice(0, at).split('"').length % 2 === 0) break
      add(q.slice(1).find(x => x !== undefined)!)
      JOIN.lastIndex = QUOTED.lastIndex
      const j = JOIN.exec(text)
      at = QUOTED.lastIndex + (j ? j[0].length : 0)
    }
  }
  return out
}
