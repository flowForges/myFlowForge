import type { ChatQueueEvent } from '@shared/types'

/**
 * Sessions with something still executing, for the sidebar's 运行中 marker: the in-flight chat turns plus
 * any session whose background tasks outlive its turn. A turn that ended while a background shell keeps
 * running used to drop the session's marker even though the composer still showed 后台 N 个任务在运行.
 */
export function liveChatSessions(e: Pick<ChatQueueEvent, 'runningSessionIds' | 'backgroundTasks'>): string[] {
  const ids = [...e.runningSessionIds]
  for (const [sid, n] of Object.entries(e.backgroundTasks ?? {})) if (n > 0 && !ids.includes(sid)) ids.push(sid)
  return ids
}

/** The workspace is live when a turn is in flight or any of its sessions has background tasks running. */
export function workspaceLive(e: Pick<ChatQueueEvent, 'busy' | 'runningSessionIds' | 'backgroundTasks'>): boolean {
  return e.busy || liveChatSessions(e).length > 0
}
