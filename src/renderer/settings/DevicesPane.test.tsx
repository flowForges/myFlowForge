import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react'
import { DevicesPane } from './PhonePane'
import { parsePairingLink, buildPairingLink } from '@shared/remote/pairingLink'

vi.mock('./QrCode', () => ({
  QrCode: ({ text, alt }: { text: string; alt?: string }) => <svg className="qr" aria-label={alt} data-text={text} />,
}))

const PUBKEY = `${'A'.repeat(43)}=`
const OFF = { running: false, host: '0.0.0.0', port: 6789, tokenRequired: true, addresses: ['192.168.1.20'], clients: 0, error: '', name: '书房的 Mac' }
const ON = { ...OFF, running: true }

type Forge = Record<string, ReturnType<typeof vi.fn> | ((...a: unknown[]) => unknown)>
let forge: Forge
let hosts: { id: string; label: string; pubKey?: string; kind: string }[]

const mount = async (opts: { relay?: { enabled: boolean; url: string; status?: string; code?: number; usage?: { used: number; limit: number } }; devices?: unknown[] } = {}) => {
  hosts = []
  const relay = opts.relay ?? { enabled: true, url: 'wss://relay.wzcu.com' }
  forge = {
    mobileStatus: vi.fn(async () => OFF),
    mobileApply: vi.fn(async () => ON),
    onMobileStatus: () => () => {},
    devicesList: vi.fn(async () => opts.devices ?? []),
    devicesPairing: vi.fn(async () => ({ id: 'd1', token: 'tok-1' })),
    devicesRevoke: vi.fn(async () => []),
    devicesRevokeAll: vi.fn(async () => []),
    onDevicesChanged: () => () => {},
    relayStatus: vi.fn(async () => ({ ...relay, publicKey: PUBKEY, urlHistory: [], detail: { status: relay.status ?? 'online', code: relay.code, usage: relay.usage, devices: [] } })),
    onRelayStatus: () => () => {},
    relayApply: vi.fn(async () => ({})),
    relayRememberUrl: vi.fn(async () => {}),
    relayForgetUrl: vi.fn(async () => {}),
    hostsList: vi.fn(async () => hosts),
    hostsStatus: vi.fn(async () => ({ hostId: null, state: null })),
    onHostStatus: () => () => {},
    hostsUpsert: vi.fn(async (h: { id?: string; label: string; pubKey?: string; kind: string }) => {
      const id = h.id ?? `h${hosts.length + 1}`
      hosts = [...hosts.filter((x) => x.id !== id), { ...h, id }]
      return hosts
    }),
    hostsConnect: vi.fn(async () => ({})),
    hostsSshProbe: vi.fn(async () => ({ ok: true, port: 6767, kind: 'daemon' })),
  }
  ;(window as unknown as { forge: unknown }).forge = forge
  render(<DevicesPane hostChip="both" onHostChipChange={() => {}} />)
  await waitFor(() => expect(screen.getByText('生成连接码')).toBeTruthy())
}

beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true) })

describe('多设备 · 让别的设备连我', () => {
  it('★「生成连接码」顺手打开局域网,码里带令牌、公钥、官方中转', async () => {
    await mount()
    await act(async () => { fireEvent.click(screen.getByText('生成连接码')) })
    expect(forge.mobileApply).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }))
    const text = document.querySelector('svg.qr')!.getAttribute('data-text')!
    const r = parsePairingLink(text)
    expect(r.ok && r.value).toMatchObject({ token: 'tok-1', pubKey: PUBKEY, relay: 'wss://relay.wzcu.com', address: '192.168.1.20:6789' })
    expect(screen.getByText('复制连接码')).toBeTruthy()
  })

  it('★没有「局域网 / 外部中转」开关在主路上 —— 只在高级里', async () => {
    await mount()
    const adv = document.querySelector('details.hosts-adv')!
    for (const t of document.querySelectorAll('button.toggle')) expect(adv.contains(t)).toBe(true)
  })

  it('一张设备表:没用过的码不列,动作只有「移除」', async () => {
    await mount({ devices: [
      { id: 'a', label: 'iPhone', createdAt: 1, lastSeenAt: Date.now(), legacy: false, pending: false, online: true },
      { id: 'p', label: '', createdAt: 1, lastSeenAt: 0, legacy: false, pending: true, online: false },
    ] })
    await waitFor(() => expect(screen.getByText('iPhone')).toBeTruthy())
    const rows = document.querySelectorAll('.dv-devs .hd-row')
    expect(rows.length).toBe(1)
    expect(rows[0].querySelectorAll('button')).toHaveLength(1)
    expect(rows[0].textContent).toContain('移除')
  })
})

describe('多设备 · 我连别的电脑', () => {
  it('★粘连接码 → 自动存下并连接,名字取码里的机器名', async () => {
    await mount()
    const code = buildPairingLink({ address: '192.168.1.30:6789', token: 't', label: '书房 Mac mini', pubKey: PUBKEY, relay: 'wss://relay.wzcu.com' })
    fireEvent.change(screen.getByPlaceholderText('粘贴对方的连接码'), { target: { value: code } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '添加' })) })
    expect(forge.hostsUpsert).toHaveBeenCalledWith(expect.objectContaining({ label: '书房 Mac mini', pubKey: PUBKEY, relay: 'wss://relay.wzcu.com', token: 't' }))
    expect(forge.hostsConnect).toHaveBeenCalledWith('h1')
  })

  it('同一台(同一把公钥)再粘一次:不存第二条', async () => {
    await mount()
    const code = buildPairingLink({ address: '192.168.1.30:6789', token: 't', label: 'X', pubKey: PUBKEY })
    for (let i = 0; i < 2; i++) {
      fireEvent.change(screen.getByPlaceholderText('粘贴对方的连接码'), { target: { value: code } })
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: '添加' })) })
    }
    expect(hosts).toHaveLength(1)
  })

  it('码看不懂:说出来,不存', async () => {
    await mount()
    fireEvent.change(screen.getByPlaceholderText('粘贴对方的连接码'), { target: { value: 'hello' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '添加' })) })
    expect(forge.hostsUpsert).not.toHaveBeenCalled()
    expect(document.querySelector('.hosts-formerr')).toBeTruthy()
  })

  it('★用 SSH 添加:只填 user@host,端口由探测得来,存成 ssh 并连接', async () => {
    await mount()
    fireEvent.click(screen.getByText('用 SSH 添加…'))
    fireEvent.change(screen.getByPlaceholderText('用户名@地址'), { target: { value: 'deploy@8.8.8.8' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '连接' })) })
    expect(forge.hostsSshProbe).toHaveBeenCalledWith('deploy@8.8.8.8')
    expect(forge.hostsUpsert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ssh', sshTarget: 'deploy@8.8.8.8', address: '6767', label: '8.8.8.8' }))
    expect(forge.hostsConnect).toHaveBeenCalled()
  })

  it('SSH 登不上:停在「登录」那一步并给原因,不存', async () => {
    await mount()
    forge.hostsSshProbe = vi.fn(async () => ({ ok: false, step: 'login', error: '登不上:需要免密登录' }))
    fireEvent.click(screen.getByText('用 SSH 添加…'))
    fireEvent.change(screen.getByPlaceholderText('用户名@地址'), { target: { value: 'u@h' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '连接' })) })
    expect(document.querySelector('.dv-step.bad')!.textContent).toContain('免密')
    expect(forge.hostsUpsert).not.toHaveBeenCalled()
  })
})

describe('多设备 · 中转', () => {
  it('官方中转显示今天的用量', async () => {
    await mount({ relay: { enabled: true, url: 'wss://relay.wzcu.com', usage: { used: 50 * 1024 * 1024, limit: 300 * 1024 * 1024 } } })
    await waitFor(() => expect(document.querySelector('.dv-usage')).toBeTruthy())
    expect(document.querySelector('.dv-usage')!.textContent).toContain('50 MB / 300 MB')
  })
  it('★被额度拒了:说人话', async () => {
    await mount({ relay: { enabled: true, url: 'wss://relay.wzcu.com', status: 'retrying', code: 4421 } })
    await waitFor(() => expect(document.querySelector('.dv-relay .hosts-formerr')).toBeTruthy())
    expect(document.querySelector('.dv-relay .hosts-formerr')!.textContent).toContain('额度用完')
  })
})
