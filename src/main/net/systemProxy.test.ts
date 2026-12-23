import { describe, it, expect, beforeEach } from 'vitest'
import { pacToUrl, effectiveProxy, installSystemProxyResolver, refreshSystemProxy } from './systemProxy'

describe('pacToUrl', () => {
  it('PROXY / SOCKS5 / DIRECT', () => {
    expect(pacToUrl('PROXY 127.0.0.1:7897')).toBe('http://127.0.0.1:7897')
    expect(pacToUrl('SOCKS5 10.0.0.1:1080; DIRECT')).toBe('socks5://10.0.0.1:1080')
    expect(pacToUrl('DIRECT')).toBe('')
    expect(pacToUrl('PROXY corp.proxy:8080; PROXY b:1')).toBe('http://corp.proxy:8080')
  })
})

describe('effectiveProxy', () => {
  beforeEach(async () => { installSystemProxyResolver(async () => 'PROXY corp:3128', 1e9); await refreshSystemProxy() })
  it('空 / system → 系统代理;direct → 直连;别的原样', () => {
    expect(effectiveProxy('')).toBe('http://corp:3128')
    expect(effectiveProxy('system')).toBe('http://corp:3128')
    expect(effectiveProxy('direct')).toBe('')
    expect(effectiveProxy('http://127.0.0.1:7890')).toBe('http://127.0.0.1:7890')
  })
})
