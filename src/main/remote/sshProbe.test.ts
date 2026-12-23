import { describe, it, expect } from 'vitest'
import { probeSshHost, type ProbeRun } from './sshProbe'

const ran = (stdout: string, stderr = '', extra: Partial<Awaited<ReturnType<ProbeRun>>> = {}): ProbeRun =>
  async () => ({ exitCode: 0, stdout, stderr, ...extra })

describe('probeSshHost', () => {
  it('daemon 在听 → 拿到端口', async () => {
    expect(await probeSshHost('u@h', ran('MFF_PORT_6767\nMFF_DONE\n'))).toEqual({ ok: true, port: 6767, kind: 'daemon' })
  })
  it('两个都在听时 daemon 优先', async () => {
    expect(await probeSshHost('u@h', ran('MFF_PORT_6767\nMFF_PORT_6789\nMFF_DONE'))).toMatchObject({ ok: true, port: 6767 })
  })
  it('只有桌面版 → 让用户去粘连接码', async () => {
    expect(await probeSshHost('u@h', ran('MFF_PORT_6789\nMFF_DONE'))).toMatchObject({ ok: false, step: 'find', app: true })
  })
  it('登上了但什么都没在跑', async () => {
    expect(await probeSshHost('u@h', ran('MFF_DONE'))).toMatchObject({ ok: false, step: 'find' })
  })
  it('密钥不对 → 说要免密', async () => {
    const r = await probeSshHost('u@h', ran('', 'u@h: Permission denied (publickey).', { exitCode: 255 }))
    expect(r).toMatchObject({ ok: false, step: 'login' })
    expect(!r.ok && r.error).toContain('免密')
  })
  it('填成网址直接拦下', async () => {
    expect(await probeSshHost('ws://1.2.3.4', ran('MFF_DONE'))).toMatchObject({ ok: false, step: 'login' })
  })
})
