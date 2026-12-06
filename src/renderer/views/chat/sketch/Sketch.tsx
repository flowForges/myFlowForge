import { useCallback, useEffect, useRef, useState } from 'react'
import { drawShapes, extendShape, isEmptyShape, startShape, type Shape, type SketchTool } from './sketchModel'
import './sketch.css'

/**
 * 绘图:画一张草图(或在已有的截图上标注)当成图片附件发出去。
 *
 * ★画布尺寸按容器量出来后钉死(不随窗口变),否则一改大小就要重算所有坐标。
 * ★背景:白底(dataUrl 为空)或那张图。导出的 PNG 一定是实底 —— 透明背景发给模型等于看不清。
 */
const COLORS = ['#111111', '#e5484d', '#3e9b4f', '#3b82f6']
const TOOLS: { id: SketchTool; label: string; ico: React.ReactNode }[] = [
  { id: 'pen', label: '画笔', ico: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" /></svg> },
  { id: 'rect', label: '方框', ico: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><rect x="4" y="6" width="16" height="12" rx="2" /></svg> },
  { id: 'ellipse', label: '圆', ico: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><ellipse cx="12" cy="12" rx="8" ry="6.5" /></svg> },
  { id: 'arrow', label: '箭头', ico: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M4 18 20 6M20 6h-7M20 6v7" /></svg> },
  { id: 'text', label: '文字', ico: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M5 6h14M12 6v12" /></svg> },
]

export interface SketchProps {
  /** 在这张图上画(附件缩略图的 dataUrl)。不给 = 白底新画布。 */
  baseImage?: string
  /** 画完:PNG 的 base64(不带 data: 前缀)。 */
  onDone: (dataBase64: string) => void
  onClose: () => void
}

export function Sketch({ baseImage, onDone, onClose }: SketchProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const [tool, setTool] = useState<SketchTool>('pen')
  const [color, setColor] = useState(COLORS[0])
  const [shapes, setShapes] = useState<Shape[]>([])
  const [redo, setRedo] = useState<Shape[]>([])
  const drawing = useRef(false)
  // 文字:点一下先落一个输入框,敲完回车才变成形状
  const [typing, setTyping] = useState<{ x: number; y: number; text: string } | null>(null)

  // 画布尺寸:底图按原比例装进容器;没有底图就用容器本身的大小。只量一次。
  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const box = { w: el.clientWidth || 640, h: el.clientHeight || 360 }
    if (!baseImage) { setSize(box); return }
    const img = new Image()
    img.onload = () => {
      const k = Math.min(box.w / img.width, box.h / img.height, 1)
      imgRef.current = img
      setSize({ w: Math.round(img.width * k), h: Math.round(img.height * k) })
    }
    img.onerror = () => setSize(box)
    img.src = baseImage
  }, [baseImage])

  const paint = useCallback(() => {
    const c = canvasRef.current
    if (!c || !size) return
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, size.w, size.h)
    if (imgRef.current) ctx.drawImage(imgRef.current, 0, 0, size.w, size.h)
    drawShapes(ctx, shapes)
    ctx.restore()
  }, [shapes, size])
  useEffect(() => { paint() }, [paint])

  const at = (e: React.PointerEvent): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const onDown = (e: React.PointerEvent) => {
    if (typing) { commitText(); return }
    const p = at(e)
    if (tool === 'text') { setTyping({ ...p, text: '' }); return }
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    setRedo([])
    setShapes(s => [...s, startShape(tool, color, p)])
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return
    const p = at(e)
    setShapes(s => (s.length ? [...s.slice(0, -1), extendShape(s[s.length - 1], p)] : s))
  }
  const onUp = () => {
    if (!drawing.current) return
    drawing.current = false
    setShapes(s => (s.length && isEmptyShape(s[s.length - 1]) ? s.slice(0, -1) : s))
  }

  function commitText() {
    setTyping(t => {
      if (t && t.text.trim()) setShapes(s => [...s, { kind: 'text', color, size: 16, at: { x: t.x, y: t.y }, text: t.text }])
      return null
    })
  }

  const undo = () => setShapes(s => { if (!s.length) return s; setRedo(r => [...r, s[s.length - 1]]); return s.slice(0, -1) })
  const redoOne = () => setRedo(r => { if (!r.length) return r; setShapes(s => [...s, r[r.length - 1]]); return r.slice(0, -1) })
  const clear = () => { setShapes([]); setRedo([]); setTyping(null) }

  // Esc 关闭(正在打字时先收掉输入框),⌘Z 撤销
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); if (typing) setTyping(null); else onClose() }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redoOne(); else undo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [typing, onClose])

  function done() {
    commitText()
    requestAnimationFrame(() => {
      const c = canvasRef.current
      if (!c) return
      const url = c.toDataURL('image/png')
      onDone(url.slice(url.indexOf(',') + 1))
    })
  }

  const empty = shapes.length === 0 && !typing?.text

  return (
    <div className="sk-back" role="dialog" aria-label="绘图" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="sk-panel">
        <div className="sk-tb">
          {TOOLS.map(t => (
            <button key={t.id} className={'sk-tool' + (tool === t.id ? ' on' : '')} data-tool={t.id} title={t.label} aria-label={t.label}
              aria-pressed={tool === t.id} onClick={() => setTool(t.id)}>{t.ico}</button>
          ))}
          <span className="sk-sep" />
          {COLORS.map(c => (
            <button key={c} className={'sk-color' + (color === c ? ' on' : '')} data-color={c} style={{ background: c }}
              aria-label={`颜色 ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
          <span className="sk-sep" />
          <button className="sk-tool" data-act="undo" title="撤销" aria-label="撤销" disabled={!shapes.length} onClick={undo}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M9 7H5V3M5 7a9 9 0 1 1-2 6" /></svg>
          </button>
          <button className="sk-tool" data-act="redo" title="重做" aria-label="重做" disabled={!redo.length} onClick={redoOne}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"><path d="M15 7h4V3M19 7a9 9 0 1 0 2 6" /></svg>
          </button>
          <button className="sk-txt" data-act="clear" disabled={empty} onClick={clear}>清空</button>
          <span className="sk-sp" />
          <button className="sk-tool" data-act="close" title="关闭" aria-label="关闭" onClick={onClose}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>
        <div className="sk-board" ref={wrapRef}>
          {size && (
            <canvas
              ref={canvasRef} width={size.w} height={size.h} className="sk-canvas" data-tool={tool}
              onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
            />
          )}
          {typing && (
            <textarea
              className="sk-text-in" autoFocus style={{ left: typing.x, top: typing.y, color }}
              value={typing.text}
              onChange={e => setTyping(t => (t ? { ...t, text: e.target.value } : t))}
              onBlur={commitText}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); commitText() } }}
            />
          )}
        </div>
        <div className="sk-ft">
          <span className="sk-sp" />
          <button className="sk-btn" onClick={onClose}>取消</button>
          <button className="sk-btn pri" disabled={empty && !baseImage} onClick={done}>添加到对话</button>
        </div>
      </div>
    </div>
  )
}
