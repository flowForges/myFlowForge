import { describe, it, expect } from 'vitest'
import { rankLanAddresses } from './appGateway'

describe('rankLanAddresses', () => {
  it('家用网段最前,Tailscale 其次,虚拟网卡最后', () => {
    expect(rankLanAddresses(['172.17.0.1', '100.84.3.11', '10.211.55.2', '192.168.1.20']))
      .toEqual(['192.168.1.20', '100.84.3.11', '172.17.0.1', '10.211.55.2'])
  })
  it('只有虚拟网卡时照样给出来,不吞掉', () => {
    expect(rankLanAddresses(['172.17.0.1'])).toEqual(['172.17.0.1'])
  })
})
