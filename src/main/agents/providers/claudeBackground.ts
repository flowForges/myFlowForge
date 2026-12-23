/**
 * 一轮结束(`result`)时,claude 还有没有后台任务没跑完 —— 决定「现在杀进程」还是「停车等下一轮」。
 *
 * ★★背景(用户 2026-10-03 撞上):Agent 工具默认 `run_in_background`,子代理在后台跑,主代理当场
 *  就拿到一张「Async agent launched successfully」回执,接着说一句「两路调研还在跑」就输出 `result`。
 *  chat()/run() 一见 `result` 就 killTree —— 后台子代理跟着进程一起死,用户只能再说一遍。
 *  界面上那张卡还显示「已完成」,因为它把**启动回执**当成了完成。
 *
 * ★实测(真 claude 2.1.285,headless `-p --input-format stream-json`,不杀进程只记录):
 *  - 后台任务的生命周期全在流上:`system/task_started`(is_backgrounded、owned_by_subagent、tool_use_id)、
 *    `system/background_tasks_changed`(**当前还在跑的完整列表**)、`system/task_notification`(完成)。
 *  - 后台子代理比主代理这一轮活得久时:result #1 之后进程不退;子代理完成 → `task_notification` →
 *    CLI **自己**再起一轮(`system/init` + `status: requesting`)→ 主代理拿着结果继续回复 → result #2。
 *  - 子代理在主代理这一轮**中途**就完成:通知随主代理下一次请求(`status: requesting`)送进模型,
 *    同一轮里就消化掉了,只有一个 result,之后不会再起新一轮。
 *  - 前台工具也发 task_started/task_notification,但 is_backgrounded:false —— 不算。
 *  - 子代理自己开的后台命令 owned_by_subagent:true,它的通知归子代理,不会让主代理起新一轮。
 *
 * 所以 result 时:还有后台任务在跑,或者有主代理的后台任务通知**还没被任何请求带走** → 停车不杀;
 * 下一轮开始就解除停车,那一轮的 result 再按同样规则判。停车后任务全没了、CLI 却迟迟不起新一轮
 * (比如任务被别处停掉、没发通知)→ 宽限期满兜底收尾,绝不让这一轮永远 busy。
 * 老版本 CLI 不发这些事件 → 什么都没记录 → result 立即收尾,和原来的行为一模一样。
 */

/** 停车后后台任务已经全部结束、但 CLI 还没起新一轮时,最多再等多久。实测新一轮在通知后 ~0.2s 内开始。
 *  ★这也是空转进程的上限:后台任务还在跑时没有任何墙钟上限,跑完了没动静才回收。 */
export const BG_GRACE_MS = 15_000
/**
 * 插话之后这一轮的 result 到了:先等这么久看 CLI 会不会为插话那条单起一轮(实测新一轮 ~0.2s 就起)。
 * 起了 → 它接在这一轮的回复后面,这一轮等它的 result 才收尾;没起 → 当作已被这一轮吸收。
 * 下一条用户消息接上来时插话还没着落,也最多压这么久。
 */
export const INTERJECT_SETTLE_MS = 1_500

/** 后台启动回执的开头(2.1.285 原文:「Async agent launched successfully. (This tool result is internal metadata …」)。 */
const LAUNCH_RECEIPT = /^\s*Async agent launched successfully/

const TERMINAL = new Set(['completed', 'failed', 'killed', 'stopped', 'cancelled', 'error'])

export interface TaskNotification { taskId: string; toolUseId?: string; ok: boolean; summary?: string }

export function parseTaskNotification(obj: any): TaskNotification | null {
  if (obj?.type !== 'system' || obj.subtype !== 'task_notification' || typeof obj.task_id !== 'string') return null
  return {
    taskId: obj.task_id,
    ...(typeof obj.tool_use_id === 'string' ? { toolUseId: obj.tool_use_id } : {}),
    ok: obj.status === 'completed',
    ...(typeof obj.summary === 'string' ? { summary: obj.summary } : {}),
  }
}

/**
 * ★★`--resume` 一个上次带着后台任务被杀掉的会话时,claude 先把那些任务的 `task_notification`(stopped)
 *  重放一遍,接着为这条通知空跑一轮、吐一个**空的** `result`(num_turns 0、result ""),然后才轮到
 *  我们刚写进去的那条用户消息(真 claude 2.1.312 实测)。chat() 见 result 就收尾杀进程 ——
 *  于是用户的新消息根本没被处理,界面上是「claude 无输出 (退出码 143)」,只能再发一遍。
 *  这种 result 不是这一轮的结束,跳过它。
 */
export function isReplayedNotificationResult(obj: any, ctx: { sawNotification: boolean; sawActivity: boolean }): boolean {
  if (obj?.type !== 'result' || !ctx.sawNotification || ctx.sawActivity) return false
  if (obj.subtype !== 'success' || obj.is_error === true || obj.num_turns !== 0) return false
  return typeof obj.result !== 'string' || obj.result.trim() === ''
}

export interface BackgroundGate {
  /** 每一条解析出来的 stdout 事件都喂进来(主代理的、子代理的都要)。 */
  feed(obj: any): void
  /** 主代理的 `result` 到了:没有后台活 → onFinish;有 → 停车。 */
  result(): void
  /**
   * 这个 tool_use_id 是不是一次后台启动(它的 tool_result 只是回执,不是完成)。
   * 主依据是 task_started(实测总比回执早到);回执原文作兜底,防 CLI 哪天调换了顺序。
   */
  isBackgroundLaunch(toolUseId: string, resultText?: string): boolean
  readonly parked: boolean
  /** 还在跑的后台任务数。 */
  readonly running: number
  /** 还在跑的后台任务(给界面列出来:是什么、跑了多久)。 */
  tasks(): { id: string; desc: string; since: number }[]
  /** 这个 id 是不是一个还在跑的后台任务。实测 2.1.312:后台子代理的 can_use_tool.agent_id 就是它的 task_id。 */
  isRunningTask(id: string): boolean
  /** 下一条用户消息要接到这个进程上了:解除停车、撤掉回收计时,这一轮的 result 再重新判。 */
  unpark(): void
  /**
   * 这一轮跑着时又往 stdin 写了一条用户消息(插话)。★★看不出它有没有被这一轮吸收:result 可能早已在管道里,
   * 那样 CLI 会为它单起一轮。所以这一轮的 result 不杀,停车等一个宽限期 —— 起了新一轮就是它,没起就是已经吸收了。
   */
  expectInput(): void
  /** 插话写进去之后,这一轮的 result 还没到(这一轮的 result 先看它)。 */
  readonly inputPending: boolean
  /**
   * 插话那条已经有着落了:CLI 为它单起的一轮已经开始、并进了这一轮(claude.ts 的 merge 分支)。
   * 清掉 inputPending / awaiting —— 那一轮的 result 照常判,不再多等一个宽限期,下一条消息也不用压。
   */
  inputConsumed(): void
  /**
   * 因为插话停的车,而 CLI 还没起新一轮:那条插话可能还没被消化(CLI 随时会为它单起一轮)。
   * ★这时接上来的下一条用户消息要先压着,否则插话那一轮的回复和 result 会落到它头上(见 claude.ts attach)。
   * 看到主代理新一轮开始(init / requesting)就清掉。
   */
  readonly awaitingInput: boolean
  clear(): void
}

export function makeBackgroundGate(opts: {
  onFinish: () => void
  /** 停车时报一声(参数:还在跑的后台任务数)。 */
  onPark?: (running: number) => void
  /** 停车后 CLI 起了新一轮。 */
  onResume?: () => void
  graceMs?: number
}): BackgroundGate {
  const graceMs = opts.graceMs ?? BG_GRACE_MS
  const running = new Set<string>()
  /** 后台任务是什么:task_started 带的 description(CLI 给 Bash 命令 / 子代理的那句话)和开始时间。 */
  const info = new Map<string, { desc: string; since: number }>()
  const describe = (o: any): string => {
    const d = o?.description ?? o?.task?.description ?? o?.summary ?? o?.prompt ?? o?.command
    return typeof d === 'string' ? d.trim().slice(0, 160) : ''
  }
  const ownedBySub = new Set<string>()
  const topLevelBg = new Set<string>()       // 主代理自己开的后台任务
  const bgToolUseIds = new Set<string>()
  const undelivered = new Set<string>()      // 主代理后台任务的通知已到、还没被任何请求带走
  let parked = false
  let finished = false
  let inputPending = false
  let awaiting = false
  let grace: ReturnType<typeof setTimeout> | null = null

  const cancelGrace = () => { if (grace) { clearTimeout(grace); grace = null } }
  const finish = () => {
    if (finished) return
    finished = true; parked = false; awaiting = false; cancelGrace()
    opts.onFinish()
  }
  // 停车期间:后台活全干完了还没起新一轮 → 起宽限计时;又有活了 → 撤掉。
  // ★通知没被带走也一样计时:实测新一轮 ~0.2s 就起,一直不起就是 CLI 不打算再说话,不能让进程永远空转。
  const reviewGrace = () => {
    if (!parked) return
    if (running.size === 0) { if (!grace) grace = setTimeout(finish, graceMs) }
    else cancelGrace()
  }

  return {
    feed(obj: any) {
      if (finished || obj?.type !== 'system') return
      const sub = !!obj.parent_tool_use_id
      switch (obj.subtype) {
        case 'task_started': {
          if (typeof obj.task_id !== 'string' || obj.is_backgrounded !== true) break
          running.add(obj.task_id)
          if (!info.has(obj.task_id)) info.set(obj.task_id, { desc: describe(obj), since: Date.now() })
          if (obj.owned_by_subagent === true) ownedBySub.add(obj.task_id)
          else topLevelBg.add(obj.task_id)
          if (typeof obj.tool_use_id === 'string') bgToolUseIds.add(obj.tool_use_id)
          break
        }
        case 'background_tasks_changed': {
          if (!Array.isArray(obj.tasks)) break
          // 权威列表:整体替换。中途才转入后台的任务也会出现在这里。
          running.clear()
          for (const t of obj.tasks) if (typeof t?.task_id === 'string') {
            running.add(t.task_id)
            const prev = info.get(t.task_id)
            if (!prev || !prev.desc) info.set(t.task_id, { desc: describe(t) || prev?.desc || '', since: prev?.since ?? Date.now() })
            if (!ownedBySub.has(t.task_id)) topLevelBg.add(t.task_id)
          }
          break
        }
        case 'task_updated': {
          const st = obj.patch?.status
          if (typeof obj.task_id === 'string' && typeof st === 'string' && TERMINAL.has(st)) running.delete(obj.task_id)
          break
        }
        case 'task_notification': {
          if (typeof obj.task_id !== 'string') break
          running.delete(obj.task_id)
          if (topLevelBg.has(obj.task_id) && !ownedBySub.has(obj.task_id)) undelivered.add(obj.task_id)
          break
        }
        case 'init':
        case 'status': {
          if (sub) break
          // 主代理发起一次请求 = 之前到的通知都已经随这次请求送进模型。
          if (obj.subtype === 'status' && obj.status === 'requesting') undelivered.clear()
          if (obj.subtype === 'init' || obj.status === 'requesting') awaiting = false
          // 停车中看到新一轮开始 → 解除停车,这一轮的 result 再重新判。
          if (parked && (obj.subtype === 'init' || obj.status === 'requesting')) {
            parked = false; cancelGrace(); opts.onResume?.()
          }
          break
        }
      }
      reviewGrace()
    },
    result() {
      if (finished) return
      const expecting = inputPending
      inputPending = false
      if (running.size === 0 && undelivered.size === 0 && !expecting) { finish(); return }
      if (expecting) awaiting = true
      if (!parked) { parked = true; opts.onPark?.(running.size) }
      reviewGrace()
    },
    isBackgroundLaunch: (id, text) => bgToolUseIds.has(id) || (typeof text === 'string' && LAUNCH_RECEIPT.test(text)),
    get parked() { return parked },
    get running() { return running.size },
    tasks: () => [...running].map(id => ({ id, desc: info.get(id)?.desc ?? '', since: info.get(id)?.since ?? Date.now() })),
    isRunningTask: (id) => running.has(id),
    unpark() { if (!finished) { parked = false; cancelGrace() } },
    expectInput() { if (!finished) inputPending = true },
    get inputPending() { return inputPending },
    inputConsumed() { inputPending = false; awaiting = false },
    get awaitingInput() { return awaiting },
    clear() { finished = true; parked = false; awaiting = false; cancelGrace() },
  }
}
