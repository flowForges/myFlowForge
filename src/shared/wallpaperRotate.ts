/**
 * 自动换壁纸的纯逻辑(间隔、下一张挑谁)。不碰 IO,好测。
 *
 * ★只在**已经下载到本机**的壁纸里轮换 —— 每隔几分钟去下几 MB 是不礼貌的。
 *  池子由用户平时用过的壁纸自然长大(每张应用过的图都缓存在本机),也可以在设置里一次性缓存一批。
 * ★主题色跟不跟着换,不另给开关:跟随用户本来就有的「跟随壁纸配色」。
 */
export type RotateEvery = 'off' | '5m' | '30m' | '1h' | '1d' | 'launch'

export const ROTATE_MS: Record<Exclude<RotateEvery, 'off' | 'launch'>, number> = {
  '5m': 5 * 60_000,
  '30m': 30 * 60_000,
  '1h': 60 * 60_000,
  '1d': 24 * 60 * 60_000,
}

export const ROTATE_LABEL: Record<RotateEvery, string> = {
  off: '关闭', '5m': '5 分钟', '30m': '30 分钟', '1h': '1 小时', '1d': '每天', launch: '每次启动',
}

/**
 * 下一次该换的时刻(毫秒时间戳)。'off' / 'launch' 没有定时,返回 null。
 * ★从没换过(lastAt 为 0)= 立刻该换:刚打开这个开关的人该马上看到它起作用,而不是等半小时。
 */
export function nextRotateAt(every: RotateEvery, lastAt: number): number | null {
  if (every === 'off' || every === 'launch') return null
  if (!lastAt) return 0
  return lastAt + ROTATE_MS[every]
}

/** 现在该换了吗。 */
export function rotateDue(every: RotateEvery, lastAt: number, now: number): boolean {
  const at = nextRotateAt(every, lastAt)
  return at !== null && now >= at
}

export interface RotatePick<T> { item: T; rest: readonly T[] }

/**
 * 从池子里随机挑下一张。
 * ★排除掉当前这张和用户「不换这张」排除掉的:池子里只剩一张时才允许挑回当前这张(否则就不换了)。
 * ★`rnd` 注进来,测试里可控。
 */
export function pickNext<T>(
  pool: readonly T[],
  idOf: (x: T) => string,
  currentId: string,
  skip: readonly string[],
  rnd: () => number = Math.random,
): T | null {
  const skipSet = new Set(skip)
  const usable = pool.filter(x => !skipSet.has(idOf(x)))
  if (!usable.length) return null
  const others = usable.filter(x => idOf(x) !== currentId)
  const from = others.length ? others : usable
  return from[Math.min(from.length - 1, Math.floor(rnd() * from.length))]
}
