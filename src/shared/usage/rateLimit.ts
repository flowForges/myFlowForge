/**
 * 订阅额度「用完了」—— 识别 + 什么时候能继续。纯函数,桌面 / 手机共用。
 *
 * 两个来源:
 *  1. claude 的 stream-json 里有 `{"type":"rate_limit_event","rate_limit_info":{status, rateLimitType, utilization, resetsAt}}`
 *     —— 每一轮 claude 自己报,比轮询用量接口准,也不会被那个接口限流。
 *  2. 报错原文(claude / codex 用完额度时的那句话),从里面抠出重置时间。
 */
export type RateLimitInfo = {
  status?: string            // allowed | allowed_warning | rejected
  rateLimitType?: string     // five_hour | seven_day | seven_day_opus | seven_day_sonnet | overage …
  utilization?: number       // 0..1
  resetsAt?: number          // unix 秒
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : undefined)

export function parseRateLimitEvent(obj: unknown): RateLimitInfo | null {
  if (!obj || typeof obj !== 'object') return null
  const o = obj as Record<string, unknown>
  if (o.type !== 'rate_limit_event') return null
  const i = (o.rate_limit_info ?? o.rateLimitInfo ?? {}) as Record<string, unknown>
  let resetsAt = num(i.resetsAt ?? i.resets_at)
  if (resetsAt && resetsAt > 1e12) resetsAt = Math.round(resetsAt / 1000)
  let utilization = num(i.utilization)
  if (utilization != null && utilization > 1) utilization = utilization / 100
  return {
    status: typeof i.status === 'string' ? i.status : undefined,
    rateLimitType: typeof (i.rateLimitType ?? i.rate_limit_type) === 'string' ? String(i.rateLimitType ?? i.rate_limit_type) : undefined,
    utilization,
    resetsAt,
  }
}

export type LimitHit = { resetsAt?: number /* ms */; kind?: string }

const LIMIT_RE = /usage limit|rate limit reached|hit your (usage )?limit|limit reached|额度已用完|用量上限|quota exceeded|exceeded your current quota/i

/** 报错原文里是不是「额度用完了」;是的话尽量算出什么时候恢复(ms)。 */
export function parseLimitError(text: string, now = Date.now()): LimitHit | null {
  if (!text || !LIMIT_RE.test(text)) return null
  // claude 老格式:Claude AI usage limit reached|1735000000
  const ep = /\|\s*(\d{10,13})\b/.exec(text)
  if (ep) { const n = Number(ep[1]); return { resetsAt: n > 1e12 ? n : n * 1000 } }
  // codex:Try again in 2 hours 13 minutes / in 45 minutes / in 3 days
  const rel = /(?:try again|retry|resets?|available again)\s+in\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*,?\s*(?:and\s*)?)+)/i.exec(text)
  if (rel) {
    let ms = 0
    for (const m of rel[1].matchAll(/(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi)) {
      const n = Number(m[1]); const u = m[2].toLowerCase()
      ms += u.startsWith('d') ? n * 864e5 : u.startsWith('h') ? n * 36e5 : u.startsWith('m') ? n * 6e4 : n * 1e3
    }
    if (ms > 0) return { resetsAt: now + ms }
  }
  // 「resets 3pm」「try again at 3:05 PM」—— 按本地时间取最近的那一刻
  const at = /(?:resets?|try again at|available at)\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i.exec(text)
  if (at) {
    let h = Number(at[1]); const min = Number(at[2] ?? 0); const ap = at[3]?.toLowerCase()
    if (ap === 'pm' && h < 12) h += 12
    if (ap === 'am' && h === 12) h = 0
    if (h < 24 && min < 60) {
      const d = new Date(now); d.setHours(h, min, 0, 0)
      if (d.getTime() <= now) d.setDate(d.getDate() + 1)
      return { resetsAt: d.getTime() }
    }
  }
  return {}
}

/** 「14:30 后可继续」/「明天 09:00 后可继续」/「12/25 09:00 后可继续」 */
export function limitResumeText(resetsAt: number | undefined, now = Date.now()): string {
  if (!resetsAt) return '额度用完了'
  const d = new Date(resetsAt)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const day = (t: number) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() }
  const diff = Math.round((day(resetsAt) - day(now)) / 864e5)
  const when = diff <= 0 ? hm : diff === 1 ? `明天 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`
  return `额度用完 · ${when} 后可继续`
}
