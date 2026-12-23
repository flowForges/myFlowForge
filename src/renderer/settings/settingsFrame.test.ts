import { describe, it, expect } from 'vitest'
import { clampSize, clampOffset, parseSize, SETTINGS_MIN } from './settingsFrame'

describe('settingsFrame', () => {
  it('clamps size between the minimum and the app window', () => {
    expect(clampSize({ w: 100, h: 100 }, 1600, 1000)).toEqual(SETTINGS_MIN)
    expect(clampSize({ w: 5000, h: 5000 }, 1600, 1000)).toEqual({ w: 1568, h: 968 })
    expect(clampSize({ w: 900, h: 640 }, 1600, 1000)).toEqual({ w: 900, h: 640 })
  })
  it('keeps the header reachable when dragged far away', () => {
    const size = { w: 760, h: 560 }
    // centred left edge = 420, top = 220
    expect(clampOffset({ x: -5000, y: -5000 }, size, 1600, 1000)).toEqual({ x: -404, y: -204 })
    expect(clampOffset({ x: 5000, y: 5000 }, size, 1600, 1000)).toEqual({ x: 404, y: 204 })
    // 比 app 还大:钉在中间
    expect(clampOffset({ x: 300, y: 300 }, { w: 1700, h: 1100 }, 1600, 1000)).toEqual({ x: 0, y: 0 })
    expect(clampOffset({ x: 30, y: -40 }, size, 1600, 1000)).toEqual({ x: 30, y: -40 })
  })
  it('parses a stored size and rejects junk', () => {
    expect(parseSize('{"w":900,"h":600}')).toEqual({ w: 900, h: 600 })
    expect(parseSize('nope')).toBeNull()
    expect(parseSize('{"w":-1,"h":600}')).toBeNull()
    expect(parseSize(null)).toBeNull()
  })
})
