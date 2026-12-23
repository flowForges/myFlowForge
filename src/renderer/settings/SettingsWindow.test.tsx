import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { SettingsWindow } from './SettingsWindow'

let navCb: ((n: { pane?: string }) => void) | null = null
beforeEach(() => {
  window.history.replaceState(null, '', '/?win=settings&pane=hosts')
  ;(window as any).forge = {
    getSettings: async () => ({ appearance: { theme: 'light' }, nsfwUnlocked: false }),
    setSettings: async () => {}, onSettingsChanged: () => () => {},
    listProjects: async () => [], listWorkflows: async () => [], detectProviders: async () => [],
    listPlugins: async () => ({ plugins: [], results: {} }), onPluginsChanged: () => () => {},
    getUpdate: async () => ({ currentVersion: '1.2.15', info: null }), onUpdateEvent: () => () => {},
    mainContextGet: async () => ({ wsPath: '/ws', sessionId: 's1' }), onMainContext: () => () => {},
    onSettingsNavigate: (cb: (n: { pane?: string }) => void) => { navCb = cb; return () => {} },
    mainOpenSession: vi.fn(async () => {}),
    hostsList: async () => [], hostsStatus: async () => ({ hostId: null, state: null }), onHostStatus: () => () => {},
    mobileStatus: async () => ({ running: false, host: '0.0.0.0', port: 6789, tokenRequired: true, addresses: [], clients: 0, error: '' }), onMobileStatus: () => () => {},
    devicesList: async () => [], onDevicesChanged: () => () => {},
    relayStatus: async () => ({ enabled: false, url: '', urlHistory: [], publicKey: '', detail: { status: 'off' } }), onRelayStatus: () => () => {},
  }
})

describe('独立设置窗口', () => {
  it('★按 URL 打开对应那一页;主窗口要跳页时跟着跳', async () => {
    render(<SettingsWindow />)
    await waitFor(() => expect(document.querySelector('.set-nav button.on')?.textContent).toContain('多设备'))
    expect(document.querySelector('.settings-standalone')).toBeTruthy()
    expect(document.querySelector('.settings-overlay')).toBeNull()
    await act(async () => { navCb!({ pane: 'about' }) })
    await waitFor(() => expect(document.querySelector('.set-nav button.on')?.textContent).toContain('关于'))
  })
})
