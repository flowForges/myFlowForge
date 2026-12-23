import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ProxyPane } from './ProxyPane'

beforeEach(() => {
  ;(window as unknown as { forge: unknown }).forge = {
    netSystemProxy: vi.fn(async () => 'http://corp:3128'),
    checkExitIp: vi.fn(async () => ({ ip: '1.2.3.4', region: 'HK', via: 'proxy' })),
  }
})

describe('ProxyPane', () => {
  it('★本机:只有一行「代理」,默认跟随系统,并显示识别到的系统代理', async () => {
    render(<ProxyPane agentProxy="" appProxy="" onChange={() => {}} />)
    expect(screen.getAllByRole('radiogroup')).toHaveLength(1)
    expect(screen.getByRole('radio', { name: /跟随系统/ }).getAttribute('aria-checked')).toBe('true')
    await waitFor(() => expect(screen.getByText('http://corp:3128')).toBeTruthy())
    expect(screen.queryByText(/本应用联网|终端代理/)).toBeNull()
  })

  it('本机改一次,agent 和 app 两个字段一起写', () => {
    const onChange = vi.fn()
    render(<ProxyPane agentProxy="" appProxy="" onChange={onChange} />)
    fireEvent.click(screen.getByRole('radio', { name: '不走代理' }))
    expect(onChange).toHaveBeenCalledWith({ appProxy: 'direct', agentProxy: 'direct' })
  })

  it('老用户填过地址:停在「指定地址」,地址照旧', () => {
    render(<ProxyPane agentProxy="http://127.0.0.1:7890" appProxy="http://127.0.0.1:7890" onChange={() => {}} />)
    expect(screen.getByRole('radio', { name: '指定地址' }).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByDisplayValue('http://127.0.0.1:7890') as HTMLInputElement)).toBeTruthy()
  })

  it('★连着远程主机:多一行「<那台> 的代理」,只写 agentProxy', () => {
    const onChange = vi.fn()
    render(<ProxyPane agentProxy="system" appProxy="system" onChange={onChange} remoteLabel="zghua-3" />)
    expect(screen.getByText('zghua-3 的代理')).toBeTruthy()
    const groups = screen.getAllByRole('radiogroup')
    expect(groups).toHaveLength(2)
    fireEvent.click(groups[1].querySelector('[data-mode="direct"]')!)
    expect(onChange).toHaveBeenCalledWith({ agentProxy: 'direct' })
  })
})
