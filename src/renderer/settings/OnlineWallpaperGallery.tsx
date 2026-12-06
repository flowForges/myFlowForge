import { useCallback, useEffect, useRef, useState } from 'react'
import { onlineId, type OnlineSort, type OnlineSource, type OnlineWallpaper } from '@shared/onlineWallpaper'

/**
 * 在线壁纸。两个来源都**不要注册、不要密钥**:
 *  · wallhaven  —— 可搜索的壁纸站,只请求普通级别(SFW)的内容
 *  · Bing 每日一图 —— 最近 8 天,不支持搜索
 * 只有打开这一页才会发请求;点一张才下整图,下过的不会再下(主进程磁盘缓存 + 壁纸池)。
 */
interface Props {
  /** appearance.bgWallpaperId —— 高亮当前这张(在线的存成 `来源:id`)。 */
  current: string
  onApply: (url: string, id: string) => void
  onClear?: () => void
}

const SOURCES: { id: OnlineSource; label: string }[] = [
  { id: 'wallhaven', label: 'wallhaven' },
  { id: 'bing', label: 'Bing 每日一图' },
]
const SORTS: { id: OnlineSort; label: string }[] = [
  { id: 'latest', label: '最新' },
  { id: 'toplist', label: '最热' },
  { id: 'random', label: '随机' },
]
const RATIOS: { id: '' | 'landscape' | 'portrait'; label: string }[] = [
  { id: '', label: '不限' },
  { id: 'landscape', label: '横屏' },
  { id: 'portrait', label: '竖屏' },
]

function Tile({ w, thumb, busy, anyBusy, on, onPick, onShow }: {
  w: OnlineWallpaper; thumb?: string; busy: boolean; anyBusy: boolean; on: boolean; onPick: () => void; onShow: () => void
}) {
  const ref = useRef<HTMLButtonElement | null>(null)
  const shown = useRef(false)
  useEffect(() => {
    if (shown.current) return
    const fire = () => { if (!shown.current) { shown.current = true; onShow() } }
    if (typeof IntersectionObserver === 'undefined') { fire(); return }
    const el = ref.current
    if (!el) { fire(); return }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { fire(); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [onShow])
  return (
    <button ref={ref} className={`wp-tile${on ? ' on' : ''}`} data-online={onlineId(w)} disabled={busy || anyBusy}
      title={w.credit || w.name} onClick={onPick}>
      <div className="wp-thumb">
        {thumb ? <img src={thumb} alt="" /> : <span className="wp-thumb-ph">加载中…</span>}
        {busy && <div className="wp-loading"><span className="wp-spin" />下载中…</div>}
      </div>
      <div className="wp-name">{w.name}</div>
    </button>
  )
}

export function OnlineWallpaperGallery({ current, onApply, onClear }: Props) {
  const [source, setSource] = useState<OnlineSource>('wallhaven')
  const [sort, setSort] = useState<OnlineSort>('latest')
  const [ratio, setRatio] = useState<'' | 'landscape' | 'portrait'>('')
  const [q, setQ] = useState('')
  const [sent, setSent] = useState('')          // 真正发出去的那个词(回车 / 点搜索才更新)
  const [items, setItems] = useState<OnlineWallpaper[] | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const asked = useRef<Set<string>>(new Set())

  const load = useCallback(() => {
    setErr(''); setItems(null)
    void window.forge?.onlineWallpaperList?.({ source, q: sent, sort, ...(ratio ? { ratio } : {}) })
      .then(r => {
        if (!r) { setErr('加载失败'); setItems([]); return }
        if ('error' in r) { setErr(r.error); setItems([]); return }
        setItems(r.items)
      })
      .catch(() => { setErr('加载失败'); setItems([]) })
  }, [source, sent, sort, ratio])
  useEffect(load, [load])

  const requestThumb = async (w: OnlineWallpaper) => {
    const key = onlineId(w)
    if (asked.current.has(key) || thumbs[key]) return
    asked.current.add(key)
    const r = await window.forge?.onlineWallpaperPreview?.(w)
    if (r && 'url' in r) setThumbs(prev => ({ ...prev, [key]: r.url }))
  }

  const apply = async (w: OnlineWallpaper) => {
    const key = onlineId(w)
    setBusy(key); setErr('')
    try {
      const r = await window.forge?.onlineWallpaperInstall?.(w)
      if (!r || 'error' in r) { setErr(r && 'error' in r ? r.error : '应用失败'); return }
      onApply(r.url, key)
    } finally { setBusy(null) }
  }

  const searchable = source === 'wallhaven'
  return (
    <div className="wp-online">
      <div className="wp-cats">
        {SOURCES.map(s => (
          <button key={s.id} className={`wp-cat${source === s.id ? ' on' : ''}`} data-source={s.id}
            onClick={() => { setSource(s.id); setItems(null) }}>{s.label}</button>
        ))}
        <button className="wp-cat" style={{ marginLeft: 'auto' }} onClick={load}>刷新</button>
      </div>
      {searchable && (
        <div className="wp-search-row">
          <input className="wp-search" value={q} placeholder="搜索：雪山 / mountain / minimal" spellCheck={false}
            onChange={e => setQ(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setSent(q.trim()) } }} />
          <button className="wp-cat" onClick={() => setSent(q.trim())}>搜索</button>
        </div>
      )}
      {searchable && (
        <div className="wp-cats">
          {SORTS.map(s => <button key={s.id} className={`wp-cat${sort === s.id ? ' on' : ''}`} data-sort={s.id} onClick={() => setSort(s.id)}>{s.label}</button>)}
          <span className="wp-sep" />
          {RATIOS.map(r => <button key={r.id || 'any'} className={`wp-cat${ratio === r.id ? ' on' : ''}`} data-ratio={r.id || 'any'} onClick={() => setRatio(r.id)}>{r.label}</button>)}
        </div>
      )}
      {err && <p className="set-desc" style={{ color: 'var(--del)' }}>{err}</p>}
      {!items && !err && <p className="set-desc">加载中…</p>}
      {items && items.length === 0 && !err && <p className="set-desc">没有结果。</p>}
      {items && items.length > 0 && (
        <div className="wp-grid">
          {items.map(w => {
            const key = onlineId(w)
            return (
              <Tile key={key} w={w} thumb={thumbs[key]} busy={busy === key} anyBusy={!!busy}
                on={current === key}
                onPick={() => (current === key ? onClear?.() : void apply(w))}
                onShow={() => void requestThumb(w)} />
            )
          })}
        </div>
      )}
      <p className="set-desc" style={{ color: 'var(--faint)', fontSize: 11 }}>
        图片来自 {source === 'bing' ? 'Bing 每日一图' : 'wallhaven'}，版权归原作者所有，仅供个人使用。
      </p>
    </div>
  )
}
