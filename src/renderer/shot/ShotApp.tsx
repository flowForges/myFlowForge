import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react'
import type { ShotInit, ShotResult } from '@shared/shotArg'
import {
  COLORS, FONT, FONT_FAMILY, HANDLES, HANDLE_CURSOR, bbox, clampRect, drawAnn, handlePt, hitAny, hitHandle, inside,
  meaningful, measureText, moved, norm, resizeBy, toolbarPos,
  type Ann, type Handle, type Pt, type Rect, type Size, type Tool,
} from './draw'

export type ShotApi = {
  onInit(cb: (init: ShotInit) => void): () => void
  ready(): Promise<unknown>
  done(r: ShotResult): Promise<unknown>
}

type Gesture =
  | { t: 'new'; start: Pt; moved: boolean }
  | { t: 'move-sel'; start: Pt; from: Rect }
  | { t: 'resize'; h: Handle; from: Rect }
  | { t: 'draw'; ann: Ann }
  | { t: 'move-ann'; id: number; start: Pt; from: Ann; before: Ann[]; moved: boolean }

type Editing = { id?: number; at: Pt; text: string; color: string; size: Size }

const ico = (d: ReactNode) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{d}</svg>
const TOOLS: { id: Tool; title: string; icon: ReactNode }[] = [
  { id: 'rect', title: '矩形', icon: ico(<rect x="4" y="5" width="16" height="14" rx="1.5" />) },
  { id: 'ellipse', title: '椭圆', icon: ico(<ellipse cx="12" cy="12" rx="8.5" ry="7" />) },
  { id: 'arrow', title: '箭头', icon: ico(<><path d="M5 19 19 5" /><path d="M10 5h9v9" /></>) },
  { id: 'pen', title: '画笔', icon: ico(<path d="M4 20c3-1 4-4 6-6s5-3 6-6-2-4-4-2-3 5-5 7-4 4-3 7Z" />) },
  { id: 'text', title: '文字', icon: ico(<><path d="M5 6V4h14v2" /><path d="M12 4v16" /><path d="M9 20h6" /></>) },
  { id: 'mosaic', title: '马赛克', icon: ico(<><rect x="4" y="4" width="16" height="16" rx="1.5" /><path d="M4 12h16M12 4v16" /><rect x="4" y="4" width="8" height="8" fill="currentColor" stroke="none" /><rect x="12" y="12" width="8" height="8" fill="currentColor" stroke="none" /></>) },
]

let nextId = 1

export function ShotApp({ api }: { api: ShotApi }) {
  const [init, setInit] = useState<ShotInit | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const barRef = useRef<HTMLDivElement | null>(null)

  const [sel, setSel] = useState<Rect | null>(null)
  const [hover, setHover] = useState<(Rect & { name: string }) | null>(null)
  const [tool, setTool] = useState<Tool | null>(null)
  const [color, setColor] = useState<string>(COLORS[0])
  const [size, setSize] = useState<Size>(1)
  const [anns, setAnns] = useState<Ann[]>([])
  const [history, setHistory] = useState<Ann[][]>([])
  const [draft, setDraft] = useState<Ann | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [cursor, setCursor] = useState('crosshair')
  const [busy, setBusy] = useState(false)
  const [barSize, setBarSize] = useState({ w: 470, h: 40 })
  const g = useRef<Gesture | null>(null)
  const [gesturing, setGesturing] = useState(false)

  const W = init?.width ?? window.innerWidth
  const H = init?.height ?? window.innerHeight

  useEffect(() => api.onInit((i) => {
    setInit(i)
    setUrl(URL.createObjectURL(new Blob([i.image as BlobPart], { type: 'image/png' })))
  }), [api])

  const k = () => (imgRef.current?.naturalWidth || W) / W

  // ── 预览:标注画在一张全屏 canvas 上,裁到选框里
  useEffect(() => {
    const c = canvasRef.current, img = imgRef.current
    if (!c || !img) return
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(W * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr) }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    if (!sel) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.save()
    ctx.beginPath(); ctx.rect(sel.x, sel.y, sel.w, sel.h); ctx.clip()
    for (const a of anns) if (a.id !== editing?.id) drawAnn(ctx, a, img, k())
    if (draft) drawAnn(ctx, draft, img, k())
    ctx.restore()
  }, [anns, draft, sel, editing, W, H, url]) // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const b = barRef.current
    if (b && (b.offsetWidth !== barSize.w || b.offsetHeight !== barSize.h)) setBarSize({ w: b.offsetWidth, h: b.offsetHeight })
  })

  const pushHistory = useCallback((before: Ann[]) => setHistory((h) => [...h.slice(-49), before]), [])
  const commitAnns = useCallback((next: Ann[]) => { pushHistory(anns); setAnns(next) }, [anns, pushHistory])

  // ── 文字:输入框收起时落成一个标注
  const commitEditing = useCallback((): Ann[] => {
    const e = editing
    if (!e) return anns
    setEditing(null)
    const c = document.createElement('canvas').getContext('2d')
    const text = e.text.replace(/\s+$/, '')
    let next = anns
    if (!text.trim()) next = e.id != null ? anns.filter((a) => a.id !== e.id) : anns
    else {
      const m = c ? measureText(c, text, e.size) : { w: text.length * FONT[e.size], h: FONT[e.size] * 1.3 }
      const ann: Ann = { id: e.id ?? nextId++, kind: 'text', color: e.color, size: e.size, a: e.at, b: { x: e.at.x + m.w, y: e.at.y + m.h }, text }
      next = e.id != null ? anns.map((a) => (a.id === e.id ? ann : a)) : [...anns, ann]
    }
    if (next !== anns) commitAnns(next)
    return next
  }, [editing, anns, commitAnns])

  // ── 结束:发给 AI / 复制 / 取消
  const finish = useCallback(async (action: ShotResult['action']) => {
    if (busy) return
    if (action === 'cancel' || !sel) { void api.done({ action: 'cancel' }); return }
    const img = imgRef.current
    if (!img) return
    setBusy(true)
    const final = commitEditing()
    const kk = img.naturalWidth / W
    const cw = Math.max(1, Math.round(sel.w * kk)), ch = Math.max(1, Math.round(sel.h * kk))
    const c = document.createElement('canvas')
    c.width = cw; c.height = ch
    const ctx = c.getContext('2d')
    if (!ctx) { void api.done({ action: 'cancel' }); return }
    ctx.drawImage(img, sel.x * kk, sel.y * kk, sel.w * kk, sel.h * kk, 0, 0, cw, ch)
    const sx = cw / sel.w, sy = ch / sel.h
    ctx.setTransform(sx, 0, 0, sy, -sel.x * sx, -sel.y * sy)
    for (const a of final) drawAnn(ctx, a, img, kk)
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'))
    if (!blob) { void api.done({ action: 'cancel' }); return }
    void api.done({ action, png: new Uint8Array(await blob.arrayBuffer()) })
  }, [busy, sel, api, commitEditing, W])

  const undo = useCallback(() => {
    setHistory((h) => {
      if (!h.length) return h
      setAnns(h[h.length - 1])
      setPicked(null)
      return h.slice(0, -1)
    })
  }, [])

  const reset = useCallback(() => {
    setSel(null); setAnns([]); setHistory([]); setTool(null); setPicked(null); setEditing(null); setDraft(null)
  }, [])

  // ── 键盘
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) return // 文字输入框自己处理
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') { e.preventDefault(); void finish('cancel') }
      else if (e.key === 'Enter' && sel) { e.preventDefault(); void finish('send') }
      else if (mod && e.key.toLowerCase() === 'c' && sel) { e.preventDefault(); void finish('copy') }
      else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); undo() }
      else if ((e.key === 'Backspace' || e.key === 'Delete') && picked != null) {
        e.preventDefault(); commitAnns(anns.filter((a) => a.id !== picked)); setPicked(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, sel, picked, anns, finish, undo, commitAnns])

  // 开始标注之后选框就定住了(拉手收起),免得改选框把标注甩到外面去
  const canResize = !anns.length && !tool
  const windowAt = (p: Pt) => init?.windows.find((r) => inside(r, p)) ?? null
  const clampPt = (p: Pt): Pt => ({ x: Math.min(Math.max(p.x, 0), W), y: Math.min(Math.max(p.y, 0), H) })

  const cursorFor = (p: Pt): string => {
    if (!sel) return 'crosshair'
    const h = canResize ? hitHandle(sel, p) : null
    if (h) return HANDLE_CURSOR[h]
    if (!inside(sel, p)) return anns.length || tool ? 'default' : 'crosshair'
    if (hitAny(anns, p)) return 'move'
    if (tool === 'text') return 'text'
    return tool ? 'crosshair' : 'move'
  }

  const onPointerDown = (e: RPointerEvent) => {
    if (e.button !== 0 || busy) return
    if ((e.target as HTMLElement).closest('.shot-bar, .shot-sub, .shot-text')) return
    const p = clampPt({ x: e.clientX, y: e.clientY })
    if (editing) { commitEditing(); return }
    const start = (gs: Gesture) => { g.current = gs; setGesturing(true); (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId) }
    if (!sel) { start({ t: 'new', start: p, moved: false }); return }
    const h = canResize ? hitHandle(sel, p) : null
    if (h) { start({ t: 'resize', h, from: sel }); return }
    const inSel = inside(sel, p)
    const onAnn = inSel ? hitAny(anns, p) : null
    if (onAnn) {
      setPicked(onAnn.id)
      if (onAnn.kind === 'text' && e.detail >= 2) {
        setEditing({ id: onAnn.id, at: onAnn.a, text: onAnn.text ?? '', color: onAnn.color, size: onAnn.size })
        return
      }
      start({ t: 'move-ann', id: onAnn.id, start: p, from: onAnn, before: anns, moved: false })
      return
    }
    setPicked(null)
    if (inSel && tool === 'text') { setEditing({ at: p, text: '', color, size }); return }
    if (inSel && tool) { start({ t: 'draw', ann: { id: nextId++, kind: tool, color, size, a: p, b: p, pts: tool === 'pen' ? [p] : undefined } }); return }
    if (inSel) {
      if (e.detail >= 2) { void finish('send'); return }
      start({ t: 'move-sel', start: p, from: sel })
      return
    }
    if (!anns.length && !tool) start({ t: 'new', start: p, moved: false })
  }

  const onPointerMove = (e: RPointerEvent) => {
    const p = clampPt({ x: e.clientX, y: e.clientY })
    const gs = g.current
    if (!gs) {
      if (!sel) setHover(windowAt(p))
      setCursor(cursorFor(p))
      return
    }
    switch (gs.t) {
      case 'new':
        if (!gs.moved && Math.hypot(p.x - gs.start.x, p.y - gs.start.y) < 4) return
        gs.moved = true
        setHover(null)
        setSel(norm(gs.start, p))
        break
      case 'move-sel':
        setSel(clampRect({ ...gs.from, x: gs.from.x + p.x - gs.start.x, y: gs.from.y + p.y - gs.start.y }, W, H))
        break
      case 'resize':
        setSel(resizeBy(gs.from, gs.h, p))
        break
      case 'draw': {
        const a = gs.ann
        gs.ann = a.kind === 'pen' ? { ...a, b: p, pts: [...(a.pts ?? []), p] } : { ...a, b: p }
        setDraft(gs.ann)
        break
      }
      case 'move-ann': {
        const dx = p.x - gs.start.x, dy = p.y - gs.start.y
        if (!gs.moved && Math.hypot(dx, dy) < 2) return
        gs.moved = true
        const m = moved(gs.from, dx, dy)
        setAnns(gs.before.map((a) => (a.id === gs.id ? m : a)))
        break
      }
    }
  }

  const onPointerUp = (e: RPointerEvent) => {
    const gs = g.current
    g.current = null
    setGesturing(false)
    if (!gs) return
    const p = clampPt({ x: e.clientX, y: e.clientY })
    switch (gs.t) {
      case 'new':
        if (!gs.moved) {
          // 单击:选中鼠标下那个窗口;桌面上单击 = 整块屏幕
          const w = windowAt(p)
          setSel(w ? { x: w.x, y: w.y, w: w.w, h: w.h } : { x: 0, y: 0, w: W, h: H })
        } else {
          const r = norm(gs.start, p)
          setSel(r.w >= 4 && r.h >= 4 ? r : null)
        }
        setHover(null)
        break
      case 'resize':
        setSel((s) => (s && s.w >= 4 && s.h >= 4 ? s : gs.from))
        break
      case 'draw':
        setDraft(null)
        if (meaningful(gs.ann)) commitAnns([...anns, gs.ann])
        break
      case 'move-ann':
        if (gs.moved) pushHistory(gs.before)
        break
    }
    setCursor(cursorFor(p))
  }

  const onContextMenu = (e: RMouseEvent) => {
    e.preventDefault()
    if (editing) { setEditing(null); return }
    if (sel) reset(); else void finish('cancel')
  }

  // 改颜色 / 粗细:顺带改掉选中的那个标注
  const applyStyle = (patch: { color?: string; size?: Size }) => {
    if (patch.color) setColor(patch.color)
    if (patch.size != null) setSize(patch.size)
    if (editing) setEditing({ ...editing, ...patch })
    else if (picked != null) commitAnns(anns.map((a) => (a.id === picked ? restyle(a, patch) : a)))
  }

  const pickedAnn = picked != null ? anns.find((a) => a.id === picked) ?? null : null
  const pickedBox = pickedAnn ? bbox(pickedAnn) : null
  const sub = tool != null || pickedAnn != null || editing != null
  const bar = sel ? toolbarPos(sel, W, H, barSize.w, barSize.h + (sub ? 46 : 0)) : null
  const subBelow = bar && sel ? bar.y > sel.y : true
  const kk = k()
  const focus = sel ?? hover

  return (
    <div
      className="shot-root"
      style={{ cursor: editing ? 'default' : cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={onContextMenu}
    >
      {url && <img ref={imgRef} className="shot-img" src={url} alt="" draggable={false} onLoad={() => void api.ready()} />}
      {focus ? <div className="shot-hole" style={rectStyle(focus)} /> : <div className="shot-dim" />}
      <canvas ref={canvasRef} className="shot-canvas" />

      {hover && !sel && (
        <div className="shot-frame shot-frame-win" style={rectStyle(hover)}>
          {hover.name && <div className="shot-size">{hover.name}</div>}
        </div>
      )}

      {sel && (
        <div className="shot-frame" style={rectStyle(sel)}>
          <div className="shot-size" style={sel.y < 30 ? { top: 6, left: 6 } : undefined}>{Math.round(sel.w * kk)} × {Math.round(sel.h * kk)}</div>
          {canResize && HANDLES.map((h) => {
            const q = handlePt({ x: 0, y: 0, w: sel.w, h: sel.h }, h)
            return <i key={h} className="shot-handle" style={{ left: q.x - 4, top: q.y - 4 }} />
          })}
        </div>
      )}

      {pickedBox && !editing && <div className="shot-picked" style={rectStyle({ x: pickedBox.x - 4, y: pickedBox.y - 4, w: pickedBox.w + 8, h: pickedBox.h + 8 })} />}

      {editing && (
        <textarea
          className="shot-text"
          autoFocus
          spellCheck={false}
          value={editing.text}
          style={{ left: editing.at.x - 3, top: editing.at.y - 3, color: editing.color, font: `600 ${FONT[editing.size]}px ${FONT_FAMILY}` }}
          onChange={(e) => setEditing({ ...editing, text: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEditing() }
            if (e.key === 'Escape') { e.preventDefault(); setEditing(null) }
          }}
          onBlur={() => commitEditing()}
        />
      )}

      {sel && bar && !gesturing && (
        <>
          <div ref={barRef} className="shot-bar" onMouseDown={(e) => e.preventDefault()} style={{ left: bar.x, top: subBelow ? bar.y : bar.y + (sub ? 46 : 0) }}>
            {TOOLS.map((t) => (
              <button key={t.id} title={t.title} className={tool === t.id ? 'on' : ''} onClick={() => { setTool(tool === t.id ? null : t.id); setPicked(null) }}>{t.icon}</button>
            ))}
            <span className="sep" />
            <button title="撤销 ⌘Z" disabled={!history.length} onClick={undo}>{ico(<><path d="M9 14 4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></>)}</button>
            <span className="sep" />
            <button title="取消 Esc" onClick={() => void finish('cancel')}>{ico(<><path d="M6 6l12 12M18 6 6 18" /></>)}</button>
            <button title="复制 ⌘C" onClick={() => void finish('copy')}>{ico(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>)}</button>
            <button className="go" title="Enter" onClick={() => void finish('send')}>{ico(<path d="M5 12l5 5L20 7" />)}<span>发给 AI</span></button>
          </div>
          {sub && (
            <div className="shot-sub" onMouseDown={(e) => e.preventDefault()} style={{ left: bar.x, top: subBelow ? bar.y + barSize.h + 6 : bar.y }}>
              {COLORS.map((c) => (
                <button key={c} className={`dot ${(pickedAnn?.color ?? editing?.color ?? color) === c ? 'on' : ''}`} style={{ background: c }} onClick={() => applyStyle({ color: c })} />
              ))}
              <span className="sep" />
              {([0, 1, 2] as Size[]).map((s) => (
                <button key={s} className={`sz ${(pickedAnn?.size ?? editing?.size ?? size) === s ? 'on' : ''}`} onClick={() => applyStyle({ size: s })}>
                  <i style={{ width: 4 + s * 4, height: 4 + s * 4 }} />
                </button>
              ))}
              {pickedAnn && (
                <>
                  <span className="sep" />
                  <button title="删除" onClick={() => { commitAnns(anns.filter((a) => a.id !== pickedAnn.id)); setPicked(null) }}>
                    {ico(<><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></>)}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function restyle(a: Ann, patch: { color?: string; size?: Size }): Ann {
  const next = { ...a, ...patch }
  if (a.kind === 'text' && patch.size != null && a.text) {
    const c = document.createElement('canvas').getContext('2d')
    if (c) { const m = measureText(c, a.text, patch.size); next.b = { x: a.a.x + m.w, y: a.a.y + m.h } }
  }
  return next
}

function rectStyle(r: Rect): CSSProperties {
  return { left: r.x, top: r.y, width: r.w, height: r.h }
}
