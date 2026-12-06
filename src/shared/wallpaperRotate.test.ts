import { describe, it, expect } from 'vitest'
import { nextRotateAt, rotateDue, pickNext, ROTATE_MS } from './wallpaperRotate'

describe('换壁纸的时机', () => {
  it('按间隔算下一次;关闭和「每次启动」没有定时', () => {
    expect(nextRotateAt('30m', 1_000)).toBe(1_000 + ROTATE_MS['30m'])
    expect(nextRotateAt('off', 1_000)).toBeNull()
    expect(nextRotateAt('launch', 1_000)).toBeNull()
  })
  it('没换过(lastAt=0)时立刻就该换', () => {
    expect(rotateDue('1h', 0, 1)).toBe(true)
  })
  it('到点才换', () => {
    const t = 1_000_000
    expect(rotateDue('5m', t, t + ROTATE_MS['5m'] - 1)).toBe(false)
    expect(rotateDue('5m', t, t + ROTATE_MS['5m'])).toBe(true)
    expect(rotateDue('off', t, t + 10 * ROTATE_MS['1d'])).toBe(false)
  })
})

describe('挑下一张', () => {
  const pool = ['a', 'b', 'c', 'd']
  const id = (x: string) => x

  it('不会挑回当前这张', () => {
    for (let i = 0; i < 4; i++) {
      expect(pickNext(pool, id, 'b', [], () => i / 4)).not.toBe('b')
    }
  })
  it('跳过用户排除掉的', () => {
    const got = new Set<string>()
    for (let i = 0; i < 10; i++) got.add(pickNext(pool, id, 'a', ['c', 'd'], () => i / 10)!)
    expect([...got]).toEqual(['b'])
  })
  it('池子里只剩当前这一张 → 就是它(不至于没壁纸)', () => {
    expect(pickNext(['only'], id, 'only', [])).toBe('only')
  })
  it('池子空 / 全被排除 → null(什么都不做)', () => {
    expect(pickNext([], id, '', [])).toBeNull()
    expect(pickNext(pool, id, 'a', ['a', 'b', 'c', 'd'])).toBeNull()
  })
  it('rnd 取到上界也不越界', () => {
    expect(pickNext(pool, id, 'a', [], () => 0.999999)).toBe('d')
    expect(pickNext(pool, id, 'a', [], () => 1)).toBe('d')
  })
})
