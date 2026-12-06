import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '@shared/types'

/**
 * 图片附件的缩略图 + 点开看大图。输入框里的附件格子和**已经发出去的消息**共用这一份
 * —— 发出去之后只剩一个灰色文件 chip、点了也没反应,是用户报的那个问题。
 */

// 哪些按「图」显示。扩展名与主进程 readImageRef(main/fs/imageRef.ts)认的那几种对齐,
// 那边不认的格式这里也不去请求,免得白跑一趟 IPC 再拿回一个错误。
export const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i

/**
 * 只有路径、没有字节的图片多大以内才自动读来做缩略图。
 *
 * ★★为什么要卡:读图走的是 readImageRef,整张图转成 base64 dataURL 常驻在渲染进程。一口气二十张的
 *  场景里,二十张 20MB 的相机原图就是半个 G。4MB 覆盖截图和网页图片这类绝大多数情况,更大的显示
 *  带扩展名的占位格 —— 认不出是哪张,但界面不会因此卡死;点开时再按需读一次。
 */
export const THUMB_AUTOLOAD_MAX = 4_000_000

/** 绝对路径拆成 [所在目录, 文件名]。同时认 / 和 \(Windows)。 */
export function splitPath(p: string): [string, string] {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i < 0 ? ['', p] : [p.slice(0, i) || '/', p.slice(i + 1)]
}

export interface Preview { src: string; alt: string }

export function useAttachThumbs(attachments: readonly Attachment[] | undefined) {
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState<Preview | null>(null)
  // 每个路径只请求一次,失败就留占位格 —— 它只是认图用的,不重试、不报错。
  const requested = useRef(new Set<string>())

  useEffect(() => {
    const read = (window.forge as typeof window.forge | undefined)?.imageFile
    if (!read || !attachments?.length) return
    for (const a of attachments) {
      if (!IMAGE_EXT.test(a.name) || thumbs[a.path] || requested.current.has(a.path)) continue
      if (!(a.size < THUMB_AUTOLOAD_MAX)) continue
      requested.current.add(a.path)
      const [dir, base] = splitPath(a.path)
      if (!dir) continue
      void read([dir], base).then((r) => {
        if (r && 'dataUrl' in r) setThumbs(prev => (prev[a.path] ? prev : { ...prev, [a.path]: r.dataUrl }))
      }).catch(() => { /* 读不到就留占位格 */ })
    }
  }, [attachments, thumbs])

  /** 点开看大图。★大图没有缩略图,点了才按需读一次;读来的 dataURL 只给灯箱用,关掉就丢。 */
  function openPreview(a: Attachment) {
    const cached = thumbs[a.path]
    if (cached) { setPreview({ src: cached, alt: a.name }); return }
    const read = (window.forge as typeof window.forge | undefined)?.imageFile
    const [dir, base] = splitPath(a.path)
    if (!read || !dir) return
    void read([dir], base).then((r) => {
      if (r && 'dataUrl' in r) setPreview({ src: r.dataUrl, alt: a.name })
    }).catch(() => { /* 读不到就不开 */ })
  }

  return { thumbs, setThumbs, preview, setPreview, openPreview }
}
