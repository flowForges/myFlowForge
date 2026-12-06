// 推理强度(reasoning effort / thinking level)。会话级设置,和 codex 快速档同一类:没选 = 不传参数,
// 跟 CLI 自己的默认 / 用户配置走。各家的参数名和可选档位在本机 `--help` 里核对过(2026-12)。

export type Effort = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | 'ultra'

export const EFFORT_LABEL: Record<Effort, string> = {
  minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高', ultra: '超',
}

const ORDER: Effort[] = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
export const isEffort = (v: unknown): v is Effort => typeof v === 'string' && (ORDER as string[]).includes(v)

/**
 * 每家支持的档位。codex 按模型来(models_cache 里每个模型列了 supported_reasoning_levels,见 ModelInfo.efforts);
 * 其余几家是 CLI 帮助里写死的选项。不在表里 = 不支持,输入框里不出这一块。
 *  claude   --effort low|medium|high|xhigh|max
 *  copilot  --reasoning-effort none|minimal|low|medium|high|xhigh|max(none/minimal 不给,和其它家对齐)
 *  pi       --thinking off|minimal|low|medium|high|xhigh|max
 *  qoder    --reasoning-effort <level>(帮助里没列档位,先给 low/medium/high)
 *  reasonix --effort LEVEL(帮助里没列档位;-p 打印模式也收这个参数,2026-12 实测)
 */
const FIXED: Record<string, Effort[]> = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  copilot: ['low', 'medium', 'high', 'xhigh', 'max'],
  pi: ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
  qoder: ['low', 'medium', 'high'],
  reasonix: ['low', 'medium', 'high'],
}
const CODEX_FALLBACK: Effort[] = ['low', 'medium', 'high']

/** 这个代理 + 模型能选哪些档;null = 不支持。 */
export function effortLevels(providerId: string, model?: { efforts?: string[] } | null): Effort[] | null {
  if (providerId === 'codex') {
    const own = (model?.efforts ?? []).filter(isEffort)
    return own.length ? ORDER.filter(e => own.includes(e)) : CODEX_FALLBACK
  }
  return FIXED[providerId] ?? null
}

/** 这一轮真要传的档位:会话里存的值在当前代理 / 模型下不可用(换了模型)就不传,回到默认。 */
export function effectiveEffort(providerId: string, model: { efforts?: string[] } | null | undefined, saved: string | undefined): Effort | undefined {
  if (!isEffort(saved)) return undefined
  const levels = effortLevels(providerId, model)
  return levels && levels.includes(saved) ? saved : undefined
}
