import { createRoot } from 'react-dom/client'
import type { ForgeShotBridge } from '../../preload/index'
import { ShotApp } from './ShotApp'
import { PermCard } from './PermCard'
import './shot.css'

// preload 给截图浮层 / 权限卡片只暴露 `forgeShot`(SHOT_ARG),没有 `window.forge`。
const api = (window as unknown as { forgeShot: ForgeShotBridge }).forgeShot
const mode = new URLSearchParams(window.location.search).get('mode')
document.documentElement.dataset.mode = mode ?? ''
createRoot(document.getElementById('shot-root')!).render(mode === 'perm' ? <PermCard api={api} /> : <ShotApp api={api} />)
