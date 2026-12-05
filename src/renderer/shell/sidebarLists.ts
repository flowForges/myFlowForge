import type { ChatSession } from '@shared/types'

// Pure helpers for the sidebar's 「最近」 view and search. No React, no IPC.

export interface WsRef { id: string; name: string }
export interface RecentRow { wsId: string; wsName: string; session: ChatSession; at: number }
export interface RecentBucket { label: string; rows: RecentRow[] }

export const sessionTime = (s: ChatSession): number => s.lastMessageAt ?? s.createdAt ?? 0

/** Every session of the given workspaces, newest first. Workspaces whose sessions aren't loaded yet are skipped. */
export function recentRows(workspaces: WsRef[], sessionsByWs: Record<string, ChatSession[]> | undefined): RecentRow[] {
  const rows: RecentRow[] = []
  for (const w of workspaces) {
    for (const s of sessionsByWs?.[w.id] ?? []) rows.push({ wsId: w.id, wsName: w.name, session: s, at: sessionTime(s) })
  }
  return rows.sort((a, b) => b.at - a.at)
}

/** 今天 / 昨天 / 本周 (last 7 days) / 更早 — calendar days in local time; empty buckets dropped. */
export function bucketRecent(rows: RecentRow[], now: number): RecentBucket[] {
  const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
  const today = day(now)
  const out: RecentBucket[] = [
    { label: '今天', rows: [] }, { label: '昨天', rows: [] }, { label: '本周', rows: [] }, { label: '更早', rows: [] },
  ]
  for (const r of rows) {
    const diff = Math.round((today - day(r.at)) / 86_400_000)
    out[diff <= 0 ? 0 : diff === 1 ? 1 : diff < 7 ? 2 : 3].rows.push(r)
  }
  return out.filter(b => b.rows.length)
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/** Case-insensitive substring search over workspace names and session titles. */
export function searchSidebar(query: string, workspaces: WsRef[], sessionsByWs: Record<string, ChatSession[]> | undefined): { workspaces: WsRef[]; sessions: RecentRow[] } {
  const q = norm(query)
  if (!q) return { workspaces: [], sessions: [] }
  return {
    workspaces: workspaces.filter(w => norm(w.name).includes(q)),
    sessions: recentRows(workspaces, sessionsByWs).filter(r => norm(r.session.title).includes(q)),
  }
}
