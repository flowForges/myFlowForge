// Workspace tile in the sidebar: a short label (initials / first character / emoji) and a hue.
// The hue is derived from the name so a workspace keeps its colour on every device; the user can pin
// another one from the workspace menu (appearance.workspaceHues). Lightness / chroma come from CSS so
// the same hue reads well in light and dark themes.

/** Nine evenly spread hues (oklch degrees). Index is stable — stored overrides are hue numbers, not indexes. */
export const WS_HUES = [25, 55, 85, 145, 185, 235, 265, 300, 340] as const

/** FNV-1a over UTF-16 code units: tiny, deterministic, no crypto dependency in the renderer. */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return h >>> 0
}

export function wsHue(name: string, override?: number | null): number {
  if (typeof override === 'number' && Number.isFinite(override)) return override
  return WS_HUES[hash(name.trim().toLowerCase()) % WS_HUES.length]
}

const EMOJI = /\p{Extended_Pictographic}/u
const LATIN_OR_DIGIT = /[A-Za-z0-9À-ɏ]/

/**
 * Label for the tile:
 *  - starts with an emoji → that emoji
 *  - Latin / digits → initials of the first two words (split on space _ - .), else the first letter; upper-cased
 *  - CJK / Hangul / anything else → the first character
 * Leading punctuation is skipped ("_scratch" → "S").
 */
export function wsInitials(name: string): string {
  const chars = Array.from(name.trim())
  const first = chars.find(c => EMOJI.test(c) || /[\p{L}\p{N}]/u.test(c))
  if (!first) return '·'
  if (EMOJI.test(first)) return first
  if (LATIN_OR_DIGIT.test(first)) {
    const words = name.split(/[\s_\-.]+/).filter(w => w && LATIN_OR_DIGIT.test(Array.from(w)[0]))
    if (words.length >= 2) return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase()
    return first.toUpperCase()
  }
  return first
}

export function isEmojiLabel(label: string): boolean { return EMOJI.test(label) }
