import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * A looping animation that changes box-shadow, background-position, colours… makes Chromium repaint every
 * frame: the renderer and GPU processes stay busy for as long as it is on screen. One 运行中 badge plus a few
 * pulsing dots kept both at ~15% on an idle app, and on a busy machine (just after boot) at most of a core.
 * Looping animations must change only transform / opacity, which the compositor runs on its own.
 */
const CHEAP = new Set(['transform', 'opacity', 'offset', 'animation-timing-function'])
// Hover-only, or a window that isn't the main app window.
const ALLOWED = new Set(['home-breathe', 'ic-cp-marquee', 'pet-breathe'])

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(n => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : []
  })
}

describe('looping CSS animations', () => {
  it('animate only transform / opacity', () => {
    const root = join(__dirname, '..')
    const files = cssFiles(root).map(f => [relative(root, f), readFileSync(f, 'utf8')] as const)
    const keyframes = new Map<string, Set<string>>()
    for (const [, css] of files) {
      for (const m of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/g)) {
        keyframes.set(m[1], new Set([...m[2].matchAll(/([a-z-]+)\s*:/g)].map(x => x[1])))
      }
    }
    const bad: string[] = []
    for (const [file, css] of files) {
      for (const m of css.matchAll(/animation:\s*([\w-]+)[^;}]*\binfinite\b/g)) {
        const name = m[1]
        if (ALLOWED.has(name)) continue
        const props = keyframes.get(name)
        const extra = props ? [...props].filter(p => !CHEAP.has(p)) : []
        if (extra.length) bad.push(`${file}: ${name} animates ${extra.join(', ')}`)
      }
    }
    expect(bad).toEqual([])
  })
})
