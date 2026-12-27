// 国内的服务挂上海外代理反而慢、甚至连不上:没设过就直连
export const DIRECT_BY_DEFAULT: readonly string[] = ['qoder', 'trae']
export const isDirect = (providerId: string, direct: boolean | undefined): boolean => direct ?? DIRECT_BY_DEFAULT.includes(providerId)
